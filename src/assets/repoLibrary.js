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

/** Entries whose bytes are downloading; a WeakMap keeps promises out of IndexedDB clones. */
const pendingDownloads = new WeakMap();

/** Blob -> relative path already written this session, so renames are cheap. */
const uploadedPaths = new WeakMap();

const endpointUrl = (pathname) => new URL(`${ENDPOINT}${pathname}`, document.baseURI).href;

/** Public URL for a file inside the library (thumbnails are linked this way). */
export const libraryFileUrl = (relative) => new URL(`${LIBRARY_DIRECTORY}/${relative}`, document.baseURI).href;

let manifestPromise = null;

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

/**
 * Library files (model sources, material maps) are not downloaded at boot: the
 * manifest only lists them. A file entry carries `storedAs` and gets its `blob`
 * the first time something needs the bytes, so a map that uses three of the
 * library's 1,500 materials only pays for those three.
 *
 * @param {{ blob?: Blob, storedAs?: string }} entry file or map entry
 * @returns {Promise<Blob|null>} the entry's bytes (cached on the entry)
 */
export function ensureBlob(entry) {
  if (!entry) return Promise.resolve(null);
  if (entry.blob) return Promise.resolve(entry.blob);
  if (!entry.storedAs) return Promise.resolve(null);
  let pending = pendingDownloads.get(entry);
  if (!pending) {
    pending = download(entry.storedAs).then((blob) => {
      entry.blob = blob;
      // Already in the repo under this name: a later save must not upload it again.
      uploadedPaths.set(blob, entry.storedAs);
      return blob;
    }).finally(() => pendingDownloads.delete(entry));
    pendingDownloads.set(entry, pending);
  }
  return pending;
}

/** Downloads every file of an inventory record that is still only listed. */
export async function ensureRecordFiles(record) {
  await Promise.all((record?.files ?? []).map(ensureBlob));
  return record;
}

/* ------------------------------------------------------------------ */
/* Reading the checked-in library                                     */
/* ------------------------------------------------------------------ */

export async function loadRepoAssets() {
  const manifest = await readManifest();
  if (!manifest?.assets?.length) return [];
  const records = [];
  for (const entry of manifest.assets) {
    try {
      // Bytes stay on the server until the asset is actually placed (ensureBlob).
      const files = (entry.files ?? []).filter((file) => file?.storedAs).map((file) => ({
        name: file.name,
        path: file.path ?? file.name,
        type: file.type ?? '',
        size: file.size,
        storedAs: file.storedAs,
      }));
      if (!files.length) continue;
      records.push({
        ...entry,
        files,
        thumbnail: entry.thumbnailPath ? libraryFileUrl(entry.thumbnailPath) : '',
        repo: true,
      });
    } catch (error) {
      console.warn(`[Library] Could not read asset "${entry.name}" from the repo library.`, error);
    }
  }
  return records;
}

export async function loadRepoMaterials() {
  const manifest = await readManifest();
  if (!manifest?.materials?.length) return [];
  const records = [];
  for (const entry of manifest.materials) {
    try {
      const maps = {};
      for (const slot of MAP_SLOTS) {
        const map = entry.maps?.[slot];
        if (!map?.storedAs) continue;
        // Decoded on first use; see ensureBlob.
        maps[slot] = { name: map.name, token: map.token, storedAs: map.storedAs };
      }
      records.push({ ...entry, maps, repo: true });
    } catch (error) {
      console.warn(`[Library] Could not read material "${entry.name}" from the repo library.`, error);
    }
  }
  return records;
}

export async function loadRepoTextures() {
  const manifest = await readManifest();
  if (!manifest?.textures?.length) return [];
  const records = [];
  for (const entry of manifest.textures) {
    if (!entry?.storedAs) continue;
    try {
      records.push({ ...entry, blob: await download(entry.storedAs), repo: true });
    } catch (error) {
      console.warn(`[Library] Could not read image "${entry.name}" from the repo library.`, error);
    }
  }
  return records;
}

/* ------------------------------------------------------------------ */
/* Writing the checked-in library                                     */
/* ------------------------------------------------------------------ */

export async function saveRepoAsset(record) {
  if (!(await available())) return false;
  try {
    const files = [];
    for (const [index, file] of (record.files ?? []).entries()) {
      const blob = await ensureBlob(file);
      if (!blob) continue;
      const relative = `models/${record.id}/${index}-${safeFileName(file.name)}`;
      await storeBlob(relative, blob);
      files.push({
        name: file.name,
        path: file.path ?? file.name,
        type: file.type ?? '',
        size: blob.size,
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
      const blob = await ensureBlob(map);
      if (!blob) continue;
      const relative = `material-maps/${record.id}/${slot}.${extensionOf(map.name, blob.type)}`;
      await storeBlob(relative, blob);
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
