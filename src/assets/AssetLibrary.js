/**
 * Persistent asset inventory.
 *
 * Records are stored in IndexedDB so imported meshes, textures and decals
 * survive a page reload. Each record keeps the raw files as Blobs, which means
 * a single inventory entry can rebuild itself later without the original files.
 *
 * The same records are also mirrored into `public/assets/library/` by the dev
 * server (see repoLibrary.js), so the inventory travels with the git repository
 * between computers instead of staying in one browser profile.
 */

import { deleteRepoAsset, loadRepoAssets, saveRepoAsset } from './repoLibrary.js';

const DB_NAME = 'browser-game-asset-library';
const DB_VERSION = 1;
const STORE = 'assets';

export function createAssetId() {
  return `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function digest(buffer) {
  try {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch (error) {
    // crypto.subtle is unavailable outside a secure context; size still gives
    // us a stable (if weaker) identity for the session.
    return `size-${buffer.byteLength}`;
  }
}

/** Content-only hash: importing the same export twice from different folders collides. */
export async function hashAssetFiles(files) {
  const digests = [];
  for (const file of files) {
    const buffer = await file.blob.arrayBuffer();
    digests.push(await digest(buffer));
  }
  digests.sort();
  return digests.join(':');
}

export class AssetLibrary {
  constructor() {
    this.items = [];
    this.listeners = new Set();
    this.db = null;
  }

  async init() {
    try {
      this.db = await openDatabase();
      this.items = await new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).getAll();
        request.onsuccess = () => resolve(request.result ?? []);
        request.onerror = () => reject(request.error);
      });
    } catch (error) {
      console.warn('[Assets] IndexedDB is unavailable. The inventory will only last this session.', error);
      this.db = null;
      this.items = [];
    }
    await this.mergeRepoAssets();
    this.items.sort((a, b) => a.createdAt - b.createdAt);
    // Anything that only exists in this browser is copied into the repo once,
    // so an existing inventory does not have to be imported again.
    void this.syncMissingToRepo();
    return this;
  }

  /** Records checked into public/assets/library win over the local cache. */
  async mergeRepoAssets() {
    // Model bundles are hundreds of megabytes: only fetch what the cache is
    // missing or a newer version of.
    const records = await loadRepoAssets({
      needs: (entry) => {
        const known = this.items.find((item) => item.id === entry.id);
        return !(known?.repo && known.updatedAt === entry.updatedAt);
      },
    });
    for (const record of records) {
      const index = this.items.findIndex((item) => item.id === record.id);
      if (index >= 0) this.items[index] = record;
      else this.items.push(record);
    }
    void this.cacheRepoAssets(records);
  }

  /** Keeps what was just downloaded, so the next boot has nothing to fetch. */
  async cacheRepoAssets(records) {
    if (!this.db) return;
    for (const record of records) {
      try {
        await this.writeToDatabase(record);
      } catch {
        // A cache miss only means this asset is downloaded again next time.
      }
    }
  }

  async syncMissingToRepo() {
    const pending = this.items.filter((item) => !item.repo);
    if (!pending.length) return;
    let copied = 0;
    for (const record of pending) {
      const saved = await saveRepoAsset(record);
      if (!saved) return;
      record.repo = true;
      copied += 1;
      try {
        await this.writeToDatabase(record);
      } catch {
        // The repo copy is the durable one; a cache write failure is harmless.
      }
    }
    console.info(`[Assets] Copied ${copied} asset${copied === 1 ? '' : 's'} into public/assets/library.`);
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(detail = {}) {
    for (const listener of this.listeners) {
      try {
        listener(detail);
      } catch (error) {
        console.warn('[Assets] Inventory listener failed', error);
      }
    }
  }

  all() {
    return [...this.items];
  }

  get(id) {
    return this.items.find((item) => item.id === id) ?? null;
  }

  byHash(hash) {
    if (!hash) return null;
    return this.items.find((item) => item.hash === hash) ?? null;
  }

  byName(name) {
    const needle = String(name ?? '').toLowerCase();
    if (!needle) return null;
    return this.items.find((item) => item.name.toLowerCase() === needle) ?? null;
  }

  uniqueName(base) {
    const cleaned = String(base ?? '').trim() || 'Asset';
    const used = new Set(this.items.map((item) => item.name.toLowerCase()));
    if (!used.has(cleaned.toLowerCase())) return cleaned;
    let index = 2;
    while (used.has(`${cleaned} ${index}`.toLowerCase())) index += 1;
    return `${cleaned} ${index}`;
  }

  async save(record) {
    const entry = { ...record, updatedAt: record.updatedAt ?? Date.now() };
    // Repo first, so the browser cache remembers whether the copy succeeded.
    entry.repo = await saveRepoAsset(entry);
    try {
      await this.writeToDatabase(entry);
    } catch (error) {
      console.error(`[Assets] Could not persist "${entry.name}"`, error);
      throw error;
    }
    const index = this.items.findIndex((item) => item.id === entry.id);
    if (index >= 0) this.items[index] = entry;
    else this.items.push(entry);
    this.notify({ type: 'save', record: entry });
    return entry;
  }

  async remove(id) {
    await deleteRepoAsset(id);
    if (this.db) {
      try {
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (error) {
        console.error('[Assets] Could not delete asset', error);
        throw error;
      }
    }
    this.items = this.items.filter((item) => item.id !== id);
    this.notify({ type: 'remove', id });
  }

  /** IndexedDB write without the inventory bookkeeping; throws on failure. */
  async writeToDatabase(entry) {
    if (!this.db) return;
    await new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
