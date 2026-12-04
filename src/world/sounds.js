import * as THREE from 'three';
import { soundLabel } from '../audio/clips.js';

/**
 * SOUND EMITTERS
 *
 * A sound emitter is an authored point in the world that owns an audio clip and
 * plays it during play (or as a preview in the editor). Unlike a trigger it is a
 * persistent source: looping ambience, machinery, music coming out of a radio.
 */

export const SOUND_COLOR = { fill: 0x3a9bff, edge: 0x9ed4ff };

export function createSoundEmitterConfig() {
  return {
    clip: 'builtin:chime',
    name: soundLabel('builtin:chime'),
    volume: 0.8,
    pitch: 1,
    range: 30,
    loop: true,
    autoplay: false,
    occlude: true,
  };
}

export function normalizeSoundEmitter(raw) {
  const base = createSoundEmitterConfig();
  if (!raw || typeof raw !== 'object') return base;
  const config = { ...base, ...raw };
  config.clip = typeof config.clip === 'string' && config.clip ? config.clip : base.clip;
  if (!config.name) config.name = soundLabel(config.clip);
  config.volume = THREE.MathUtils.clamp(Number(config.volume) || 0, 0, 1);
  config.pitch = THREE.MathUtils.clamp(Number(config.pitch) || 1, 0.5, 2);
  config.range = THREE.MathUtils.clamp(Number(config.range) || 30, 1, 200);
  config.loop = config.loop !== false;
  config.autoplay = Boolean(config.autoplay);
  config.occlude = config.occlude !== false;
  return config;
}

export function describeSoundEmitter(raw) {
  const config = normalizeSoundEmitter(raw);
  return `${config.loop ? 'Loop' : 'Once'} · ${config.name || soundLabel(config.clip)}`;
}

/** Editor-only marker: a blue wireframe sphere with a soft core. */
export function createSoundEmitterObject() {
  const root = new THREE.Group();
  root.name = 'Sound';
  const geometry = new THREE.SphereGeometry(0.5, 20, 14);
  const shell = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: SOUND_COLOR.fill,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  shell.userData.soundEmitter = true;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.SphereGeometry(0.5, 12, 8)),
    new THREE.LineBasicMaterial({ color: SOUND_COLOR.edge, transparent: true, opacity: 0.9 }),
  );
  edges.userData.soundEmitter = true;
  // A couple of arcs read as "sound waves" at a glance in the viewport.
  const ringGeometry = new THREE.TorusGeometry(0.72, 0.012, 6, 40, Math.PI * 1.15);
  for (const rotation of [0, Math.PI / 2]) {
    const ring = new THREE.Mesh(
      ringGeometry,
      new THREE.MeshBasicMaterial({ color: SOUND_COLOR.edge, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    ring.rotation.set(0, rotation, -0.35);
    ring.userData.soundEmitter = true;
    root.add(ring);
  }
  root.add(shell, edges);
  return root;
}

/**
 * Drives the authored emitters during play. The engine owns the audio graph;
 * this system owns which placement is currently sounding.
 */
export class SoundSystem {
  constructor({ placements, engine, camera }) {
    this.placements = placements;
    this.engine = engine;
    this.camera = camera;
    this.handles = new Map();
    this.point = new THREE.Vector3();
  }

  emitters() {
    return this.placements.filter((item) => item.isSoundEmitter && item.root);
  }

  /** Plays an emitter from its world position; returns its play handle. */
  playEmitter(placement) {
    const config = normalizeSoundEmitter(placement?.sound);
    if (!placement?.root) return null;
    this.stopEmitter(placement);
    placement.root.updateWorldMatrix(true, false);
    placement.root.getWorldPosition(this.point);
    const handle = this.engine.play({
      clipId: config.clip,
      position: this.point.clone(),
      volume: config.volume,
      pitch: config.pitch,
      loop: config.loop,
      maxDistance: config.range,
      refDistance: 3,
      occlude: config.occlude,
    });
    this.handles.set(placement, handle);
    return handle;
  }

  stopEmitter(placement) {
    const handle = this.handles.get(placement);
    if (!handle) return;
    handle.stop(0.15);
    this.handles.delete(placement);
  }

  isPlaying(placement) {
    return this.handles.has(placement);
  }

  /** Starts every autoplay emitter, called when play mode begins. */
  start() {
    for (const placement of this.emitters()) {
      if (normalizeSoundEmitter(placement.sound).autoplay) this.playEmitter(placement);
    }
  }

  update() {
    this.engine?.updateListener(this.camera);
  }

  reset() {
    for (const handle of this.handles.values()) handle.stop(0.1);
    this.handles.clear();
  }

  dispose() {
    this.reset();
    this.placements = [];
  }
}
