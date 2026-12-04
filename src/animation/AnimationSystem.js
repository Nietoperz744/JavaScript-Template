import * as THREE from 'three';

/**
 * ANIMATION PIPELINE
 *
 * glTF/GLB and FBX files keep their animation clips when imported (see
 * AssetFactory), and every placement that owns clips gets its own mixer here.
 * A model can be started/stopped from the editor preview, from its Autoplay
 * property in play mode, or from an ANIMATION trigger.
 */

export function normalizeAnimationConfig(raw, clips = []) {
  const names = clips.map((clip) => clip.name).filter(Boolean);
  const base = {
    clip: names[0] ?? null,
    autoplay: false,
    loop: true,
    speed: 1,
  };
  if (!raw || typeof raw !== 'object') return base;
  const config = { ...base, ...raw };
  if (typeof config.clip !== 'string' || (names.length && !names.includes(config.clip))) {
    config.clip = names[0] ?? null;
  }
  config.autoplay = Boolean(config.autoplay);
  config.loop = config.loop !== false;
  config.speed = THREE.MathUtils.clamp(Number(config.speed) || 1, 0.1, 4);
  return config;
}

export function describeAnimation(config) {
  if (!config?.clip) return 'No clip';
  return `${config.clip}${config.loop ? ' · loop' : ' · once'}`;
}

export class AnimationSystem {
  constructor({ placements = [] } = {}) {
    this.placements = placements;
    this.mixers = new Map();
    this.playing = false;
  }

  clipsFor(placement) {
    if (!placement) return [];
    if (Array.isArray(placement.animations) && placement.animations.length) return placement.animations;
    if (Array.isArray(placement.root?.animations) && placement.root.animations.length) return placement.root.animations;
    for (const child of placement.children ?? []) {
      const clips = this.clipsFor(child);
      if (clips.length) return clips;
    }
    return [];
  }

  hasClips(placement) {
    return this.clipsFor(placement).length > 0;
  }

  /** The placement that actually owns the skeleton (a Model may just group it). */
  ownerOf(placement) {
    if (!placement) return null;
    if (this.clipsFor(placement).length) {
      if (Array.isArray(placement.animations) && placement.animations.length) return placement;
      if (Array.isArray(placement.root?.animations) && placement.root.animations.length) return placement;
    }
    for (const child of placement.children ?? []) {
      const owner = this.ownerOf(child);
      if (owner) return owner;
    }
    return placement;
  }

  ensureMixer(placement) {
    if (!placement) return null;
    if (this.mixers.has(placement)) return this.mixers.get(placement);
    const clips = this.clipsFor(placement);
    if (!clips.length || !placement.root) return null;
    const mixer = new THREE.AnimationMixer(placement.root);
    const actions = new Map();
    for (const clip of clips) {
      actions.set(clip.name, mixer.clipAction(clip));
    }
    const entry = { mixer, actions, clips };
    this.mixers.set(placement, entry);
    return entry;
  }

  actionFor(placement, clipName = null) {
    const entry = this.ensureMixer(placement);
    if (!entry) return null;
    if (clipName) return entry.actions.get(clipName) ?? null;
    const preferred = placement.animation?.clip;
    if (preferred && entry.actions.has(preferred)) return entry.actions.get(preferred);
    return entry.actions.values().next().value ?? null;
  }

  clampToClip(placement, action) {
    const config = placement.animation ?? {};
    const loop = config.loop !== false;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Number.POSITIVE_INFINITY : 1);
    action.clampWhenFinished = !loop;
    action.timeScale = THREE.MathUtils.clamp(Number(config.speed) || 1, 0.1, 4);
  }

  /** Starts a clip (restart by default so a trigger replays it cleanly). */
  play(placement, clipName = null, { restart = true, fade = 0.15, loop = null } = {}) {
    const owner = this.ownerOf(placement);
    const action = this.actionFor(owner, clipName ?? owner?.animation?.clip ?? null);
    if (!action) return false;
    if (restart) action.reset();
    action.enabled = true;
    action.paused = false;
    if (loop !== null) {
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Number.POSITIVE_INFINITY : 1);
      action.clampWhenFinished = !loop;
      action.timeScale = THREE.MathUtils.clamp(Number(owner.animation?.speed) || 1, 0.1, 4);
    } else {
      this.clampToClip(owner, action);
    }
    action.fadeIn(fade).play();
    if (owner.animation) owner.animation.clip = action.getClip().name;
    return true;
  }

  stop(placement, clipName = null, fade = 0.2) {
    const owner = this.ownerOf(placement);
    if (!owner) return;
    const entry = this.mixers.get(owner);
    if (!entry) return;
    if (clipName && entry.actions.has(clipName)) {
      entry.actions.get(clipName).fadeOut(fade);
      return;
    }
    for (const action of entry.actions.values()) action.fadeOut(fade);
    owner.previewing = false;
  }

  /** Play-mode start: every placement with Autoplay begins its chosen clip. */
  start() {
    this.playing = true;
    for (const placement of this.placements) {
      const clips = this.clipsFor(placement);
      if (!clips.length) continue;
      if (this.ownerOf(placement) !== placement) continue;
      const config = normalizeAnimationConfig(placement.animation, clips);
      placement.animation = config;
      if (config.autoplay) this.play(placement, config.clip, { restart: true, loop: config.loop });
    }
  }

  reset() {
    this.playing = false;
    for (const entry of this.mixers.values()) {
      entry.mixer.stopAllAction();
    }
  }

  update(delta) {
    for (const entry of this.mixers.values()) entry.mixer.update(delta);
  }

  dispose() {
    for (const entry of this.mixers.values()) entry.mixer.stopAllAction();
    this.mixers.clear();
    this.placements = [];
  }
}
