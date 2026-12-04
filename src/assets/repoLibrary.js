/**
 * REPO LIBRARY CLIENT
 *
 * Mirrors the browser inventory (assets, custom materials, textures and the map
 * layout) into `public/assets/library/` through the dev server, so a `git pull`
 * on another computer restores everything. See `vite-plugin-library.js`.
 *
 * The dev server is the only writer. When it is not running (a static build, a
 * plain `npm run preview`) every call here quietly reports "not available" and
 * the app keeps using IndexedDB on its own.
 */

const ENDPOINT = '__library';
const LIBRARY_DIRECTORY = 'assets/library';
const MAP_SLOTS = ['color', 'normal', 'roughness', 'metalness'];

/** Blob -> relative path already written this session, so renames are cheap. */
const uploadedPaths = new WeakMap();

const endpointUrl = (pathname) => new URL(`${ENDPOINT}${pathname}`, document.baseURI).href;

/** Public URL for a file inside the library (thumbnails are linked this way). */
export const libraryFileUrl = (relative) => new URL(`${LIBRARY_DIRECTORY}/${relative}`, document.baseURI).href;

let manifestPromise = null;

/** Blob downloads run a few at a time: one-at-a-time made a cold boot crawl. */
const DOWNLOAD_CONCURRENCY = 8;

async function mapPool(items, limit, task) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function readManifest() {
  if (!manifestPromise) {
    manifestPromise = (async () => {
      try {
        const response = await fetch(endpointUrl('/manifest'), { cache: 'no-store' });
        if (!response.ok) return null;
        return await response.json();
      } catch {
        return null;
      }
    })();
  }
  return manifestPromise;
}

async function available() {
  return Boolean(await readManifest());
}

function safeFileName(name) {
  const text = String(name || 'file').replace(/[\\/]+/g, '_').replace(/[^\w.\-]+/g, '_');
  return text.length > 100 ? text.slice(-100) : text || 'file';
}

function extensionOf(name, type) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name ?? ''));
  if (match) return match[1].toLowerCase();
  const subtype = String(type ?? '').split('/')[1];
  return subtype ? subtype.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin' : 'bin';
}

async function putBlob(relative, blob) {
  const response = await fetch(endpointUrl(`/blob?path=${encodeURIComponent(relative)}`), {
    method: 'PUT',
    headers: { 'content-type': blob.type || 'application/octet-stream' },
    body: blob,
  });
  if (!response.ok) throw new Error(`The library refused "${relative}" (${response.status}).`);
  return relative;
}

async function storeBlob(relative, blob) {
  if (uploadedPaths.get(blob) === relative) return relative;
  await putBlob(relative, blob);
  uploadedPaths.set(blob, relative);
  return relative;
}

async function writeRecord(kind, record) {
  const response = await fetch(endpointUrl('/records'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, record }),
  });
  if (!response.ok) throw new Error(`The library refused the ${kind} record (${response.status}).`);
}

async function download(relative) {
  const response = await fetch(libraryFileUrl(relative), { cache: 'no-store' });
  if (!response.ok) throw new Error(`Could not read "${relative}" (${response.status}).`);
  return await response.blob();
}

/* ------------------------------------------------------------------ */
/* Reading the checked-in library                                     */
/* ------------------------------------------------------------------ */

/**
 * `needs(entry)` skips records the caller already has at that exact version, so
 * a warm start downloads nothing and only changed records cross the wire.
 */
export async function loadRepoAssets({ needs = null } = {}) {
  const manifest = await readManifest();
  if (!manifest?.assets?.length) return [];
  const records = await mapPool(manifest.assets, DOWNLOAD_CONCURRENCY, async (entry) => {
    if (needs && !needs(entry)) return null;
    try {
      const files = await Promise.all((entry.files ?? []).filter((file) => file?.storedAs).map(async (file) => ({
        name: file.name,
        path: file.path ?? file.name,
        type: file.type ?? '',
        blob: await download(file.storedAs),
      })));
      if (!files.length) return null;
      return {
        ...entry,
        files,
        thumbnail: entry.thumbnailPath ? libraryFileUrl(entry.thumbnailPath) : '',
        repo: true,
      };
    } catch (error) {
      console.warn(`[Library] Could not read asset "${entry.name}" from the repo library.`, error);
      return null;
    }
  });
  return records.filter(Boolean);
}

export async function loadRepoMaterials({ needs = null } = {}) {
  const manifest = await readManifest();
  if (!manifest?.materials?.length) return [];
  const records = await mapPool(manifest.materials, DOWNLOAD_CONCURRENCY, async (entry) => {
    if (needs && !needs(entry)) return null;
    try {
      const maps = {};
      for (const slot of MAP_SLOTS) {
        const map = entry.maps?.[slot];
        if (!map?.storedAs) continue;
        maps[slot] = { name: map.name, token: map.token, blob: await download(map.storedAs) };
      }
      return { ...entry, maps, repo: true };
    } catch (error) {
      console.warn(`[Library] Could not read material "${entry.name}" from the repo library.`, error);
      return null;
    }
  });
  return records.filter(Boolean);
}

export async function loadRepoTextures({ needs = null } = {}) {
  const manifest = await readManifest();
  if (!manifest?.textures?.length) return [];
  const records = await mapPool(manifest.textures, DOWNLOAD_CONCURRENCY, async (entry) => {
    if (!entry?.storedAs) return null;
    if (needs && !needs(entry)) return null;
    try {
      return { ...entry, blob: await download(entry.storedAs), repo: true };
    } catch (error) {
      console.warn(`[Library] Could not read image "${entry.name}" from the repo library.`, error);
      return null;
    }
  });
  return records.filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Writing the checked-in library                                     */
/* ------------------------------------------------------------------ */

export async function saveRepoAsset(record) {
  if (!(await available())) return false;
  try {
    const files = [];
    for (const [index, file] of (record.files ?? []).entries()) {
      if (!file?.blob) continue;
      const relative = `models/${record.id}/${index}-${safeFileName(file.name)}`;
      await storeBlob(relative, file.blob);
      files.push({
        name: file.name,
        path: file.path ?? file.name,
        type: file.type ?? '',
        size: file.blob.size,
        storedAs: relative,
      });
    }
    if (!files.length) return false;
    let thumbnailPath;
    if (typeof record.thumbnail === 'string' && record.thumbnail.startsWith('data:')) {
      thumbnailPath = `thumbnails/${record.id}.png`;
      await putBlob(thumbnailPath, await (await fetch(record.thumbnail)).blob());
    }
    await writeRecord('asset', {
      id: record.id,
      name: record.name,
      kind: record.kind,
      format: record.format,
      entry: record.entry,
      hash: record.hash,
      pieces: record.pieces,
      size: record.size,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      files,
      thumbnailPath,
    });
    return true;
  } catch (error) {
    console.warn(`[Library] Could not copy "${record.name}" into the repo library.`, error);
    return false;
  }
}

export async function saveRepoMaterial(record) {
  if (!(await available())) return false;
  try {
    const maps = {};
    for (const slot of MAP_SLOTS) {
      const map = record.maps?.[slot];
      if (!map?.blob) continue;
      const relative = `material-maps/${record.id}/${slot}.${extensionOf(map.name, map.blob.type)}`;
      await storeBlob(relative, map.blob);
      maps[slot] = { name: map.name, token: map.token, storedAs: relative };
    }
    await writeRecord('material', {
      id: record.id,
      name: record.name,
      baseMaterial: record.baseMaterial,
      studsPerTileU: record.studsPerTileU,
      studsPerTileV: record.studsPerTileV,
      tint: record.tint ?? null,
      maps,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
    return true;
  } catch (error) {
    console.warn(`[Library] Could not copy material "${record.name}" into the repo library.`, error);
    return false;
  }
}

export async function saveRepoTexture(record) {
  if (!(await available()) || !record?.blob) return false;
  try {
    const relative = `textures/${record.id}.${extensionOf(record.name, record.blob.type)}`;
    await storeBlob(relative, record.blob);
    await writeRecord('texture', {
      id: record.id,
      name: record.name,
      sourceId: record.sourceId ?? null,
      face: record.face ?? null,
      studsPerTileU: record.studsPerTileU ?? 1,
      studsPerTileV: record.studsPerTileV ?? 1,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      storedAs: relative,
    });
    return true;
  } catch (error) {
    console.warn(`[Library] Could not copy image "${record.name}" into the repo library.`, error);
    return false;
  }
}

async function deleteRecord(kind, id) {
  if (!(await available())) return false;
  try {
    const response = await fetch(endpointUrl(`/records?kind=${kind}&id=${encodeURIComponent(id)}`), { method: 'DELETE' });
    return response.ok;
  } catch (error) {
    console.warn(`[Library] Could not remove ${kind} "${id}" from the repo library.`, error);
    return false;
  }
}

export const deleteRepoAsset = (id) => deleteRecord('asset', id);
export const deleteRepoMaterial = (id) => deleteRecord('material', id);
export const deleteRepoTexture = (id) => deleteRecord('texture', id);

/* ------------------------------------------------------------------ */
/* Map layout                                                         */
/* ------------------------------------------------------------------ */

export async function loadRepoLayout() {
  try {
    const response = await fetch(endpointUrl('/layout'), { cache: 'no-store' });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data?.layout) ? data.layout : null;
  } catch {
    return null;
  }
}

export async function saveRepoLayout(layout) {
  if (!(await available())) return false;
  try {
    const response = await fetch(endpointUrl('/layout'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(layout),
    });
    return response.ok;
  } catch (error) {
    console.warn('[Library] Could not save the map layout into the repo library.', error);
    return false;
  }
}
