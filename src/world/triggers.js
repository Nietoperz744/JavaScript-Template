import * as THREE from 'three';

/**
 * Trigger volumes: invisible areas placed in edit mode that run one action when
 * the player walks inside during play. The action family is the trigger's mode.
 */

export const TRIGGER_MODES = [
  { id: 'sound', label: 'SOUND', hint: 'Play a sound effect, change the background music, or stop it.' },
  { id: 'value', label: 'VALUE', hint: 'Change a player value such as move speed or vision.' },
  { id: 'object', label: 'OBJECT', hint: 'Show, hide or toggle another part or model in the world.' },
  { id: 'teleport', label: 'TELEPORT', hint: 'Send the player to an entry point somewhere else in the world.' },
  { id: 'scene', label: 'SCENE', hint: 'Switch the lighting to another time of day or mood.' },
];

/** Each function gets its own translucent colour so volumes read at a glance. */
export const TRIGGER_COLORS = {
  sound: { fill: 0xff8c1a, edge: 0xffc078 },
  value: { fill: 0x22cc6b, edge: 0x8cf5b3 },
  object: { fill: 0x2f7fff, edge: 0x8cc6ff },
  teleport: { fill: 0x22cc6b, edge: 0x7cffae },
  scene: { fill: 0xe63b3b, edge: 0xff9c9c },
};

/** The landing marker for a teleport trigger: always red, in edit mode only. */
export const ENTRY_POINT_COLOR = { fill: 0xff2f3f, edge: 0xff6b74 };

export const SCENE_TRANSITION_SECONDS = 1.4;

export const PLAYER_STATS = [
  { id: 'moveSpeed', label: 'Move speed', min: 0, max: 60, step: 0.5, value: 5.5, unit: 'studs/s' },
  { id: 'fieldOfView', label: 'Vision (field of view)', min: 30, max: 120, step: 1, value: 70, unit: '°' },
  { id: 'fogDistance', label: 'Vision distance (fog)', min: 5, max: 400, step: 5, value: 90, unit: 'studs' },
];

/** Partial Lighting overrides merged onto the saved Lighting service settings. */
export const LIGHTING_PRESETS = {
  Day: {
    clockTime: 13.5, brightness: 3.2, exposure: 1.15,
    sunColor: '#fff2d8', skyColor: '#9bb9c8', fogColor: '#9bb9c8',
    fogStart: 24, fogEnd: 90, ambient: '#d9edff', outdoorAmbient: '#52604c',
  },
  Sunset: {
    clockTime: 18.1, brightness: 2.7, exposure: 1.05,
    sunColor: '#ffb178', skyColor: '#e8a074', fogColor: '#d99a72',
    fogStart: 18, fogEnd: 78, ambient: '#ffd2ab', outdoorAmbient: '#5b4636',
  },
  Night: {
    clockTime: 23.4, brightness: 0.7, exposure: 0.95,
    sunColor: '#8fb6e8', skyColor: '#0b1522', fogColor: '#0d1826',
    fogStart: 12, fogEnd: 62, ambient: '#3d5673', outdoorAmbient: '#0f1720',
  },
  Overcast: {
    clockTime: 11, brightness: 2, exposure: 1,
    sunColor: '#e8ecee', skyColor: '#aab6ba', fogColor: '#a9b5b7',
    fogStart: 30, fogEnd: 110, ambient: '#cfd9dd', outdoorAmbient: '#4d5651',
  },
  Foggy: {
    clockTime: 9, brightness: 2.4, exposure: 1.05,
    sunColor: '#e6ecec', skyColor: '#b8c2c3', fogColor: '#b8c2c3',
    fogStart: 4, fogEnd: 34, ambient: '#dfe7e7', outdoorAmbient: '#5b6360',
  },
};

/**
 * Editable values behind every Lighting preset. CUSTOMIZE copies the chosen
 * preset into these fields so a trigger can use "Night, but with my values".
 */
export const LIGHTING_CUSTOM_FIELDS = [
  { key: 'clockTime', label: 'ClockTime', type: 'number', min: 0, max: 24, step: 0.25 },
  { key: 'brightness', label: 'Brightness', type: 'number', min: 0, max: 8, step: 0.1 },
  { key: 'exposure', label: 'Exposure', type: 'number', min: 0.2, max: 3, step: 0.05 },
  { key: 'fogStart', label: 'FogStart', type: 'number', min: 0, max: 300, step: 1 },
  { key: 'fogEnd', label: 'FogEnd', type: 'number', min: 1, max: 500, step: 1 },
  { key: 'sunColor', label: 'ColorShift_Top', type: 'color' },
  { key: 'skyColor', label: 'SkyColor', type: 'color' },
  { key: 'fogColor', label: 'FogColor', type: 'color' },
  { key: 'ambient', label: 'Ambient', type: 'color' },
  { key: 'outdoorAmbient', label: 'OutdoorAmbient', type: 'color' },
];

/**
 * Built-in sounds are synthesised, so a trigger works without importing a file.
 * Notes are [frequency, offset seconds, duration seconds, oscillator type].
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
    id: 'builtin:calm', label: 'Calm loop', kind: 'music', loop: 6,
    notes: [[261.63, 0, 1.4, 'sine'], [329.63, 0.9, 1.4, 'sine'], [392, 1.8, 1.6, 'sine'], [329.63, 3, 1.4, 'sine'], [293.66, 3.9, 2, 'sine']],
  },
  {
    id: 'builtin:drive', label: 'Drive loop', kind: 'music', loop: 2.4,
    notes: [[110, 0, 0.32, 'square'], [220, 0.3, 0.18, 'square'], [146.83, 0.6, 0.32, 'square'], [220, 0.9, 0.18, 'square'], [110, 1.2, 0.32, 'square'], [246.94, 1.5, 0.18, 'square'], [164.81, 1.8, 0.32, 'square'], [220, 2.1, 0.18, 'square']],
  },
];

export function soundLabel(id) {
  return BUILTIN_SOUNDS.find((sound) => sound.id === id)?.label ?? 'No sound';
}

/* -------------------------------------------------------------------------- */
/* Config                                                                      */
/* -------------------------------------------------------------------------- */

export function createTriggerConfig() {
  return {
    mode: 'sound',
    once: false,
    sound: { action: 'play', clip: 'builtin:chime', name: 'Chime', volume: 0.8, pitch: 1 },
    value: { stat: 'moveSpeed', operation: 'set', amount: 8, revertOnExit: false },
    object: { targetId: null, operation: 'toggle', restoreOnExit: false },
    teleport: { entryId: null },
    scene: { preset: 'Sunset', custom: null },
  };
}

/** Accepts old or partial data and always returns a complete, valid config. */
export function normalizeTrigger(raw) {
  const base = createTriggerConfig();
  if (!raw || typeof raw !== 'object') return base;
  const trigger = {
    ...base,
    mode: TRIGGER_MODES.some((mode) => mode.id === raw.mode) ? raw.mode : base.mode,
    once: Boolean(raw.once),
    sound: { ...base.sound, ...(raw.sound ?? {}) },
    value: { ...base.value, ...(raw.value ?? {}) },
    object: { ...base.object, ...(raw.object ?? {}) },
    teleport: { ...base.teleport, ...(raw.teleport ?? {}) },
    scene: { ...base.scene, ...(raw.scene ?? {}) },
  };
  // The destination is the id of a separate entry-point placement.
  if (typeof trigger.teleport.entryId !== 'string') trigger.teleport.entryId = null;
  if (trigger.sound.clip?.startsWith('builtin:') && !raw.sound?.name) {
    trigger.sound.name = soundLabel(trigger.sound.clip);
  }
  if (typeof trigger.value.amount !== 'number' || !Number.isFinite(trigger.value.amount)) {
    trigger.value.amount = base.value.amount;
  }
  // Older maps may reference stats that no longer exist (e.g. jump power).
  if (!PLAYER_STATS.some((entry) => entry.id === trigger.value.stat)) {
    trigger.value.stat = base.value.stat;
  }
  trigger.sound.volume = THREE.MathUtils.clamp(Number(trigger.sound.volume) || 0, 0, 1);
  trigger.sound.pitch = THREE.MathUtils.clamp(Number(trigger.sound.pitch) || 1, 0.5, 2);
  trigger.value.revertOnExit = Boolean(trigger.value.revertOnExit);
  trigger.object.restoreOnExit = Boolean(trigger.object.restoreOnExit);
  if (!LIGHTING_PRESETS[trigger.scene.preset]) trigger.scene.preset = base.scene.preset;
  trigger.scene.custom = normalizeLightingCustom(raw.scene?.custom);
  return trigger;
}

/** Keeps only known, valid Lighting overrides so a preset can be customised. */
export function normalizeLightingCustom(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const custom = {};
  for (const field of LIGHTING_CUSTOM_FIELDS) {
    const value = raw[field.key];
    if (field.type === 'color') {
      if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) custom[field.key] = value;
    } else if (Number.isFinite(Number(value))) {
      custom[field.key] = THREE.MathUtils.clamp(Number(value), field.min, field.max);
    }
  }
  return Object.keys(custom).length ? custom : null;
}

export function describeTrigger(raw, placements = []) {
  const trigger = normalizeTrigger(raw);
  if (trigger.mode === 'sound') {
    const name = trigger.sound.name || soundLabel(trigger.sound.clip);
    if (trigger.sound.action === 'stop') return 'Stop music';
    if (trigger.sound.action === 'music') return `Music · ${name}`;
    return `Play sound · ${name}`;
  }
  if (trigger.mode === 'value') {
    const stat = PLAYER_STATS.find((entry) => entry.id === trigger.value.stat) ?? PLAYER_STATS[0];
    const prefix = trigger.value.operation === 'add' ? '+' : '= ';
    return `${stat.label} ${prefix}${trigger.value.amount}${stat.unit === '°' ? '°' : ''}`;
  }
  if (trigger.mode === 'object') {
    const target = placements.find((item) => item.id === trigger.object.targetId);
    const name = target?.name || 'no target';
    const verb = trigger.object.operation === 'show' ? 'Show' : trigger.object.operation === 'hide' ? 'Hide' : 'Toggle';
    return `${verb} · ${name}`;
  }
  if (trigger.mode === 'teleport') {
    const entry = placements.find((item) => item.isEntryPoint && item.id === trigger.teleport.entryId);
    return `Teleport · ${entry?.name || 'no entry point'}`;
  }
  return trigger.scene.custom
    ? `Lighting · ${trigger.scene.preset} (custom)`
    : `Lighting · ${trigger.scene.preset}`;
}

/* -------------------------------------------------------------------------- */
/* Volume object                                                               */
/* -------------------------------------------------------------------------- */

/**
 * A unit cube the placement scales into the trigger area. It is drawn as a soft
 * translucent block with bright edges in edit mode and hidden during play.
 */
export function createTriggerObject(mode = 'sound') {
  const root = new THREE.Group();
  root.name = 'Trigger';
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const volume = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  volume.userData.triggerVolume = true;
  volume.userData.editorMaterial = volume.material;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
  );
  edges.userData.triggerVolume = true;
  root.add(volume, edges);
  applyTriggerAppearance(root, mode);
  return root;
}

/**
 * The teleport destination: a small red wireframe box placed in the world like a
 * part. The player's body is moved to its centre, so it can be dragged with the
 * usual tools. It exists in edit mode only and is hidden while playing.
 */
export function createEntryPointObject() {
  const root = new THREE.Group();
  root.name = 'Entry Point';
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const fill = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: ENTRY_POINT_COLOR.fill,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  fill.userData.entryPoint = true;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: ENTRY_POINT_COLOR.edge, transparent: true, opacity: 1 }),
  );
  edges.userData.entryPoint = true;
  root.add(fill, edges);
  return root;
}

/** Recolours an existing volume to match the function it performs. */
export function applyTriggerAppearance(root, mode = 'sound') {
  if (!root) return;
  const palette = TRIGGER_COLORS[mode] ?? TRIGGER_COLORS.sound;
  root.traverse((child) => {
    if (!child.userData?.triggerVolume) return;
    const color = child.isLineSegments ? palette.edge : palette.fill;
    child.material?.color?.setHex(color);
  });
}

const BOX_MIN = new THREE.Vector3(-0.5, -0.5, -0.5);
const BOX_MAX = new THREE.Vector3(0.5, 0.5, 0.5);

/* -------------------------------------------------------------------------- */
/* Audio                                                                       */
/* -------------------------------------------------------------------------- */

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
    console.warn('[Trigger] Could not read imported sounds.', error);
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

function playNotes(context, notes, volume, pitch = 1) {
  const start = context.currentTime + 0.01;
  for (const [frequency, offset, duration, type = 'triangle'] of notes) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency * pitch, start + offset);
    const peak = Math.max(0.0002, volume * 0.2);
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(peak, start + offset + Math.min(0.03, duration * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start + offset);
    oscillator.stop(start + offset + duration + 0.03);
  }
}

class AudioEngine {
  constructor() {
    this.context = null;
    this.musicElement = null;
    this.musicTimer = null;
    this.urlCache = new Map();
  }

  contextOrCreate() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
      return this.context;
    }
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctor) return null;
    this.context = new Ctor();
    return this.context;
  }

  async clipUrl(id) {
    if (this.urlCache.has(id)) return this.urlCache.get(id);
    const record = await getAudioClip(id);
    if (!record?.blob) return null;
    const url = URL.createObjectURL(record.blob);
    this.urlCache.set(id, url);
    return url;
  }

  async playSound(id, volume = 0.8, pitch = 1) {
    if (!id) return;
    const preset = BUILTIN_SOUNDS.find((sound) => sound.id === id);
    if (preset) {
      const context = this.contextOrCreate();
      if (context) playNotes(context, preset.notes, volume, pitch);
      return;
    }
    const url = await this.clipUrl(id);
    if (!url) return;
    const element = new Audio(url);
    element.volume = volume;
    element.playbackRate = pitch;
    element.play().catch(() => {});
  }

  stopMusic() {
    if (this.musicTimer) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.musicElement) {
      this.musicElement.pause();
      this.musicElement = null;
    }
  }

  async playMusic(id, volume = 0.8, pitch = 1) {
    this.stopMusic();
    if (!id) return;
    const preset = BUILTIN_SOUNDS.find((sound) => sound.id === id);
    if (preset) {
      const context = this.contextOrCreate();
      if (!context) return;
      const loop = Math.max(1, preset.loop ?? 4);
      const play = () => playNotes(context, preset.notes, volume * 0.8, pitch);
      play();
      this.musicTimer = window.setInterval(play, loop * 1000);
      return;
    }
    const url = await this.clipUrl(id);
    if (!url) return;
    const element = new Audio(url);
    element.loop = true;
    element.volume = volume;
    element.playbackRate = pitch;
    this.musicElement = element;
    element.play().catch(() => {});
  }

  stopAll() {
    this.stopMusic();
    if (this.context?.state === 'running') this.context.suspend().catch(() => {});
  }
}

/* -------------------------------------------------------------------------- */
/* Runtime                                                                     */
/* -------------------------------------------------------------------------- */

function lerpHex(from, to, t) {
  if (typeof from !== 'string' || typeof to !== 'string') return to;
  if (!/^#[0-9a-f]{6}$/i.test(from) || !/^#[0-9a-f]{6}$/i.test(to)) return to;
  return `#${new THREE.Color(from).lerp(new THREE.Color(to), t).getHexString()}`;
}

/** Blends every numeric or colour key between two lighting settings. */
function blendLighting(from, to, t) {
  const result = { ...to };
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const a = from[key];
    const b = to[key];
    if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
      result[key] = a + (b - a) * t;
    } else if (typeof a === 'string' && typeof b === 'string') {
      result[key] = lerpHex(a, b, t);
    } else if (b === undefined) {
      result[key] = a;
    }
  }
  return result;
}

export class TriggerSystem {
  constructor({ placements, player, camera, scene, renderer, sun, hemisphere, editor }) {
    this.placements = placements;
    this.player = player;
    this.camera = camera;
    this.scene = scene;
    this.renderer = renderer;
    this.sun = sun;
    this.hemisphere = hemisphere;
    this.editor = editor ?? null;
    this.audio = new AudioEngine();
    this.inside = new Set();
    this.firedOnce = new Set();
    this.originalVisibility = new Map();
    this.previousStats = new Map();
    this.currentLighting = null;
    this.sceneTween = null;
    this.box = new THREE.Box3();
    this.point = new THREE.Vector3();
    this.teleportPoint = new THREE.Vector3();
  }

  triggers() {
    return this.placements.filter((item) => item.isTrigger && item.root);
  }

  /** Clears per-run state and puts the world back the way the level author saved it. */
  reset() {
    this.inside.clear();
    this.firedOnce.clear();
    for (const [root, visible] of this.originalVisibility) root.visible = visible;
    this.originalVisibility.clear();
    this.previousStats.clear();
    this.sceneTween = null;
    this.currentLighting = null;
    this.audio.stopAll();
    this.player?.resetStats?.();
    if (this.editor) {
      this.editor.applyWorkspaceSettings(this.editor.serviceSettings.workspace);
      this.editor.applyLightingSettings(this.editor.serviceSettings.lighting);
    }
  }

  update(delta = 1 / 60) {
    this.advanceSceneTween(delta);
    if (!this.player?.enabled || !this.player.body) return;
    const position = this.player.body.translation();
    this.point.set(position.x, position.y, position.z);
    for (const placement of this.triggers()) {
      // The volume box is hidden during play, but the root stays visible so the
      // area still exists for trigger checks.
      placement.root.updateWorldMatrix(true, false);
      this.box.set(BOX_MIN, BOX_MAX).applyMatrix4(placement.root.matrixWorld);
      const isInside = this.box.containsPoint(this.point);
      if (!isInside) {
        if (this.inside.delete(placement)) this.leave(placement, normalizeTrigger(placement.trigger));
        continue;
      }
      if (this.inside.has(placement)) continue;
      this.inside.add(placement);
      const trigger = normalizeTrigger(placement.trigger);
      if (trigger.once && this.firedOnce.has(placement)) continue;
      this.firedOnce.add(placement);
      this.fire(placement, trigger);
    }
  }

  fire(placement, trigger = normalizeTrigger(placement.trigger)) {
    if (trigger.mode === 'sound') {
      const { action, clip, volume, pitch } = trigger.sound;
      if (action === 'stop') this.audio.stopMusic();
      else if (action === 'music') this.audio.playMusic(clip, volume, pitch);
      else this.audio.playSound(clip, volume, pitch);
      return;
    }
    if (trigger.mode === 'value') {
      const stat = PLAYER_STATS.find((entry) => entry.id === trigger.value.stat) ?? PLAYER_STATS[0];
      const amount = Number(trigger.value.amount) || 0;
      if (trigger.value.revertOnExit) {
        this.previousStats.set(placement, { statId: stat.id, value: this.currentStat(stat.id) });
      }
      const next = trigger.value.operation === 'add' ? this.currentStat(stat.id) + amount : amount;
      this.applyStat(stat, next);
      return;
    }
    if (trigger.mode === 'object') {
      const target = this.placements.find((item) => item.id === trigger.object.targetId);
      if (!target?.root || target === placement) return;
      if (!this.originalVisibility.has(target.root)) {
        this.originalVisibility.set(target.root, target.root.visible);
      }
      const operation = trigger.object.operation;
      target.root.visible = operation === 'show' ? true : operation === 'hide' ? false : !target.root.visible;
      return;
    }
    if (trigger.mode === 'teleport') {
      const entry = this.placements.find((item) => item.isEntryPoint && item.id === trigger.teleport?.entryId);
      if (!entry?.root) return;
      entry.root.updateWorldMatrix(true, false);
      entry.root.getWorldPosition(this.teleportPoint);
      this.player?.teleportTo?.(this.teleportPoint);
      return;
    }
    if (trigger.mode === 'scene') {
      const preset = LIGHTING_PRESETS[trigger.scene.preset] ?? LIGHTING_PRESETS.Day;
      // Runtime only: the saved Lighting service is restored by reset() so the
      // level keeps its authored lighting between play sessions.
      const lighting = {
        ...(this.editor?.serviceSettings?.lighting ?? {}),
        ...preset,
        ...(trigger.scene.custom ?? {}),
      };
      this.transitionLighting(lighting);
    }
  }

  /** Fades the current lighting into the target instead of snapping. */
  transitionLighting(target, duration = SCENE_TRANSITION_SECONDS) {
    if (!this.editor) return;
    if (!duration) {
      this.currentLighting = { ...target };
      this.sceneTween = null;
      this.editor.applyLightingSettings(this.currentLighting);
      return;
    }
    const from = { ...(this.currentLighting ?? this.editor.serviceSettings?.lighting ?? {}) };
    this.sceneTween = { from, to: { ...target }, elapsed: 0, duration };
  }

  advanceSceneTween(delta) {
    if (!this.sceneTween || !this.editor) return;
    const tween = this.sceneTween;
    tween.elapsed += Math.max(0, delta);
    const t = Math.min(1, tween.elapsed / tween.duration);
    const eased = t * t * (3 - 2 * t);
    this.currentLighting = blendLighting(tween.from, tween.to, eased);
    this.editor.applyLightingSettings(this.currentLighting);
    if (t >= 1) this.sceneTween = null;
  }

  /** Runs once when the player leaves a volume, for custom exit behaviour. */
  leave(placement, trigger) {
    if (trigger.mode === 'value' && trigger.value.revertOnExit) {
      const previous = this.previousStats.get(placement);
      if (previous) {
        const stat = PLAYER_STATS.find((entry) => entry.id === previous.statId);
        if (stat) this.applyStat(stat, previous.value);
      }
      this.previousStats.delete(placement);
    }
    if (trigger.mode === 'object' && trigger.object.restoreOnExit) {
      const target = this.placements.find((item) => item.id === trigger.object.targetId);
      if (target?.root && this.originalVisibility.has(target.root)) {
        target.root.visible = this.originalVisibility.get(target.root);
      }
    }
  }

  currentStat(statId) {
    if (statId === 'moveSpeed') return this.player?.moveSpeed ?? 5.5;
    if (statId === 'fieldOfView') return this.camera?.fov ?? 70;
    if (statId === 'fogDistance') return this.scene?.fog?.far ?? 90;
    return 0;
  }

  applyStat(stat, value) {
    const next = THREE.MathUtils.clamp(Number(value) || 0, stat.min, stat.max);
    if (stat.id === 'moveSpeed') this.player?.setMoveSpeed?.(next);
    else if (stat.id === 'fieldOfView' && this.camera) {
      this.camera.fov = next;
      this.camera.updateProjectionMatrix();
    } else if (stat.id === 'fogDistance' && this.scene?.fog) {
      this.scene.fog.far = Math.max(this.scene.fog.near + 1, next);
    }
  }
}
