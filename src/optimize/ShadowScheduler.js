import * as THREE from 'three';

/**
 * SHADOW SCHEDULER
 *
 * Every shadow-casting light renders the whole scene again each frame: a point
 * light is six extra passes, so this map's six shadow lights cost sixteen
 * scene renders per frame on top of the visible one (about 90% of all draw
 * calls and triangles at the spawn). Almost all of that work is wasted, because
 * the lights themselves do not move.
 *
 * The scheduler takes over the per-light `shadow.autoUpdate` flag (the renderer
 * itself stays on `autoUpdate = true`) and refreshes each light's shadow map
 * only when it can matter:
 *
 *  - a light that moved or turned since the last frame (the player's flashlight)
 *    refreshes every frame;
 *  - the editor refreshes every frame, so dragging parts still casts live shadows;
 *  - a light the camera is far outside of (beyond its range) is frozen;
 *  - every other light refreshes every few frames, staggered so the passes are
 *    spread across frames instead of landing together. Casters that move
 *    (monsters, doors, carried props) therefore keep a live shadow, at a
 *    slightly lower refresh rate for far lights.
 *
 * Lights are discovered by scanning the scene, so lights added or removed later
 * (editor, triggers) are picked up without any registration.
 */

const RESCAN_FRAMES = 30;
/** Camera distance (m) -> refresh every N frames. */
const NEAR_DISTANCE = 18;
const MID_DISTANCE = 45;
const NEAR_INTERVAL = 2;
const MID_INTERVAL = 4;
const FAR_INTERVAL = 8;
/** A ranged light stays frozen while the camera is this far past its range. */
const RANGE_MARGIN = 12;
const MOVE_EPSILON = 1e-3;

const _position = new THREE.Vector3();
const _target = new THREE.Vector3();
const _cameraPosition = new THREE.Vector3();

export class ShadowScheduler {
  /**
   * @param {object} options
   * @param {THREE.Scene} options.scene scene scanned for shadow-casting lights
   * @param {THREE.Camera} options.camera viewpoint used for distance rules
   * @param {() => boolean} [options.isEditing] true while shadows must stay live
   */
  constructor({ scene, camera, isEditing = () => false }) {
    this.scene = scene;
    this.camera = camera;
    this.isEditing = isEditing;
    /** light -> { signature (position + aim), dirty (needs a refresh) } */
    this.states = new Map();
    this.frame = 0;
    this.stats = { lights: 0, updated: 0 };
  }

  /** Re-renders every shadow map on the next frame (call after bulk scene edits). */
  refresh() {
    for (const state of this.states.values()) state.dirty = true;
  }

  /** Call once per frame, after lights and objects moved and before rendering. */
  update() {
    this.frame += 1;
    if (this.frame % RESCAN_FRAMES === 1) this.scan();
    this.camera.getWorldPosition(_cameraPosition);
    const editing = this.isEditing();
    let updated = 0;
    let index = 0;
    for (const [light, state] of this.states) {
      if (this.step(light, state, index, editing)) updated += 1;
      index += 1;
    }
    this.stats.lights = this.states.size;
    this.stats.updated = updated;
  }

  /** Picks up new shadow lights and forgets removed ones. */
  scan() {
    const alive = new Set();
    this.scene.traverse((object) => {
      if (!object.isLight || !object.shadow) return;
      alive.add(object);
      if (this.states.has(object)) return;
      object.shadow.autoUpdate = false;
      this.states.set(object, { signature: new Float32Array(6), dirty: true });
    });
    for (const [light] of this.states) {
      if (alive.has(light)) continue;
      light.shadow.autoUpdate = true;
      this.states.delete(light);
    }
  }

  /** Decides one light's refresh for this frame; true when it was scheduled. */
  step(light, state, index, editing) {
    if (!light.castShadow || !light.visible) return false;
    light.updateWorldMatrix(true, false);
    light.getWorldPosition(_position);
    const target = light.target ? light.target.getWorldPosition(_target) : _target.set(0, 0, 0);
    const moved = this.hasMoved(state.signature, _position, target);

    const distance = _position.distanceTo(_cameraPosition);
    const range = light.distance > 0 ? light.distance : Infinity;
    const frozen = !moved && !editing && distance > range + RANGE_MARGIN;
    if (frozen) {
      state.dirty = true; // refresh as soon as the camera comes back
      return false;
    }

    let interval = FAR_INTERVAL;
    if (distance < NEAR_DISTANCE || light.isDirectionalLight) interval = NEAR_INTERVAL;
    else if (distance < MID_DISTANCE) interval = MID_INTERVAL;

    const due = state.dirty || moved || editing || (this.frame + index) % interval === 0;
    if (!due) return false;
    light.shadow.needsUpdate = true;
    state.dirty = false;
    return true;
  }

  /** Compares (and stores) the light's position and aim; true when either changed. */
  hasMoved(signature, position, target) {
    let moved = false;
    const store = (offset, vector) => {
      if (Math.abs(signature[offset] - vector.x) > MOVE_EPSILON
        || Math.abs(signature[offset + 1] - vector.y) > MOVE_EPSILON
        || Math.abs(signature[offset + 2] - vector.z) > MOVE_EPSILON) moved = true;
      signature[offset] = vector.x;
      signature[offset + 1] = vector.y;
      signature[offset + 2] = vector.z;
    };
    store(0, position);
    store(3, target);
    return moved;
  }

  /** Hands every light back to the renderer's own per-frame shadow update. */
  dispose() {
    for (const [light] of this.states) light.shadow.autoUpdate = true;
    this.states.clear();
  }
}
