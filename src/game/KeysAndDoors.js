import * as THREE from 'three';
import { INTERACT_EVENT } from '../player/InteractionSystem.js';
import { collidableMeshes } from '../physics/CollisionShapeBuilder.js';

/**
 * KEYS AND DOORS
 *
 * Two per-object properties drive this system in play mode:
 *
 *   keyId   the object is a key: looking at it and pressing E takes it, hides
 *           it and lists it in the bottom-left of the HUD by name.
 *   door    the object is a door: pressing E swings it open by 80° around a
 *           hinge on the chosen side, so the author can send the panel into an
 *           empty space instead of through a wall. It stays open once opened.
 *
 * A door's `doorKey` names the key it needs. Without that key in the inventory
 * the prompt says so and E does nothing. The key stays in the inventory, so one
 * key can work several doors.
 *
 * The editor owns the authored layout: leaving play restores every door to its
 * closed pose, brings collected keys back and re-registers their colliders.
 */

const OPEN_ANGLE = THREE.MathUtils.degToRad(80);
const OPEN_TIME = 0.7;
const UP = new THREE.Vector3(0, 1, 0);

const _offset = new THREE.Vector3();
const _rotate = new THREE.Quaternion();
const _position = new THREE.Vector3();
const _matrix = new THREE.Matrix4();
const _box = new THREE.Box3();

export class KeysAndDoors {
  constructor({ collisions, placements, isPlaying = () => true, onKeys = null }) {
    this.collisions = collisions;
    this.placements = placements;
    this.isPlaying = isPlaying;
    this.onKeys = onKeys;

    /** Collected key names, lower-cased for matching, with the authored label. */
    this.keys = new Map();
    /** Key pickups already taken this run. */
    this.taken = new Set();
    /** placement -> { homePosition, homeQuaternion, hinge, angle, target, opened } */
    this.doors = new Map();
    this.running = false;

    this.onInteract = (event) => {
      const placement = event?.detail?.placement;
      if (!placement || !this.isPlaying()) return;
      if (this.isKey(placement) && !this.taken.has(placement)) {
        this.takeKey(placement);
        return;
      }
      if (placement.door) this.openDoor(placement);
    };
    window.addEventListener(INTERACT_EVENT, this.onInteract);
  }

  /** Prompt label for the crosshair target, or null for the generic one. */
  labelFor(placement) {
    if (!placement) return null;
    if (this.isKey(placement) && !this.taken.has(placement)) return `Take ${this.keyLabel(placement)}`;
    if (placement.door) {
      if (this.doors.get(placement)?.opened) return null;
      const needed = this.doorKey(placement);
      return needed && !this.hasKey(needed) ? `Needs ${needed}` : 'Open';
    }
    return null;
  }

  /** Doors that are already open and keys that were taken cannot be used again. */
  isAvailable(placement) {
    if (!placement) return true;
    if (this.isKey(placement) && this.taken.has(placement)) return false;
    if (placement.door && this.doors.get(placement)?.opened) return false;
    return true;
  }

  isKey(placement) {
    return Boolean(placement?.keyId && String(placement.keyId).trim());
  }

  keyLabel(placement) {
    return String(placement?.keyId ?? '').trim();
  }

  doorKey(placement) {
    return String(placement?.doorKey ?? '').trim();
  }

  hasKey(name) {
    return this.keys.has(String(name).trim().toLowerCase());
  }

  update(delta) {
    const playing = Boolean(this.isPlaying());
    if (playing !== this.running) {
      this.running = playing;
      if (playing) this.beginPlay();
      else this.endPlay();
    }
    if (!this.doors.size) return;
    for (const door of this.doors.values()) {
      if (door.angle === door.target) continue;
      const step = (OPEN_ANGLE / OPEN_TIME) * Math.max(delta, 0);
      const remaining = door.target - door.angle;
      door.angle = Math.abs(remaining) <= step ? door.target : door.angle + Math.sign(remaining) * step;
      this.poseDoor(door);
    }
  }

  beginPlay() {
    this.keys.clear();
    this.taken.clear();
    this.doors.clear();
    for (const placement of this.placements) {
      if (!this.isKey(placement) || !placement.root) continue;
      // A key put down by a previous run is back on the map.
      placement.root.visible = true;
      this.collisions?.register(placement);
    }
    this.collisions?.flush();
    this.publishKeys();
  }

  /** The map is arranged again: doors shut, keys lie where the author put them. */
  endPlay() {
    for (const door of this.doors.values()) this.resetDoor(door);
    this.doors.clear();
    for (const placement of this.taken) {
      if (placement.root) placement.root.visible = true;
      this.collisions?.register(placement);
    }
    this.collisions?.flush();
    this.taken.clear();
    this.keys.clear();
    this.publishKeys();
  }

  takeKey(placement) {
    this.taken.add(placement);
    // A key that is also carryable stays in the world: the carry system is
    // holding it in the player's hand, so hiding it would take it back out.
    if (placement.root && !placement.carryable) placement.root.visible = false;
    this.collisions?.unregister(placement);
    this.collisions?.flush();
    const label = this.keyLabel(placement);
    this.keys.set(label.toLowerCase(), label);
    this.publishKeys();
  }

  openDoor(placement) {
    let door = this.doors.get(placement);
    if (!door) door = this.prepareDoor(placement);
    if (!door || door.opened) return false;
    const needed = this.doorKey(placement);
    if (needed && !this.hasKey(needed)) return false;
    door.opened = true;
    door.target = door.swing;
    // The doorway clears at once: a swinging panel is no longer a solid box, so
    // the player can step through while it turns.
    this.collisions?.unregister(placement);
    this.collisions?.flush();
    return true;
  }

  /** Captures the closed pose and works out the hinge from the door's own bounds. */
  prepareDoor(placement) {
    const root = placement?.root;
    if (!root) return null;
    root.updateWorldMatrix(true, true);
    const hingeSide = placement.doorHinge === 'right' ? 'right' : 'left';
    const swingSide = placement.doorSwing === 'toward' ? 'toward' : 'away';
    const local = this.localBounds(root);
    const hingeX = hingeSide === 'right' ? local.max.x : local.min.x;
    const hingeZ = (local.min.z + local.max.z) / 2;
    const homePosition = root.position.clone();
    const homeQuaternion = root.quaternion.clone();
    // Local edge offset -> parent space: scale, then the door's own rotation.
    _offset.set(hingeX, 0, hingeZ).multiply(root.scale).applyQuaternion(homeQuaternion);
    const hinge = homePosition.clone().add(_offset);
    const door = {
      placement,
      hinge,
      homePosition,
      homeQuaternion,
      angle: 0,
      target: 0,
      swing: (hingeSide === 'right' ? 1 : -1) * (swingSide === 'away' ? 1 : -1) * OPEN_ANGLE,
      opened: false,
    };
    this.doors.set(placement, door);
    return door;
  }

  /** Bounds of the door's real meshes in its own space; helpers and ghosts ignored. */
  localBounds(root) {
    const box = _box.makeEmpty();
    const inverse = _matrix.copy(root.matrixWorld).invert();
    for (const mesh of collidableMeshes(root)) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox) continue;
      const local = mesh.geometry.boundingBox.clone().applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld),
      );
      box.union(local);
    }
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 2, 0.1));
    return box;
  }

  poseDoor(door) {
    const root = door.placement.root;
    if (!root) return;
    _rotate.setFromAxisAngle(UP, door.angle);
    root.quaternion.copy(_rotate).multiply(door.homeQuaternion);
    _position.copy(door.homePosition).sub(door.hinge).applyQuaternion(_rotate).add(door.hinge);
    root.position.copy(_position);
  }

  resetDoor(door) {
    const root = door.placement?.root;
    if (root) {
      root.position.copy(door.homePosition);
      root.quaternion.copy(door.homeQuaternion);
    }
    this.collisions?.register(door.placement);
  }

  publishKeys() {
    this.onKeys?.([...this.keys.values()]);
  }

  dispose() {
    window.removeEventListener(INTERACT_EVENT, this.onInteract);
    this.doors.clear();
    this.taken.clear();
    this.keys.clear();
  }
}
