import * as THREE from 'three';
import { INTERACT_EVENT } from '../player/InteractionSystem.js';

/**
 * CARRYABLE PROPS
 *
 * A placement marked `carryable` can be picked up in play mode: look at it and
 * press E. From then on it is held rigidly in front of the camera like a weapon
 * — no dragging, no smoothing — so it moves and turns exactly with the view.
 *
 * Several props can be held at once (a key in one hand, a camera in the other):
 * each pickup takes the next free hold slot, low and towards the bottom-right
 * of the view, so they sit side by side instead of stacking in one spot.
 *
 * `carryTurn` (degrees, authored in the Properties panel) turns the held prop
 * about the view's vertical axis, so a model that was authored facing the wrong
 * way can be pointed at the player without touching its map transform.
 *
 * A prop recognised as a camera (its name, asset or id mentions "camera") is
 * held 1.3 units lower than the normal slot, so it does not block the view.
 *
 * The prop is carried as authored apart from that turn: its own rotation is
 * kept, so a light nested inside it (a projector's spotlight) stays mounted,
 * keeps shining and points wherever the prop points. There is no way to put a
 * prop down: leaving play mode returns every prop to the pose the map author
 * gave it.
 */

/** Held low and to the right of the view, like a rifle held at the ready. */
const HOLD_SLOTS = [
  new THREE.Vector3(0.32, -0.3, -0.66),
  new THREE.Vector3(-0.26, -0.32, -0.6),
  new THREE.Vector3(0.24, -0.46, -0.58),
  new THREE.Vector3(-0.22, -0.48, -0.54),
];

/** A held camera prop sits this much lower than the normal hold slot. */
const CAMERA_HOLD_DROP = 1.3;

/** True for the imported camera prop, matched by its authored name or asset. */
function isCameraProp(placement) {
  const text = [placement?.name, placement?.assetId, placement?.id]
    .filter(Boolean).join(' ').toLowerCase();
  return /camera/.test(text);
}

/** Authored hold turn, clamped to a half circle so it stays predictable. */
export function normalizeCarryTurn(value) {
  const turn = Number(value);
  if (!Number.isFinite(turn)) return 0;
  return Math.max(-180, Math.min(180, turn));
}

export class CarrySystem {
  constructor({ camera, scene, collisions, placements, isPlaying = () => true }) {
    this.camera = camera;
    this.scene = scene;
    this.collisions = collisions;
    this.placements = placements;
    this.isPlaying = isPlaying;

    /** placement -> { home, holdRotation, slot }, in pickup order. */
    this.held = new Map();
    this.running = false;

    this.position = new THREE.Vector3();
    this.orientation = new THREE.Quaternion();

    // The interaction system dispatches a CustomEvent; the payload is in detail.
    this.onInteract = (event) => {
      const placement = event?.detail?.placement;
      if (!placement || !this.isPlaying()) return;
      if (this.canCarry(placement)) this.pickUp(placement);
    };
    window.addEventListener(INTERACT_EVENT, this.onInteract);
  }

  /**
   * Keys are never carried: taking one puts it in the inventory list in the
   * bottom-left of the HUD (see KeysAndDoors).
   */
  canCarry(placement) {
    if (placement?.keyId && String(placement.keyId).trim()) return false;
    return Boolean(placement?.carryable && placement.root && !this.held.has(placement));
  }

  isHeld(placement) {
    return this.held.has(placement);
  }

  pickUp(placement) {
    const root = placement.root;
    if (!root || !this.canCarry(placement)) return false;

    const home = {
      parent: placement.parent ?? null,
      position: [...placement.position],
      rotation: [...placement.rotation],
      scale: [...placement.scale],
    };

    const parent = placement.parent ?? null;
    if (parent) {
      const index = parent.children.indexOf(placement);
      if (index >= 0) parent.children.splice(index, 1);
    }

    this.collisions?.unregister(placement);
    this.scene.attach(root);
    placement.parent = null;
    placement.parentId = null;
    placement.beingCarried = true;

    // The view's rotation at pick-up time is subtracted out, so the prop keeps
    // exactly the facing and rotation it was authored with, and from then on
    // rides along with the camera instead of snapping to a fixed angle.
    root.updateMatrixWorld(true);
    this.camera.getWorldQuaternion(this.orientation);
    const holdRotation = this.orientation.clone().invert().multiply(root.quaternion);

    this.held.set(placement, { home, holdRotation, slot: this.held.size });
    this.holdOne(placement);
    return true;
  }

  update() {
    const playing = Boolean(this.isPlaying());
    if (playing !== this.running) {
      this.running = playing;
      if (playing) this.beginPlay();
      else this.endPlay();
    }
    for (const placement of this.held.keys()) this.holdOne(placement);
  }

  beginPlay() {
    this.held.clear();
  }

  /** Leaving play puts every prop back exactly where the map author placed it. */
  endPlay() {
    for (const [placement, held] of this.held) {
      placement.beingCarried = false;
      const root = placement.root;
      if (!root) continue;
      root.position.fromArray(held.home.position);
      root.rotation.fromArray(held.home.rotation);
      root.scale.fromArray(held.home.scale);
      this.restoreParent(placement, held.home.parent);
      this.syncPlacement(placement);
      this.collisions?.register(placement);
    }
    if (this.held.size) this.collisions?.flush();
    this.held.clear();
  }

  /** Rigid weapon-style hold: fixed slot in view space, plus the authored turn. */
  holdOne(placement) {
    const held = this.held.get(placement);
    const root = placement.root;
    if (!held || !root) return;
    const slot = HOLD_SLOTS[held.slot] ?? HOLD_SLOTS[HOLD_SLOTS.length - 1];
    this.camera.getWorldPosition(this.position);
    this.camera.getWorldQuaternion(this.orientation);
    // The camera prop rides 1.3 units lower in the view than a normal prop.
    _slot.copy(slot);
    if (isCameraProp(placement)) _slot.y -= CAMERA_HOLD_DROP;
    root.position.copy(_slot).applyQuaternion(this.orientation).add(this.position);
    _turn.setFromAxisAngle(UP, THREE.MathUtils.degToRad(normalizeCarryTurn(placement.carryTurn)));
    root.quaternion.copy(this.orientation).multiply(_turn).multiply(held.holdRotation);
  }

  restoreParent(placement, homeParent) {
    const parent = homeParent ?? null;
    placement.root.removeFromParent();
    if (parent?.root && this.placements.includes(parent)) {
      parent.root.add(placement.root);
      placement.parent = parent;
      placement.parentId = parent.id;
      if (!parent.children.includes(placement)) parent.children.push(placement);
      return;
    }
    this.scene.add(placement.root);
    placement.parent = null;
    placement.parentId = null;
  }

  /** Mirrors the Object3D transform back onto the placement record. */
  syncPlacement(placement) {
    const root = placement.root;
    placement.position = [root.position.x, root.position.y, root.position.z];
    placement.rotation = [root.rotation.x, root.rotation.y, root.rotation.z];
    placement.scale = [root.scale.x, root.scale.y, root.scale.z];
  }

  dispose() {
    window.removeEventListener(INTERACT_EVENT, this.onInteract);
    this.held.clear();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _turn = new THREE.Quaternion();
const _slot = new THREE.Vector3();
