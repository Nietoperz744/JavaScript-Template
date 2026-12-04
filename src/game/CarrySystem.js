import * as THREE from 'three';
import { INTERACT_EVENT } from '../player/InteractionSystem.js';
import { applyLightConfig, normalizeLight } from '../world/lights.js';
import { collidableMeshes } from '../physics/CollisionShapeBuilder.js';

/**
 * CARRYABLE PROPS
 *
 * A placement marked `carryable` can be picked up in play mode: look at it and
 * press E. While it is in your hands it follows the camera, its collider is out
 * of the world, and every light mounted on it (a projector's spotlight) is
 * switched on. Press E again to put it down: it lands on the floor in front of
 * you, its collider comes back, and its light goes out.
 *
 * The authored pose is remembered for the whole play session, so leaving play
 * puts the prop back exactly where the map author placed it — like dynamic
 * props and triggers, a play session never rearranges the map.
 */

const CARRY_DISTANCE = 1.3;
const CARRY_DROP = 0.3;
const DROP_REACH = 1.5;
const CARRY_SMOOTHING = 22;
const GROUND_PROBE = 40;

export class CarrySystem {
  constructor({ camera, player, scene, collisions, placements, isPlaying = () => true }) {
    this.camera = camera;
    this.player = player;
    this.scene = scene;
    this.collisions = collisions;
    this.placements = placements;
    this.isPlaying = isPlaying;

    this.carried = null;
    /** Authored parent/transform of the prop picked up this run. */
    this.home = null;
    this.homePlacement = null;
    /** Props whose lights beginPlay switched off, restored when play ends. */
    this.dimmed = [];
    this.running = false;
    this.yawOffset = 0;
    // One E press must not drop and re-grab: the interact dispatch that follows
    // the drop key belongs to the same press.
    this.blockPickup = false;

    this.position = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.box = new THREE.Box3();

    // The interaction system dispatches a CustomEvent; the payload is in detail.
    this.onInteract = (event) => {
      const placement = event?.detail?.placement;
      if (!placement || this.blockPickup) return;
      if (this.carried) {
        if (placement === this.carried) this.putDown();
        return;
      }
      if (this.canCarry(placement)) this.pickUp(placement);
    };
    this.onKeyDown = (event) => {
      // E while holding always puts it down, even when the crosshair is on
      // nothing at all.
      if (event.code !== 'KeyE' || event.repeat || !this.carried) return;
      if (!this.isPlaying()) return;
      event.preventDefault();
      this.putDown();
      this.blockPickup = true;
    };
    window.addEventListener(INTERACT_EVENT, this.onInteract);
    window.addEventListener('keydown', this.onKeyDown);
  }

  /** Prompt text the interaction system shows while something is held. */
  promptLabel() {
    return this.carried && this.isPlaying() ? 'Put down' : null;
  }

  canCarry(placement) {
    return Boolean(placement?.carryable && placement.root && placement !== this.carried);
  }

  /** The placement and every light nested inside it. */
  lightsOf(placement) {
    const list = [];
    const walk = (item) => {
      if (!item) return;
      if (item.isLight && item.root) list.push(item);
      for (const child of item.children ?? []) walk(child);
    };
    walk(placement);
    return list;
  }

  /** Runtime only: the authored light config in the layout is never overwritten. */
  setLights(placement, enabled) {
    for (const light of this.lightsOf(placement)) {
      const config = { ...normalizeLight(light.light, light.lightType), enabled };
      applyLightConfig(light.root, config, false);
    }
  }

  pickUp(placement) {
    if (!this.canCarry(placement)) return false;
    if (!this.home) {
      this.home = {
        parent: placement.parent ?? null,
        position: [...placement.position],
        rotation: [...placement.rotation],
        scale: [...placement.scale],
      };
      this.homePlacement = placement;
    }
    const root = placement.root;
    const parent = placement.parent ?? null;
    if (parent) {
      const index = parent.children.indexOf(placement);
      if (index >= 0) parent.children.splice(index, 1);
    }
    const baseYaw = Number(placement.rotation?.[1]) || 0;
    // Keep the model's authored facing relative to the player, so a projector
    // shines where you look instead of snapping to a fixed compass direction.
    this.yawOffset = baseYaw - (this.player?.yaw ?? 0);

    this.collisions?.unregister(placement);
    this.scene.attach(root);
    placement.parent = null;
    placement.parentId = null;
    placement.beingCarried = true;
    this.carried = placement;
    this.setLights(placement, true);
    this.placeInHand(0);
    return true;
  }

  putDown() {
    const placement = this.carried;
    if (!placement?.root) return;
    const root = placement.root;
    this.carried = null;
    placement.beingCarried = false;
    // The light is only a source while the prop is held.
    this.setLights(placement, false);

    const landing = this.landingPoint(placement);
    root.position.set(landing.x, landing.y, landing.z);
    root.rotation.set(
      this.authoredAngle(placement, 0),
      (this.player?.yaw ?? 0) + this.yawOffset,
      this.authoredAngle(placement, 2),
    );

    this.attachToHomeParent(placement);
    this.syncPlacement(placement);
    this.collisions?.register(placement);
    this.collisions?.flush();
  }

  update(delta) {
    this.blockPickup = false;
    const playing = Boolean(this.isPlaying());
    if (playing !== this.running) {
      this.running = playing;
      if (playing) this.beginPlay();
      else this.endPlay();
    }
    if (this.carried) this.placeInHand(delta);
  }

  beginPlay() {
    this.carried = null;
    this.home = null;
    this.homePlacement = null;
    this.dimmed = [];
    // A carryable prop starts powered down: it only shines while held.
    for (const placement of this.placements) {
      if (!placement.carryable) continue;
      this.dimmed.push(placement);
      this.setLights(placement, false);
    }
  }

  /** Leaving play restores the authored pose and switches the prop off. */
  endPlay() {
    if (this.carried) {
      const held = this.carried;
      this.carried = null;
      held.beingCarried = false;
      this.setLights(held, false);
    }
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
    // The editor shows the authored light state again (on or off as designed).
    for (const placement of this.dimmed) {
      for (const light of this.lightsOf(placement)) applyLightConfig(light.root, light.light, true);
    }
    this.home = null;
    this.homePlacement = null;
    this.dimmed = [];
  }

  placeInHand(delta) {
    const root = this.carried?.root;
    if (!root) return;
    this.camera.getWorldPosition(this.position);
    this.camera.getWorldDirection(this.forward);
    this.position.addScaledVector(this.forward, CARRY_DISTANCE);
    this.position.y -= CARRY_DROP;
    if (delta > 0) {
      const t = 1 - Math.exp(-CARRY_SMOOTHING * Math.min(delta, 0.1));
      root.position.lerp(this.position, t);
    } else {
      root.position.copy(this.position);
    }
    root.rotation.set(
      this.authoredAngle(this.carried, 0),
      (this.player?.yaw ?? 0) + this.yawOffset,
      this.authoredAngle(this.carried, 2),
    );
  }

  authoredAngle(placement, axis) {
    const value = this.home?.rotation?.[axis];
    return Number.isFinite(value) ? value : 0;
  }

  /** Where the model lands: one step in front of the player, resting on the floor. */
  landingPoint(placement) {
    const root = placement.root;
    this.camera.getWorldPosition(this.position);
    this.camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1);
    this.forward.normalize();

    const x = this.position.x + this.forward.x * DROP_REACH;
    const z = this.position.z + this.forward.z * DROP_REACH;
    // Lowest point of the real geometry sits on the surface, whatever its size.
    // Editor helpers (a spotlight's range ghost is metres across) must not count.
    const lift = root.position.y - this.modelBottom(root);
    return { x, y: this.groundAt(x, z) + lift, z };
  }

  /** World-space bottom of the meshes that actually collide, ignoring helpers. */
  modelBottom(root) {
    let bottom = Infinity;
    for (const mesh of collidableMeshes(root)) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox) continue;
      this.box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      bottom = Math.min(bottom, this.box.min.y);
    }
    return Number.isFinite(bottom) ? bottom : root.position.y;
  }

  groundAt(x, z) {
    const eye = this.player?.body?.translation?.();
    const originY = (Number.isFinite(eye?.y) ? eye.y : this.camera.position.y) + 1;
    const hit = this.collisions?.raycast({ x, y: originY, z }, { x: 0, y: -1, z: 0 }, GROUND_PROBE);
    return hit ? hit.point.y : 0;
  }

  attachToHomeParent(placement) {
    const parent = this.home?.parent ?? null;
    if (parent?.root && !parent.beingCarried && this.placements.includes(parent)) {
      parent.root.attach(placement.root);
      placement.parent = parent;
      placement.parentId = parent.id;
      if (!parent.children.includes(placement)) parent.children.push(placement);
      return;
    }
    placement.parent = null;
    placement.parentId = null;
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
    window.removeEventListener('keydown', this.onKeyDown);
    this.carried = null;
    this.home = null;
    this.homePlacement = null;
    this.dimmed = [];
  }
}
