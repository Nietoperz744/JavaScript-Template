/**
 * Roblox model files (.rbxm binary and .rbxmx XML).
 *
 * Only what the editor needs is decoded: instance class names, names, and the
 * handful of properties that carry material and decal data. Property types the
 * editor does not use are skipped by chunk framing, so a model exported from
 * Studio does not fail because of CFrame or physics data.
 */

import { parseAssetId } from './robloxAssets.js';

/* ------------------------------------------------------------------ */
/* LZ4 block decompression (Roblox stores non-basic props compressed)  */
/* ------------------------------------------------------------------ */

function lz4Decompress(src) {
  let out = new Uint8Array(Math.max(128, src.length * 4));
  let op = 0;
  const ensure = (needed) => {
    if (needed <= out.length) return;
    let size = out.length;
    while (size < needed) size *= 2;
    const next = new Uint8Array(size);
    next.set(out.subarray(0, op));
    out = next;
  };
  let sp = 0;
  while (sp < src.length) {
    const token = src[sp];
    sp += 1;
    let literals = token >>> 4;
    if (literals === 15) {
      let byte = 255;
      while (byte === 255) {
        byte = src[sp];
        sp += 1;
        literals += byte;
      }
    }
    ensure(op + literals);
    out.set(src.subarray(sp, sp + literals), op);
    sp += literals;
    op += literals;
    if (sp >= src.length) break;
    const offset = src[sp] | (src[sp + 1] << 8);
    sp += 2;
    let length = (token & 15) + 4;
    if ((token & 15) === 15) {
      let byte = 255;
      while (byte === 255) {
        byte = src[sp];
        sp += 1;
        length += byte;
      }
    }
    if (!offset || offset > op) throw new Error('Corrupt LZ4 block in model file.');
    ensure(op + length);
    for (let index = 0; index < length; index += 1) {
      out[op] = out[op - offset];
      op += 1;
    }
  }
  return out.subarray(0, op);
}

/* ------------------------------------------------------------------ */
/* Binary helpers                                                      */
/* ------------------------------------------------------------------ */

function readU32LE(bytes, pos) {
  return (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24)) >>> 0;
}

function readU32BE(bytes, pos) {
  return ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
}

function readI32BE(bytes, pos) {
  return (((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) | 0);
}

function decodeText(bytes) {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Roblox transposes arrays of fixed-size values: value i byte j at j*count+i. */
function interleave(bytes, count, size) {
  if (count <= 1) return bytes.subarray(0, count * size);
  const out = new Uint8Array(count * size);
  for (let index = 0; index < count; index += 1) {
    for (let byte = 0; byte < size; byte += 1) {
      out[index * size + byte] = bytes[byte * count + index];
    }
  }
  return out;
}

function zz32(value) {
  return (value >>> 1) ^ -(value & 1);
}

/** Roblox floats keep the sign bit at the end, then store big-endian. */
function robloxFloat(bytes, pos) {
  const raw = readU32BE(bytes, pos);
  const ieee = ((raw & 1) << 31) | (raw >>> 1);
  const scratch = new DataView(new ArrayBuffer(4));
  scratch.setUint32(0, ieee >>> 0);
  return scratch.getFloat32(0);
}

const BASIC_TYPES = new Set([0x01, 0x02, 0x03, 0x04]);

function decodeContentValues(body, count) {
  const values = new Array(count).fill('');
  if (!count) return values;
  const typeBytes = interleave(body, count, 4);
  const types = [];
  for (let index = 0; index < count; index += 1) types.push(readU32BE(typeBytes, index * 4));
  let pos = count * 4;
  const uriCount = readU32LE(body, pos);
  pos += 4;
  const uris = [];
  for (let index = 0; index < uriCount; index += 1) {
    const length = readU32LE(body, pos);
    pos += 4;
    uris.push(decodeText(body.subarray(pos, pos + length)));
    pos += length;
  }
  const objectCount = readU32LE(body, pos);
  pos += 4 + objectCount * 4;
  const externalCount = readU32LE(body, pos);
  pos += 4 + externalCount * 4;
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    if (types[index] === 1) {
      values[index] = uris[cursor] ?? '';
      cursor += 1;
    }
  }
  return values;
}

function decodePropertyValues(typeId, body, count, sharedStrings) {
  switch (typeId) {
    case 0x01: {
      const values = [];
      let pos = 0;
      for (let index = 0; index < count; index += 1) {
        const length = readU32LE(body, pos);
        pos += 4;
        values.push(decodeText(body.subarray(pos, pos + length)));
        pos += length;
      }
      return values;
    }
    case 0x02:
      return Array.from({ length: count }, (_, index) => body[index] === 1);
    case 0x03: {
      const bytes = interleave(body, count, 4);
      return Array.from({ length: count }, (_, index) => zz32(readI32BE(bytes, index * 4)));
    }
    case 0x04: {
      const bytes = interleave(body, count, 4);
      return Array.from({ length: count }, (_, index) => robloxFloat(bytes, index * 4));
    }
    case 0x09:
      return Array.from({ length: count }, (_, index) => body[index] ?? 0);
    case 0x12: {
      const bytes = interleave(body, count, 4);
      return Array.from({ length: count }, (_, index) => readU32BE(bytes, index * 4));
    }
    case 0x1c: {
      const bytes = interleave(body, count, 4);
      return Array.from({ length: count }, (_, index) => sharedStrings[readU32BE(bytes, index * 4)] ?? '');
    }
    case 0x22:
      return decodeContentValues(body, count);
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Binary parser                                                       */
/* ------------------------------------------------------------------ */

function binaryChunkName(bytes, pos) {
  return decodeText(bytes.subarray(pos, pos + 4)).replace(/\0+$/, '');
}

function parseBinary(bytes) {
  const magic = decodeText(bytes.subarray(0, 8));
  if (magic !== '<roblox!') throw new Error('Not a Roblox binary model file.');
  let pos = 32;
  const classes = new Map();
  let sharedStrings = [];
  let guard = 0;

  while (pos + 16 <= bytes.length && guard < 100000) {
    guard += 1;
    const name = binaryChunkName(bytes, pos);
    const compressedLength = readU32LE(bytes, pos + 4);
    const uncompressedLength = readU32LE(bytes, pos + 8);
    const dataStart = pos + 16;
    let body = bytes.subarray(dataStart, dataStart + (compressedLength || uncompressedLength));
    pos = dataStart + (compressedLength || uncompressedLength);
    if (!name || name === 'END') break;

    if (compressedLength) {
      if (body[0] === 0x28 && body[1] === 0xb5 && body[2] === 0x2f && body[3] === 0xfd) {
        throw new Error('This model uses ZSTD compression, which is not supported. Re-save it from Studio.');
      }
      body = lz4Decompress(body);
    }

    if (name === 'SSTR') {
      const count = readU32LE(body, 4);
      let cursor = 8;
      sharedStrings = [];
      for (let index = 0; index < count; index += 1) {
        cursor += 16;
        const length = readU32LE(body, cursor);
        cursor += 4;
        sharedStrings.push(decodeText(body.subarray(cursor, cursor + length)));
        cursor += length;
      }
      continue;
    }
    if (name === 'INST') {
      const classId = readU32LE(body, 0);
      const nameLength = readU32LE(body, 4);
      const className = decodeText(body.subarray(8, 8 + nameLength));
      const format = body[8 + nameLength];
      let cursor = 8 + nameLength + 1;
      const instanceCount = readU32LE(body, cursor);
      cursor += 4;
      classes.set(classId, { name: className, count: instanceCount, props: {} });
      continue;
    }
    if (name === 'PROP') {
      const classId = readU32LE(body, 0);
      const nameLength = readU32LE(body, 4);
      const propName = decodeText(body.subarray(8, 8 + nameLength));
      let cursor = 8 + nameLength;
      const typeId = body[cursor];
      cursor += 1;
      const entry = classes.get(classId);
      if (!entry) continue;
      let values = body.subarray(cursor);
      if (!BASIC_TYPES.has(typeId)) {
        try {
          values = lz4Decompress(values);
        } catch (error) {
          continue;
        }
      }
      const decoded = decodePropertyValues(typeId, values, entry.count, sharedStrings);
      if (decoded) entry.props[propName] = decoded;
      continue;
    }
  }

  const instances = [];
  for (const entry of classes.values()) {
    for (let index = 0; index < entry.count; index += 1) {
      const props = {};
      for (const [key, values] of Object.entries(entry.props)) props[key] = values[index];
      instances.push({ className: entry.name, props });
    }
  }
  return instances;
}

/* ------------------------------------------------------------------ */
/* XML parser (.rbxmx)                                                 */
/* ------------------------------------------------------------------ */

function xmlItemName(item) {
  const properties = [...item.children].find((child) => child.tagName === 'Properties');
  if (!properties) return '';
  const node = [...properties.children].find((child) => child.tagName === 'string' && child.getAttribute('name') === 'Name');
  return node ? (node.textContent ?? '').trim() : '';
}

/** Nearest enclosing Item's name, so a SurfaceAppearance can be named after its MeshPart. */
function xmlParentName(item) {
  let parent = item.parentElement;
  while (parent && parent.tagName !== 'Item') parent = parent.parentElement;
  return parent ? xmlItemName(parent) : '';
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The .rbxmx file is not valid XML.');
  const items = [...doc.getElementsByTagName('Item')];
  return items.map((item) => {
    const className = item.getAttribute('class') ?? '';
    const props = {};
    const properties = [...item.children].find((child) => child.tagName === 'Properties');
    if (properties) {
      for (const node of properties.children) {
        const propName = node.getAttribute('name');
        if (!propName) continue;
        switch (node.tagName) {
          case 'string':
          case 'ProtectedString':
          case 'BinaryString':
            props[propName] = node.textContent ?? '';
            break;
          case 'float':
          case 'double':
          case 'int':
          case 'int64':
            props[propName] = Number(node.textContent);
            break;
          case 'bool':
            props[propName] = String(node.textContent).trim() === 'true';
            break;
          case 'token':
            props[propName] = Number(node.textContent);
            break;
          case 'Content':
          case 'ContentId':
            props[propName] = (node.querySelector('url')?.textContent ?? node.textContent ?? '').trim();
            break;
          default:
            props[propName] = (node.textContent ?? '').trim();
        }
      }
    }
    return { className, props, parentName: xmlParentName(item) };
  });
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function parseRobloxModel(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!bytes.length) throw new Error('The file is empty.');
  const head = decodeText(bytes.subarray(0, 8));
  if (head === '<roblox!') return { format: 'rbxm', instances: parseBinary(bytes) };
  const text = decodeText(bytes);
  if (/<roblox[\s>]/.test(text.slice(0, 200))) return { format: 'rbxmx', instances: parseXml(text) };
  if (text.trimStart().startsWith('<')) throw new Error('This XML file is not a Roblox model (.rbxmx).');
  throw new Error('Not a Roblox model file. Save the instance with "Save to File" in Studio (.rbxm) or as XML (.rbxmx).');
}

const FACE_NAMES = ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'];

/** Studio's serialized property names are not always the reflected ones. */
function prop(props, ...names) {
  for (const name of names) {
    if (props[name] !== undefined) return props[name];
  }
  const wanted = names.map((name) => name.toLowerCase());
  for (const [key, value] of Object.entries(props)) {
    if (wanted.includes(key.toLowerCase())) return value;
  }
  return undefined;
}

/** MaterialVariant and SurfaceAppearance store the same four map slots. */
const MATERIAL_CLASSES = new Set(['MaterialVariant', 'SurfaceAppearance']);

export function readRobloxMaterials(instances) {
  const results = [];
  const seen = new Set();
  for (const instance of instances) {
    if (!MATERIAL_CLASSES.has(instance.className)) continue;
    const props = instance.props;
    const ids = {
      color: prop(props, 'ColorMap', 'ColorMapContent'),
      normal: prop(props, 'NormalMap', 'NormalMapContent'),
      roughness: prop(props, 'RoughnessMap', 'RoughnessMapContent'),
      metalness: prop(props, 'MetalnessMap', 'MetalnessMapContent'),
    };
    const present = Object.entries(ids)
      .map(([slot, value]) => [slot, parseAssetId(value)])
      .filter(([, id]) => id);
    if (!present.length) continue;
    // A MaterialVariant and the SurfaceAppearance copies of it often sit in the
    // same file; import one material per unique set of ids.
    const signature = present.map(([slot, id]) => `${slot}:${id}`).sort().join('|');
    if (seen.has(signature)) continue;
    seen.add(signature);
    const surface = instance.className === 'SurfaceAppearance';
    const fallback = surface ? `SurfaceAppearance ${results.length + 1}` : `MaterialVariant ${results.length + 1}`;
    results.push({
      name: (surface ? instance.parentName : prop(props, 'Name')) || fallback,
      ids,
      studsPerTileU: Number(prop(props, 'StudsPerTileU')) || 3,
      studsPerTileV: Number(prop(props, 'StudsPerTileV')) || 3,
    });
  }
  return results;
}

export function readRobloxTextures(instances) {
  const results = [];
  for (const instance of instances) {
    if (instance.className !== 'Texture' && instance.className !== 'Decal') continue;
    const props = instance.props;
    const rawId = prop(props, 'Texture', 'TextureId', 'TextureContent');
    const assetId = parseAssetId(rawId);
    if (!assetId) continue;
    const faceIndex = Number(prop(props, 'Face'));
    results.push({
      className: instance.className,
      name: prop(props, 'Name') || `${instance.className} ${results.length + 1}`,
      assetId,
      face: FACE_NAMES[Number.isFinite(faceIndex) ? faceIndex : 5] ?? 'Front',
      transparency: Number(prop(props, 'Transparency')) || 0,
      studsPerTileU: Number(prop(props, 'StudsPerTileU')) || 3,
      studsPerTileV: Number(prop(props, 'StudsPerTileV')) || 3,
    });
  }
  return results;
}
