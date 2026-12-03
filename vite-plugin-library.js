/**
 * REPO LIBRARY STORE
 *
 * The asset/material inventory normally lives in IndexedDB, which is tied to
 * one browser profile on one computer. This dev-server middleware lets the app
 * copy that inventory into the project folder instead:
 *
 *   public/assets/library/
 *     manifest.json          asset / material / texture records (no binaries)
 *     editor-layout.json     the editor's current map layout
 *     models/<assetId>/…     imported model bundles (.glb/.gltf/.bin/textures)
 *     thumbnails/<id>.png    inventory previews
 *     material-maps/<id>/…   custom MaterialVariant maps
 *     textures/<id>.…        imported Texture/Decal images
 *
 * Because it lives under `public/`, the folder is committed with git, served by
 * Vite, and copied into `dist/` on a build. Imports still go to IndexedDB too,
 * so a static deployment (or a dev server that is not running) keeps working.
 */

import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const ENDPOINT = '/__library';
const PUBLIC_PREFIX = '/assets/library/';
const LIBRARY_DIRECTORY = 'public/assets/library';
const MAX_UPLOAD = 512 * 1024 * 1024;
const COLLECTIONS = { asset: 'assets', material: 'materials', texture: 'textures' };

/** Manifest writes are read-modify-write, so they run one request at a time. */
let recordQueue = Promise.resolve();

function emptyManifest() {
  return { version: 1, assets: [], materials: [], textures: [] };
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readBody(req, limit = MAX_UPLOAD) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('That file is larger than the local library allows (512 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Keeps every write inside the library folder, whatever the client sends. */
function resolveInside(root, relative) {
  const base = path.resolve(root);
  const target = path.resolve(base, relative);
  if (target !== base && !target.startsWith(`${base}${path.sep}`)) {
    throw new Error(`Invalid library path "${relative}".`);
  }
  return target;
}

async function readManifest(root) {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
    return { ...emptyManifest(), ...parsed };
  } catch {
    return emptyManifest();
  }
}

async function writeManifest(root, manifest) {
  manifest.updatedAt = Date.now();
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

const CONTENT_TYPES = {
  bin: 'application/octet-stream',
  bmp: 'image/bmp',
  gif: 'image/gif',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json; charset=utf-8',
  mtl: 'text/plain; charset=utf-8',
  obj: 'text/plain; charset=utf-8',
  png: 'image/png',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
};

/**
 * Vite indexes `public/` at startup, so files imported afterwards would 404
 * until a restart. Serve the library straight from disk instead.
 */
async function serveLibraryFile(root, req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  let relative;
  try {
    relative = decodeURIComponent(pathname.slice(PUBLIC_PREFIX.length));
  } catch {
    return false;
  }
  let target;
  let stat;
  try {
    target = resolveInside(root, relative);
    stat = await fs.stat(target);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const extension = path.extname(target).slice(1).toLowerCase();
  res.statusCode = 200;
  res.setHeader('content-type', CONTENT_TYPES[extension] ?? 'application/octet-stream');
  res.setHeader('content-length', stat.size);
  res.setHeader('cache-control', 'no-cache');
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  await new Promise((resolve, reject) => {
    const stream = createReadStream(target);
    stream.on('error', reject);
    stream.on('close', resolve);
    stream.pipe(res);
  });
  return true;
}

function recordFiles(kind, record) {
  if (kind === 'asset') {
    return [
      record.thumbnailPath,
      ...(record.files ?? []).map((file) => file?.storedAs),
    ].filter(Boolean);
  }
  if (kind === 'material') {
    return Object.values(record.maps ?? {}).map((map) => map?.storedAs).filter(Boolean);
  }
  if (kind === 'texture') return record.storedAs ? [record.storedAs] : [];
  return [];
}

async function handleRecords(root, req, res, url) {
  const manifest = await readManifest(root);

  if (req.method === 'POST') {
    const { kind, record } = JSON.parse((await readBody(req)).toString('utf8'));
    const collection = COLLECTIONS[kind];
    if (!collection || !record?.id) return sendJson(res, 400, { error: 'Unknown record kind.' });
    const list = manifest[collection];
    const index = list.findIndex((item) => item.id === record.id);
    const previous = index >= 0 ? list[index] : null;
    const entry = { ...previous, ...record };
    // A rename re-saves a record whose preview is already a file URL.
    if (kind === 'asset' && !entry.thumbnailPath) {
      entry.thumbnailPath = previous?.thumbnailPath ?? null;
    }
    if (index >= 0) list[index] = entry;
    else list.push(entry);
    await writeManifest(root, manifest);
    return sendJson(res, 200, { saved: true, id: record.id });
  }

  if (req.method === 'DELETE') {
    const kind = url.searchParams.get('kind');
    const id = url.searchParams.get('id');
    const collection = COLLECTIONS[kind];
    if (!collection || !id) return sendJson(res, 400, { error: 'A record kind and id are required.' });
    const index = manifest[collection].findIndex((item) => item.id === id);
    if (index < 0) return sendJson(res, 200, { removed: false });
    const [record] = manifest[collection].splice(index, 1);
    await writeManifest(root, manifest);
    const files = recordFiles(kind, record);
    for (const relative of files) {
      try {
        await fs.unlink(resolveInside(root, relative));
      } catch {
        // The file was already gone; the record still needs to disappear.
      }
    }
    for (const directory of new Set(files.map((relative) => path.dirname(relative)))) {
      try {
        await fs.rmdir(resolveInside(root, directory));
      } catch {
        // Not empty (other files still use it) or already removed.
      }
    }
    return sendJson(res, 200, { removed: true });
  }

  return sendJson(res, 405, { error: 'Use POST or DELETE on this endpoint.' });
}

async function handleRequest(root, req, res, url) {
  const route = url.pathname.slice(ENDPOINT.length) || '/';

  if (route === '/manifest' && req.method === 'GET') {
    return sendJson(res, 200, await readManifest(root));
  }

  if (route === '/layout') {
    if (req.method === 'GET') {
      try {
        const layout = JSON.parse(await fs.readFile(path.join(root, 'editor-layout.json'), 'utf8'));
        return sendJson(res, 200, { layout: Array.isArray(layout) ? layout : null });
      } catch {
        return sendJson(res, 200, { layout: null });
      }
    }
    if (req.method === 'PUT') {
      const layout = JSON.parse((await readBody(req)).toString('utf8'));
      if (!Array.isArray(layout)) {
        return sendJson(res, 400, { error: 'The layout must be an array of placements.' });
      }
      await fs.mkdir(root, { recursive: true });
      await fs.writeFile(path.join(root, 'editor-layout.json'), `${JSON.stringify(layout, null, 2)}\n`, 'utf8');
      return sendJson(res, 200, { saved: true, placements: layout.length });
    }
  }

  if (route === '/blob' && req.method === 'PUT') {
    const relative = url.searchParams.get('path');
    if (!relative) return sendJson(res, 400, { error: 'A library path is required.' });
    const target = resolveInside(root, relative);
    const body = await readBody(req);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, body);
    return sendJson(res, 200, { saved: true, path: relative, bytes: body.length });
  }

  if (route === '/records') {
    const response = recordQueue.then(() => handleRecords(root, req, res, url));
    recordQueue = response.catch(() => {});
    return response;
  }

  return sendJson(res, 404, { error: 'Unknown library endpoint.' });
}

export function libraryStorePlugin() {
  return {
    name: 'repo-library-store',
    apply: 'serve',
    configureServer(server) {
      const root = path.resolve(server.config.root, LIBRARY_DIRECTORY);
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();
        const url = new URL(req.url, 'http://library.local');
        if (url.pathname.startsWith(PUBLIC_PREFIX)) {
          serveLibraryFile(root, req, res, url.pathname)
            .then((served) => { if (!served) next(); })
            .catch(next);
          return;
        }
        if (!url.pathname.startsWith(ENDPOINT)) return next();
        handleRequest(root, req, res, url).catch((error) => {
          console.error('[Library] Request failed:', error);
          if (res.headersSent) {
            res.end();
            return;
          }
          sendJson(res, 500, { error: error?.message ?? 'The local library could not complete that request.' });
        });
      });
    },
  };
}
