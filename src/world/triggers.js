import * as THREE from 'three';
import { BUILTIN_SOUNDS, soundLabel } from '../audio/clips.js';
import { SoundEngine } from '../audio/SoundEngine.js';
import { INTERACT_EVENT } from '../player/InteractionSystem.js';

export { BUILTIN_SOUNDS, soundLabel };
export { listAudioClips, saveAudioClip, getAudioClip } from '../audio/clips.js';

/**
 * Trigger volumes: invisible areas placed in edit mode that run one action when
 * the player walks inside during play. The action family is the trigger's mode.
 */

export const TRIGGER_MODES = [
  { id: 'sound', label: 'SOUND', hint: 'Play a sound effect, change the background music, or stop it.' },
  { id: 'value', label: 'VALUE', hint: 'Change a player value such as move speed or vision.' },
  { id: 'object', label: 'OBJECT', hint: 'Show, hide or toggle another part or model in the world.' },
  { id: 'animation', label: 'ANIMATION', hint: 'Start or stop an imported GLB/FBX animation on another model.' },
  { id: 'interact', label: 'PICKUP', hint: 'Play a sound when the player interacts with a chosen object. The area itself does nothing here.' },
  { id: 'teleport', label: 'TELEPORT', hint: 'Send the player to an entry point somewhere else in the world.' },
  { id: 'scene', label: 'SCENE', hint: 'Switch the lighting to another time of day or mood, turn a point light off, or make it blink.' },
];

/** Each function gets its own translucent colour so volumes read at a glance. */
export const TRIGGER_COLORS = {
  sound: { fill: 0xff8c1a, edge: 0xffc078 },
  value: { fill: 0x22cc6b, edge: 0x8cf5b3 },
  object: { fill: 0x2f7fff, edge: 0x8cc6ff },
  animation: { fill: 0x9b5cff, edge: 0xd0b3ff },
  interact: { fill: 0xffc93c, edge: 0xffe08a },
  teleport: { fill: 0x22cc6b, edge: 0x7cffae },
  scene: { fill: 0xe63b3b, edge: 0xff9c9c },
};

/** The landing marker for a teleport trigger: always red, in edit mode only. */
export const ENTRY_POINT_COLOR = { fill: 0xff2f3f, edge: 0xff6b74 };

export const SCENE_TRANSITION_SECONDS = 1.4;

/** What a SCENE trigger does to its chosen point light. */
export const SCENE_LIGHT_ACTIONS = [
  { id: 'none', label: 'Keep on' },
  { id: 'off', label: 'Turn off' },
  { id: 'blink', label: 'Blink' },
];

/** Seconds between the on and off half of a blink. */
export const BLINK_HALF_PERIOD = 0.25;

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


/* -------------------------------------------------------------------------- */
/* Config                                                                      */
/* -------------------------------------------------------------------------- */

export function createTriggerConfig() {
  return {
    mode: 'sound',
    once: false,
    /** Seconds to wait after the player enters before the action runs. */
    delay: 0,
    sound: { action: 'play', clip: 'builtin:chime', name: 'Chime', volume: 0.8, pitch: 1, spatial: true },
    value: { stat: 'moveSpeed', operation: 'set', amount: 8, revertOnExit: false },
    object: { targetId: null, operation: 'toggle', restoreOnExit: false },
    animation: { targetId: null, clip: null, action: 'play' },
    interact: { targetId: null, clip: 'builtin:chime', name: 'Chime', volume: 0.8, pitch: 1 },
    teleport: { entryId: null },
    scene: { preset: 'Sunset', custom: null, applyPreset: true, lightId: null, lightAction: 'none', blinkSeconds: 3 },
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
    delay: THREE.MathUtils.clamp(Number(raw.delay) || 0, 0, 300),
    sound: { ...base.sound, ...(raw.sound ?? {}) },
    value: { ...base.value, ...(raw.value ?? {}) },
    object: { ...base.object, ...(raw.object ?? {}) },
    animation: { ...base.animation, ...(raw.animation ?? {}) },
    interact: { ...base.interact, ...(raw.interact ?? {}) },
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
  trigger.sound.spatial = trigger.sound.spatial !== false;
  if (typeof trigger.animation.action !== 'string' || !['play', 'stop'].includes(trigger.animation.action)) {
    trigger.animation.action = base.animation.action;
  }
  if (typeof trigger.animation.targetId !== 'string') trigger.animation.targetId = null;
  if (typeof trigger.animation.clip !== 'string') trigger.animation.clip = null;
  // Pickup sounds: the interacted object plus the effect heard on that press.
  if (typeof trigger.interact.targetId !== 'string') trigger.interact.targetId = null;
  if (typeof trigger.interact.clip !== 'string' || !trigger.interact.clip) {
    trigger.interact.clip = base.interact.clip;
  }
  if (typeof trigger.interact.name !== 'string' || !trigger.interact.name) {
    trigger.interact.name = soundLabel(trigger.interact.clip);
  }
  trigger.interact.volume = THREE.MathUtils.clamp(Number(trigger.interact.volume) || 0, 0, 1);
  trigger.interact.pitch = THREE.MathUtils.clamp(Number(trigger.interact.pitch) || 1, 0.5, 2);
  trigger.value.revertOnExit = Boolean(trigger.value.revertOnExit);
  trigger.object.restoreOnExit = Boolean(trigger.object.restoreOnExit);
  if (!LIGHTING_PRESETS[trigger.scene.preset]) trigger.scene.preset = base.scene.preset;
  trigger.scene.custom = normalizeLightingCustom(raw.scene?.custom);
  trigger.scene.applyPreset = trigger.scene.applyPreset !== false;
  if (typeof trigger.scene.lightId !== 'string') trigger.scene.lightId = null;
  if (!SCENE_LIGHT_ACTIONS.some((action) => action.id === trigger.scene.lightAction)) {
    trigger.scene.lightAction = base.scene.lightAction;
  }
  trigger.scene.blinkSeconds = THREE.MathUtils.clamp(
    Number(trigger.scene.blinkSeconds) || base.scene.blinkSeconds,
    0.5,
    120,
  );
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
  const summary = describeTriggerMode(trigger, placements);
  return trigger.delay > 0 ? `After ${trigger.delay}s · ${summary}` : summary;
}

/** The action summary, without the delay prefix. */
function describeTriggerMode(trigger, placements = []) {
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
  if (trigger.mode === 'animation') {
    const target = placements.find((item) => item.id === trigger.animation.targetId);
    const clip = trigger.animation.clip ? ` · ${trigger.animation.clip}` : '';
    return `${trigger.animation.action === 'stop' ? 'Stop' : 'Play'} animation · ${target?.name || 'no model'}${clip}`;
  }
  if (trigger.mode === 'interact') {
    const target = placements.find((item) => item.id === trigger.interact.targetId);
    const name = trigger.interact.name || soundLabel(trigger.interact.clip);
    return `Pickup sound · ${target?.name || 'no object'} · ${name}`;
  }
  if (trigger.mode === 'teleport') {
    const entry = placements.find((item) => item.isEntryPoint && item.id === trigger.teleport.entryId);
    return `Teleport · ${entry?.name || 'no entry point'}`;
  }
  const scene = trigger.scene;
  const parts = [];
  if (scene.applyPreset !== false) {
    parts.push(scene.custom ? `Lighting · ${scene.preset} (custom)` : `Lighting · ${scene.preset}`);
  }
  if (scene.lightAction !== 'none') {
    const light = placements.find((item) => item.id === scene.lightId);
    const name = light?.name || 'no light';
    if (scene.lightAction === 'off') parts.push(`Turn off light · ${name}`);
    else if (scene.lightAction === 'blink') {
      parts.push(`Blink ${Number(Number(scene.blinkSeconds).toFixed(1))}s · ${name}`);
    }
  }
  return parts.length ? parts.join(' · ') : `Lighting · ${scene.preset}`;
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
  constructor({ placements, player, camera, scene, renderer, sun, hemisphere, editor, audio, animations }) {
    this.placements = placements;
    this.player = player;
    this.camera = camera;
    this.scene = scene;
    this.renderer = renderer;
    this.sun = sun;
    this.hemisphere = hemisphere;
    this.editor = editor ?? null;
    this.audio = audio ?? new SoundEngine({ camera });
    this.animations = animations ?? null;
    this.inside = new Set();
    this.firedOnce = new Set();
    /** Triggers waiting out their authored delay: { placement, trigger, remaining }. */
    this.pending = [];
    this.originalVisibility = new Map();
    this.previousStats = new Map();
    this.currentLighting = null;
    this.sceneTween = null;
    /** Lights a SCENE trigger turned off or blinked, with their saved visibility. */
    this.originalLights = new Map();
    /** Running blinkers: { light, remaining, phase, baseline }. */
    this.blinkers = [];
    this.box = new THREE.Box3();
    this.point = new THREE.Vector3();
    this.teleportPoint = new THREE.Vector3();
    this.soundPoint = new THREE.Vector3();

    // PICKUP triggers are not volume tests: they listen for the player pressing
    // E on the object they were pointed at.
    this.onInteract = (event) => this.handleInteract(event?.detail?.placement);
    window.addEventListener(INTERACT_EVENT, this.onInteract);
  }

  /** Plays the pickup triggers bound to the object the player just used. */
  handleInteract(target) {
    if (!target || !this.player?.enabled) return;
    for (const placement of this.triggers()) {
      const trigger = normalizeTrigger(placement.trigger);
      if (trigger.mode !== 'interact' || trigger.interact.targetId !== target.id) continue;
      if (trigger.once && this.firedOnce.has(placement)) continue;
      this.firedOnce.add(placement);
      this.activate(placement, trigger);
    }
  }

  triggers() {
    return this.placements.filter((item) => item.isTrigger && item.root);
  }

  /** Clears per-run state and puts the world back the way the level author saved it. */
  reset() {
    this.inside.clear();
    this.firedOnce.clear();
    this.pending.length = 0;
    for (const [root, visible] of this.originalVisibility) root.visible = visible;
    this.originalVisibility.clear();
    this.previousStats.clear();
    this.sceneTween = null;
    this.currentLighting = null;
    for (const [, entry] of this.originalLights) entry.light.visible = entry.visible;
    this.originalLights.clear();
    this.blinkers.length = 0;
    this.audio.stopAll();
    this.player?.resetStats?.();
    if (this.editor) {
      this.editor.applyWorkspaceSettings(this.editor.serviceSettings.workspace);
      this.editor.applyLightingSettings(this.editor.serviceSettings.lighting);
    }
  }

  update(delta = 1 / 60) {
    this.advanceSceneTween(delta);
    this.advanceBlinkers(delta);
    this.advancePending(delta);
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
      // A pickup trigger runs from the E press, not from standing in its area.
      if (trigger.mode === 'interact') continue;
      if (trigger.once && this.firedOnce.has(placement)) continue;
      this.firedOnce.add(placement);
      this.activate(placement, trigger);
    }
  }

  /** Runs the action now, or queues it for the trigger's authored delay. */
  activate(placement, trigger) {
    if (trigger.delay > 0) {
      // Re-entering while the wait is running must not queue the same action twice.
      if (!this.pending.some((item) => item.placement === placement)) {
        this.pending.push({ placement, trigger, remaining: trigger.delay });
      }
      return;
    }
    this.fire(placement, trigger);
  }

  /** Counts delayed triggers down; they run even if the player has walked out. */
  advancePending(delta) {
    if (!this.pending.length) return;
    const step = Math.max(0, delta);
    for (let index = this.pending.length - 1; index >= 0; index -= 1) {
      const item = this.pending[index];
      item.remaining -= step;
      if (item.remaining > 0) continue;
      this.pending.splice(index, 1);
      this.fire(item.placement, item.trigger);
    }
  }

  fire(placement, trigger = normalizeTrigger(placement.trigger)) {
    if (trigger.mode === 'sound') {
      const { action, clip, volume, pitch, spatial } = trigger.sound;
      if (action === 'stop') {
        this.audio.stopMusic();
        return;
      }
      let position = null;
      if (spatial !== false && placement.root) {
        placement.root.updateWorldMatrix(true, false);
        placement.root.getWorldPosition(this.soundPoint);
        position = this.soundPoint.clone();
      }
      if (action === 'music') this.audio.playMusic(clip, volume, pitch);
      else this.audio.playSound(clip, volume, pitch, position);
      return;
    }
    if (trigger.mode === 'animation') {
      const target = this.placements.find((item) => item.id === trigger.animation.targetId);
      if (!target) return;
      if (trigger.animation.action === 'stop') {
        this.animations?.stop(target, trigger.animation.clip || null);
        return;
      }
      const clip = trigger.animation.clip || this.animations?.ownerOf?.(target)?.animation?.clip || null;
      this.animations?.play(target, clip, { restart: true });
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
    if (trigger.mode === 'interact') {
      const target = this.placements.find((item) => item.id === trigger.interact.targetId);
      // Heard from the picked-up object itself, so it pans as you move it.
      let position = null;
      const source = target?.root ?? placement.root;
      if (source) {
        source.updateWorldMatrix(true, false);
        position = source.getWorldPosition(new THREE.Vector3());
      }
      this.audio.playSound(
        trigger.interact.clip,
        trigger.interact.volume,
        trigger.interact.pitch,
        position,
      );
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
      if (trigger.scene.applyPreset !== false) {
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
      this.applySceneLight(trigger);
    }
  }

  /** Turns the scene trigger's point light off, or blinks it for its duration. */
  applySceneLight(trigger) {
    const { lightId, lightAction, blinkSeconds } = trigger.scene;
    if (lightAction === 'none' || !lightId) return;
    const target = this.placements.find((item) => item.id === lightId);
    const state = target?.root?.userData?.lightState;
    const light = state?.light;
    if (!light) return;
    if (!this.originalLights.has(target)) {
      this.originalLights.set(target, { light, visible: light.visible });
    }
    const baseline = this.originalLights.get(target).visible;
    if (lightAction === 'off') {
      this.blinkers = this.blinkers.filter((entry) => entry.light !== light);
      light.visible = false;
      return;
    }
    const existing = this.blinkers.find((entry) => entry.light === light);
    if (existing) {
      existing.remaining = blinkSeconds;
      existing.baseline = baseline;
    } else {
      this.blinkers.push({ light, remaining: blinkSeconds, phase: 0, baseline });
    }
    light.visible = true;
  }

  /** Flips blinking lights on and off, then restores them when their time is up. */
  advanceBlinkers(delta) {
    if (!this.blinkers.length) return;
    const step = Math.max(0, delta);
    for (let index = this.blinkers.length - 1; index >= 0; index -= 1) {
      const entry = this.blinkers[index];
      entry.remaining -= step;
      entry.phase += step;
      while (entry.phase >= BLINK_HALF_PERIOD) {
        entry.phase -= BLINK_HALF_PERIOD;
        entry.light.visible = !entry.light.visible;
      }
      if (entry.remaining <= 0) {
        entry.light.visible = entry.baseline;
        this.blinkers.splice(index, 1);
      }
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

  dispose() {
    window.removeEventListener(INTERACT_EVENT, this.onInteract);
    this.pending.length = 0;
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
