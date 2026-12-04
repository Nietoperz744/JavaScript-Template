import * as THREE from 'three';
import { INTERACT_EVENT } from '../player/InteractionSystem.js';

/**
 * CARRYABLE PROPS
 *
 * A placement marked `carryable` can be picked up in play mode: look at it and
 * press E. From then on it is held rigidly in front of the camera like a weapon
 * — no dragging, no smoothing — so it moves and turns exactly with the view.
 *
 * The prop is carried as authored: its own rotation is kept, so a light nested
 * inside it (a projector's spotlight) stays mounted, keeps shining and points
 * wherever the prop points. Nothing about the nested contents is changed while
 * it is in your hands, and there is no way to put it down again: leaving play
 * mode returns the prop to the pose the map author gave it.
 */

/** Held low and to the right of the view, like a rifle held at the ready. */
const HOLD_OFFSET = new THREE.Vector3(0.28, -0.22, -0.7);

export class CarrySystem {
  constructor({ camera, scene, collisions, placements, isPlaying = () => true }) {
    this.camera = camera;
    this.scene = scene;
    this.collisions = collisions;
    this.placements = placements;
    this.isPlaying = isPlaying;

    this.carried = null;
    /** Authored parent/transform of the prop picked up this run. */
    this.home = null;
    this.homePlacement = null;
    /** Rotation of the prop relative to the view when it was picked up. */
    this.holdRotation = new THREE.Quaternion();
    this.running = false;

    this.position = new THREE.Vector3();
    this.orientation = new THREE.Quaternion();

    // The interaction system dispatches a CustomEvent; the payload is in detail.
    this.onInteract = (event) => {
      const placement = event?.detail?.placement;
      if (!placement || !this.isPlaying()) return;
      // Hands full: no second prop, and nothing is ever put back down.
      if (this.carried) return;
      if (this.canCarry(placement)) this.pickUp(placement);
    };
    window.addEventListener(INTERACT_EVENT, this.onInteract);
  }

  canCarry(placement) {
    return Boolean(placement?.carryable && placement.root && placement !== this.carried);
  }

  pickUp(placement) {
    const root = placement.root;
    if (!root || this.carried || !this.canCarry(placement)) return false;

    this.home = {
      parent: placement.parent ?? null,
      position: [...placement.position],
      rotation: [...placement.rotation],
      scale: [...placement.scale],
    };
    this.homePlacement = placement;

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
    this.holdRotation.copy(this.orientation).invert().multiply(root.quaternion);

    this.carried = placement;
    this.holdInHands();
    return true;
  }

  update() {
    const playing = Boolean(this.isPlaying());
    if (playing !== this.running) {
      this.running = playing;
      if (playing) this.beginPlay();
      else this.endPlay();
    }
    if (this.carried) this.holdInHands();
  }

  beginPlay() {
    this.carried = null;
    this.home = null;
    this.homePlacement = null;
  }

  /** Leaving play puts the prop back exactly where the map author placed it. */
  endPlay() {
    const held = this.carried;
    this.carried = null;
    if (held) held.beingCarried = false;

    const target = this.homePlacement;
    if (target?.root && this.home) {
      target.root.position.fromArray(this.home.position);
      target.root.rotation.fromArray(this.home.rotation);
      target.root.scale.fromArray(this.home.scale);
      this.restoreParent(target);
      this.syncPlacement(target);
      this.collisions?.register(target);
      this.collisions?.flush();
    }
    this.home = null;
    this.homePlacement = null;
  }

  /** Rigid weapon-style hold: fixed offset in view space, no lag. */
  holdInHands() {
    const root = this.carried?.root;
    if (!root) return;
    this.camera.getWorldPosition(this.position);
    this.camera.getWorldQuaternion(this.orientation);
    root.position.copy(HOLD_OFFSET).applyQuaternion(this.orientation).add(this.position);
    root.quaternion.copy(this.orientation).multiply(this.holdRotation);
  }

  restoreParent(placement) {
    const parent = this.home?.parent ?? null;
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
    this.carried = null;
    this.home = null;
    this.homePlacement = null;
  }
}
