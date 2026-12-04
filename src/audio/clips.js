/**
 * SOUND CLIPS
 *
 * Built-in sounds are synthesised (no files to ship), imported clips live in
 * IndexedDB so they survive a reload. Both are addressed by one string id:
 * `builtin:*` for the synth presets, `clip-*` for an imported file.
 */

export const BUILTIN_SOUNDS = [
  {
    id: 'builtin:chime', label: 'Chime', kind: 'sound',
    notes: [[523.25, 0, 0.32], [659.25, 0.11, 0.34], [783.99, 0.22, 0.46]],
  },
  {
    id: 'builtin:blip', label: 'Blip', kind: 'sound',
    notes: [[880, 0, 0.09, 'square']],
  },
  {
    id: 'builtin:powerup', label: 'Power up', kind: 'sound',
    notes: [[392, 0, 0.1], [523.25, 0.09, 0.1], [659.25, 0.18, 0.1], [783.99, 0.27, 0.24]],
  },
  {
    id: 'builtin:alarm', label: 'Alarm', kind: 'sound',
    notes: [[466, 0, 0.18, 'sawtooth'], [349, 0.2, 0.18, 'sawtooth'], [466, 0.4, 0.18, 'sawtooth']],
  },
  {
    id: 'builtin:thud', label: 'Thud', kind: 'sound',
    notes: [[86, 0, 0.3, 'sine']],
  },
  {
    id: 'builtin:step', label: 'Footstep', kind: 'sound',
    notes: [[120, 0, 0.07, 'triangle'], [80, 0.03, 0.09, 'sine']],
  },
  {
    id: 'builtin:calm', label: 'Calm loop', kind: 'music', loop: 6,
    notes: [[261.63, 0, 1.4, 'sine'], [329.63, 0.9, 1.4, 'sine'], [392, 1.8, 1.6, 'sine'], [329.63, 3, 1.4, 'sine'], [293.66, 3.9, 2, 'sine']],
  },
  {
    id: 'builtin:drive', label: 'Drive loop', kind: 'music', loop: 2.4,
    notes: [[110, 0, 0.32, 'square'], [220, 0.3, 0.18, 'square'], [146.83, 0.6, 0.32, 'square'], [220, 0.9, 0.18, 'square'], [110, 1.2, 0.32, 'square'], [246.94, 1.5, 0.18, 'square'], [164.81, 1.8, 0.32, 'square'], [220, 2.1, 0.18, 'square']],
  },
  {
    id: 'builtin:wind', label: 'Wind loop', kind: 'music', loop: 7.5,
    notes: [[196, 0, 3.4, 'sine'], [233.08, 2.6, 3.4, 'sine'], [174.61, 5, 3.2, 'sine']],
  },
];

export function soundLabel(id) {
  return BUILTIN_SOUNDS.find((sound) => sound.id === id)?.label ?? 'No sound';
}

export function builtinSound(id) {
  return BUILTIN_SOUNDS.find((sound) => sound.id === id) ?? null;
}

const AUDIO_DB = 'browser-game-audio';
const AUDIO_STORE = 'clips';

function openAudioDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(AUDIO_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function clipId() {
  if (globalThis.crypto?.randomUUID) return `clip-${globalThis.crypto.randomUUID()}`;
  return `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function saveAudioClip({ name, blob }) {
  const db = await openAudioDb();
  const record = { id: clipId(), name: name || 'Sound', size: blob.size, blob, createdAt: Date.now() };
  await new Promise((resolve, reject) => {
    const request = db.transaction(AUDIO_STORE, 'readwrite').objectStore(AUDIO_STORE).put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  db.close();
  return { id: record.id, name: record.name };
}

export async function listAudioClips() {
  try {
    const db = await openAudioDb();
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction(AUDIO_STORE, 'readonly').objectStore(AUDIO_STORE).getAll();
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return records.map(({ id, name, size }) => ({ id, name, size }));
  } catch (error) {
    console.warn('[Audio] Could not read imported sounds.', error);
    return [];
  }
}

export async function getAudioClip(id) {
  const db = await openAudioDb();
  const record = await new Promise((resolve, reject) => {
    const request = db.transaction(AUDIO_STORE, 'readonly').objectStore(AUDIO_STORE).get(id);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return record;
}
