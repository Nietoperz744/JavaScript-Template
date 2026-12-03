/**
 * ROBLOX ASSET PIPELINE
 *
 * Studio stores material maps as asset ids (`rbxassetid://123`), not as files,
 * so there is nothing to export. This module resolves those ids through the
 * dev-server proxy (see vite.config.js) and turns the bytes into Blobs that the
 * material and decal systems can store in IndexedDB.
 *
 * Three shapes come back from asset delivery:
 *  - an image (PNG/JPEG/WebP)            → one map
 *  - a Roblox texture pack (small XML)   → colour / normal / roughness / metalness ids
 *  - a model (Creator Store PBR pack)    → the SurfaceAppearance's four map ids
 *  - an error (private or moderated)     → reported, never thrown at the caller
 */

const ASSET_PATH = '/roblox/v1/asset/?id=';
const DIRECT_PATH = 'https://assetdelivery.roblox.com/v1/asset/?id=';

const MIME = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

/** Accepts `123`, `rbxassetid://123`, `?id=123`, store links, etc. */
export function parseAssetId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{3,}$/.test(text)) return Number(text);
  const match = text.match(/(?:rbxassetid:\/\/|assetid=|[?&]id=|\/asset\/?\?id=)(\d{4,})/i);
  if (match) return Number(match[1]);
  const digits = text.match(/\d{5,}/g);
  return digits ? Number(digits[digits.length - 1]) : null;
}

/** Every asset id mentioned in a blob of pasted text, in order. */
export function parseAssetIds(value) {
  const ids = [];
  for (const token of String(value ?? '').split(/[\s,;]+/)) {
    const id = parseAssetId(token);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'gif';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'bmp';
  return null;
}

function looksLikeXml(bytes) {
  let index = 0;
  while (index < bytes.length && index < 8 && [0x20, 0x09, 0x0a, 0x0d, 0xef, 0xbb, 0xbf].includes(bytes[index])) index += 1;
  return bytes[index] === 0x3c; // '<'
}

function decodeText(bytes) {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** A Creator Store material pack downloads as a model, not an image. */
function looksLikeModel(bytes) {
  if (bytes.length >= 8 && decodeText(bytes.subarray(0, 8)) === '<roblox!') return true;
  const head = decodeText(bytes.subarray(0, 512)).trimStart();
  return head.startsWith('<roblox') && /<Item[\s>]/i.test(head);
}

/**
 * Reads the four map ids out of a model (a SurfaceAppearance inside a part,
 * or MaterialVariants saved to file). Returns slot → id, or null.
 */
async function modelMaterialIds(bytes) {
  if (!looksLikeModel(bytes)) return null;
  try {
    const { parseRobloxModel, readRobloxMaterials } = await import('./rbxFile.js');
    const model = parseRobloxModel(bytes);
    const entries = readRobloxMaterials(model.instances);
    const merged = {};
    for (const entry of entries) {
      for (const [slot, raw] of Object.entries(entry.ids)) {
        const id = parseAssetId(raw);
        if (id && merged[slot] === undefined) merged[slot] = id;
      }
    }
    return Object.keys(merged).length ? merged : null;
  } catch {
    return null;
  }
}

/** Roblox texture packs are a tiny XML document naming four image assets. */
export function parseTexturePack(bytes) {
  if (!looksLikeXml(bytes)) return null;
  const text = decodeText(bytes);
  if (!/<roblox[\s>]/i.test(text.slice(0, 400))) return null;
  const pick = (tag) => {
    const match = text.match(new RegExp(`<${tag}[^>]*>\\s*(\\d+)\\s*</${tag}>`, 'i'));
    return match ? Number(match[1]) : null;
  };
  const pack = {
    color: pick('color'),
    normal: pick('normal'),
    roughness: pick('roughness'),
    metalness: pick('metalness'),
    height: pick('height'),
  };
  const values = [pack.color, pack.normal, pack.roughness, pack.metalness, pack.height].filter(Boolean);
  return values.length ? pack : null;
}

async function requestAsset(id) {
  const url = `${ASSET_PATH}${id}`;
  let response;
  try {
    response = await fetch(url, { headers: { Accept: '*/*' } });
  } catch (error) {
    throw new Error(`Could not reach the asset proxy for ${id}. Run the app with "npm run dev" so /roblox is proxied.`);
  }
  const type = response.headers.get('content-type') ?? '';
  // In a production build /roblox is not proxied and Vite answers with index.html.
  if (type.includes('text/html')) {
    try {
      response = await fetch(`${DIRECT_PATH}${id}`, { headers: { Accept: '*/*' } });
    } catch (error) {
      throw new Error(`Asset ${id} needs the dev server proxy (CORS blocked the direct download).`);
    }
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Roblox refused asset ${id} (private, moderated, or deleted).`);
    }
    if (response.status === 404) throw new Error(`Asset ${id} was not found on Roblox.`);
    throw new Error(`Asset ${id} failed with HTTP ${response.status}.`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length) throw new Error(`Asset ${id} came back empty.`);
  return bytes;
}

function toMap(bytes, kind, id, slot = 'color') {
  return {
    blob: new Blob([bytes], { type: MIME[kind] ?? 'application/octet-stream' }),
    name: `${id}_${slot}.${kind === 'jpeg' ? 'jpg' : kind}`,
    token: `roblox:${id}:${bytes.length}`,
  };
}

async function loadImageBytes(id) {
  const bytes = await requestAsset(id);
  const pack = parseTexturePack(bytes);
  if (pack) {
    for (const candidate of [pack.color, pack.normal, pack.roughness, pack.metalness, pack.height]) {
      if (!candidate) continue;
      const childBytes = await requestAsset(candidate);
      const childKind = sniffImage(childBytes);
      if (childKind) return { bytes: childBytes, kind: childKind, resolvedId: candidate };
    }
    throw new Error(`Asset ${id} is a texture pack without a readable image.`);
  }
  const modelIds = await modelMaterialIds(bytes);
  if (modelIds) {
    for (const candidate of [modelIds.color, modelIds.normal, modelIds.roughness, modelIds.metalness]) {
      if (!candidate) continue;
      const childBytes = await requestAsset(candidate);
      const childKind = sniffImage(childBytes);
      if (childKind) return { bytes: childBytes, kind: childKind, resolvedId: candidate };
    }
    throw new Error(`Asset ${id} is a material model without a readable image.`);
  }
  const kind = sniffImage(bytes);
  if (!kind) {
    const text = decodeText(bytes.subarray(0, 240)).trim().replace(/\s+/g, ' ');
    throw new Error(`Asset ${id} is not an image${text ? ` (${text.slice(0, 90)})` : ''}.`);
  }
  return { bytes, kind, resolvedId: id };
}

/** One image for the decal library. */
export async function fetchRobloxImage(id) {
  const { bytes, kind, resolvedId } = await loadImageBytes(id);
  return {
    blob: new Blob([bytes], { type: MIME[kind] }),
    name: `Roblox ${resolvedId}`,
    sourceId: String(resolvedId),
    width: null,
    height: null,
  };
}

/**
 * Downloads the four maps for one material. `ids` maps slot → asset id; any
 * slot may be missing. Texture-pack ids are expanded into their child maps.
 */
export async function fetchRobloxMaterialMaps(ids) {
  const maps = {};
  const errors = [];
  const record = (slot, bytes, kind, id) => {
    if (!bytes || !kind || maps[slot]) return;
    maps[slot] = toMap(bytes, kind, id, slot);
  };

  for (const [slot, rawId] of Object.entries(ids)) {
    const id = parseAssetId(rawId);
    if (!id) continue;
    try {
      const bytes = await requestAsset(id);
      const pack = parseTexturePack(bytes);
      if (pack) {
        for (const packSlot of ['color', 'normal', 'roughness', 'metalness']) {
          if (maps[packSlot] || !pack[packSlot]) continue;
          const childBytes = await requestAsset(pack[packSlot]);
          record(packSlot, childBytes, sniffImage(childBytes), pack[packSlot]);
        }
        continue;
      }
      const modelIds = await modelMaterialIds(bytes);
      if (modelIds) {
        for (const packSlot of ['color', 'normal', 'roughness', 'metalness']) {
          if (maps[packSlot] || !modelIds[packSlot]) continue;
          const childBytes = await requestAsset(modelIds[packSlot]);
          record(packSlot, childBytes, sniffImage(childBytes), modelIds[packSlot]);
        }
        continue;
      }
      const kind = sniffImage(bytes);
      if (!kind) {
        errors.push(`Asset ${id} is not an image.`);
        continue;
      }
      record(slot, bytes, kind, id);
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { maps, errors };
}

/* ------------------------------------------------------------------ */
/* Paste-a-list parsing                                                */
/* ------------------------------------------------------------------ */

const SLOT_HINTS = [
  ['color', /colou?r|albedo|diffuse|base/i],
  ['normal', /normal|nrm/i],
  ['roughness', /rough/i],
  ['metalness', /metal/i],
];

/**
 * Parses pasted lines into material entries.
 *   Brick: 123, 456, 789          ids in Roblox order (Color, Normal, Rough, Metal)
 *   Brick ColorMap: 123
 *   Brick ColorMap 123 NormalMap 456
 *   Brick: 9439632387             a texture pack id expands by itself
 */
export function parseMaterialIdLines(text) {
  const entries = [];
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const [head, ...rest] = line.split(':');
    const hasColon = rest.length > 0;
    const name = hasColon ? head.trim() : (line.match(/^[^\d]+/)?.[0]?.trim() ?? '');
    const body = hasColon ? rest.join(':') : line;
    const ids = {};
    const loose = [];
    const tokens = body.split(/[\s,;]+/).filter(Boolean);
    let pendingSlot = null;
    for (const token of tokens) {
      const id = parseAssetId(token);
      if (/^[a-z]+$/i.test(token)) {
        const hinted = SLOT_HINTS.find(([, test]) => test.test(token));
        pendingSlot = hinted ? hinted[0] : null;
        continue;
      }
      if (!id) continue;
      if (pendingSlot) { ids[pendingSlot] = id; pendingSlot = null; }
      else loose.push(id);
    }
    const order = ['color', 'normal', 'roughness', 'metalness'];
    loose.forEach((id, index) => {
      if (index < order.length && ids[order[index]] === undefined) ids[order[index]] = id;
    });
    if (!Object.keys(ids).length) continue;
    entries.push({ name: name || `Roblox Material ${entries.length + 1}`, ids });
  }
  return entries;
}
