import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildColliderBlueprint } from './CollisionShapeBuilder.js';

/**
 * COLLISION SYSTEM
 *
 * Owns one rigid body per physical placement and keeps it in sync with the
 * Three.js hierarchy. All editor mutations funnel through five methods:
 *
 *   register(placement)    a placement appeared (insert, paste, undo, load)
 *   unregister(placement)  a placement disappeared (delete, undo, clear)
 *   markDirty(placement)   its transform changed (gizmo drag, property edit)
 *   update()               flush dirty transforms and pull dynamic bodies back
 *   reset()                restore simulated props to their authored pose
 *
 * Static bodies are never stepped: their colliders are exact snapshots of the
 * rendered meshes and only rebuild when the scale or mesh changes, so dragging
 * a large imported map stays cheap until the drag ends.
 */
const SCALE_EPSILON = 1e-4;

const _scale = new THREE.Vector3();
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _parentMatrix = new THREE.Matrix4();
const _worldMatrix = new THREE.Matrix4();
const _localMatrix = new THREE.Matrix4();

function sameScale(a, b) {
  return Math.abs(a.x - b.x) <= SCALE_EPSILON * Math.max(1, Math.abs(a.x), Math.abs(b.x))
    && Math.abs(a.y - b.y) <= SCALE_EPSILON * Math.max(1, Math.abs(a.y), Math.abs(b.y))
    && Math.abs(a.z - b.z) <= SCALE_EPSILON * Math.max(1, Math.abs(a.z), Math.abs(b.z));
}

export class CollisionSystem {
  constructor(physics) {
    if (!physics?.world) throw new Error('CollisionSystem needs an initialised PhysicsWorld.');
    this.physics = physics;
    this.world = physics.world;
    /** placement -> { placement, body, colliders, mode, scale, worldBaked } */
    this.entries = new Map();
    /** collider handle -> placement, for raycast / contact lookups */
    this.owners = new Map();
    this.dirty = new Set();
    this.playing = false;
    /** While true a gizmo drag can change hundreds of times without rebuilding. */
    this.deferred = false;
    this.stats = { placements: 0, bodies: 0, colliders: 0, triangles: 0 };
  }

  /** Containers own hierarchy, not geometry; helpers and decals are not solid. */
  isPhysical(placement) {
    if (!placement?.root) return false;
    if (placement.collision === false) return false;
    if (placement.isLight || placement.isTrigger || placement.isEntryPoint || placement.isSpawn || placement.isSoundEmitter || placement.isFolder || placement.isModel) return false;
    if (placement.isCheckpoint) return false;
    // A monster is moved by its own kinematic capsule while playing, so neither
    // it nor anything nested inside it may keep a collider at the authored pose.
    for (let node = placement; node; node = node.parent) {
      if (node.monster?.enabled) return false;
    }
    if (placement.assetKind === 'decal') return false;
    return true;
  }

  build(placements) {
    this.clear();
    for (const placement of placements ?? []) this.register(placement);
    this.flush();
    this.refreshStats();
    return this.stats;
  }

  register(placement) {
    if (!this.isPhysical(placement)) return null;
    if (this.entries.has(placement)) this.unregister(placement);
    const entry = {
      placement,
      body: null,
      colliders: [],
      mode: placement.physics === 'dynamic' ? 'dynamic' : 'static',
      scale: new THREE.Vector3(1, 1, 1),
      worldBaked: false,
      triangles: 0,
    };
    this.entries.set(placement, entry);
    this.rebuild(entry);
    return entry;
  }

  unregister(placement) {
    const entry = this.entries.get(placement);
    if (!entry) return;
    this.destroyBody(entry);
    this.entries.delete(placement);
    this.dirty.delete(entry);
    this.refreshStats();
  }

  /** Marks a placement (and everything parented under it) for a transform sync. */
  markDirty(placement, includeChildren = true) {
    const entry = this.entries.get(placement);
    if (entry) this.dirty.add(entry);
    if (!includeChildren) return;
    for (const child of placement.children ?? []) this.markDirty(child, true);
  }

  /** Rebuilds every collider from the current scene, e.g. before play starts. */
  rebuildAll() {
    for (const entry of this.entries.values()) this.dirty.add(entry);
    this.flush();
  }

  flush() {
    if (!this.dirty.size) return;
    for (const entry of [...this.dirty]) {
      if (!this.entries.has(entry.placement)) {
        this.dirty.delete(entry);
        continue;
      }
      this.updateEntry(entry);
    }
    this.refreshStats();
  }

  /** Defers transform syncs until a continuous edit (gizmo drag) finishes. */
  setDeferred(deferred) {
    this.deferred = Boolean(deferred);
    if (!this.deferred) this.flush();
  }

  update() {
    if (!this.deferred) this.flush();
    if (this.playing) this.syncDynamic();
  }

  destroyBody(entry) {
    for (const collider of entry.colliders) this.owners.delete(collider.handle);
    entry.colliders.length = 0;
    if (entry.body) {
      this.world.removeRigidBody(entry.body);
      entry.body = null;
    }
  }

  rebuild(entry) {
    const placement = entry.placement;
    this.destroyBody(entry);
    // Props only simulate during play. In the editor they stay fixed, so the
    // authored layout can never drift while someone is building the map.
    const simulated = entry.mode === 'dynamic' && this.playing;
    entry.simulated = simulated;
    let blueprint = null;
    try {
      blueprint = buildColliderBlueprint(placement, { mode: simulated ? 'dynamic' : 'static' });
    } catch (error) {
      console.error(`[Physics] Could not build colliders for "${placement.name ?? placement.id}"`, error);
    }
    this.dirty.delete(entry);
    if (!blueprint) return;

    const desc = simulated ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed();
    desc
      .setTranslation(blueprint.bodyPosition.x, blueprint.bodyPosition.y, blueprint.bodyPosition.z)
      .setRotation({
        x: blueprint.bodyQuaternion.x,
        y: blueprint.bodyQuaternion.y,
        z: blueprint.bodyQuaternion.z,
        w: blueprint.bodyQuaternion.w,
      });
    if (simulated) {
      desc.setLinearDamping(0.2).setAngularDamping(0.45).setCcdEnabled(true);
    }

    const body = this.world.createRigidBody(desc);
    for (const colliderDesc of blueprint.descs) {
      const collider = this.world.createCollider(colliderDesc, body);
      entry.colliders.push(collider);
      this.owners.set(collider.handle, placement);
    }
    entry.body = body;
    entry.worldBaked = blueprint.worldBaked;
    entry.scale.copy(blueprint.scale);
    entry.triangles = blueprint.triangles;
  }

  updateEntry(entry) {
    const placement = entry.placement;
    const root = placement?.root;
    if (!root) {
      this.dirty.delete(entry);
      return;
    }
    root.updateWorldMatrix(true, false);
    root.matrixWorld.decompose(_position, _quaternion, _scale);

    // Scale changes change the collider geometry; position and rotation only
    // move the body, which is far cheaper for big imported meshes.
    if (!entry.body || entry.worldBaked || !sameScale(_scale, entry.scale)) {
      this.rebuild(entry);
      return;
    }

    if (entry.simulated) {
      entry.body.setTranslation(_position, true);
      entry.body.setRotation(_quaternion, true);
      entry.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      entry.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    } else {
      entry.body.setTranslation(_position, false);
      entry.body.setRotation(_quaternion, false);
    }
    this.dirty.delete(entry);
  }

  /** Copies simulated body poses back onto their Three.js roots. */
  syncDynamic() {
    for (const entry of this.entries.values()) {
      if (!entry.simulated || !entry.body) continue;
      const root = entry.placement.root;
      if (!root) continue;
      const translation = entry.body.translation();
      const rotation = entry.body.rotation();
      _worldMatrix.compose(
        _position.set(translation.x, translation.y, translation.z),
        _quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w),
        _scale.set(1, 1, 1),
      );
      const parent = root.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        _localMatrix.multiplyMatrices(_parentMatrix.copy(parent.matrixWorld).invert(), _worldMatrix);
      } else {
        _localMatrix.copy(_worldMatrix);
      }
      const scale = root.scale.clone();
      _localMatrix.decompose(root.position, root.quaternion, _scale);
      root.scale.copy(scale);
    }
  }

  /** Puts every simulated prop back where the level author placed it. */
  reset() {
    for (const entry of this.entries.values()) {
      if (entry.mode !== 'dynamic') continue;
      const root = entry.placement.root;
      if (!root) continue;
      root.position.fromArray(entry.placement.position ?? [0, 0, 0]);
      root.rotation.fromArray(entry.placement.rotation ?? [0, 0, 0]);
      root.scale.fromArray(entry.placement.scale ?? [1, 1, 1]);
      root.updateWorldMatrix(true, false);
      this.dirty.add(entry);
    }
    this.flush();
  }

  setPlaying(playing) {
    const next = Boolean(playing);
    this.playing = next;
    if (!next) {
      this.reset();
      return;
    }
    // Rebuild every simulated prop now that the player can reach it.
    for (const entry of this.entries.values()) {
      if (entry.mode === 'dynamic') this.dirty.add(entry);
    }
    this.flush();
  }

  clear() {
    for (const entry of [...this.entries.values()]) {
      this.destroyBody(entry);
      this.entries.delete(entry.placement);
    }
    this.dirty.clear();
    this.owners.clear();
    this.refreshStats();
  }

  refreshStats() {
    let bodies = 0;
    let colliders = 0;
    let triangles = 0;
    for (const entry of this.entries.values()) {
      if (!entry.body) continue;
      bodies += 1;
      colliders += entry.colliders.length;
      triangles += entry.triangles;
    }
    this.stats = { placements: this.entries.size, bodies, colliders, triangles };
    return this.stats;
  }

  /**
   * First physical hit along a ray, with the placement that owns it.
   * `filterGroups` (optional, see collisionLayers.js) limits which colliders the ray can hit.
   */
  raycast(origin, direction, maxDistance = 100, excludeCollider = null, filterGroups = undefined) {
    const ray = new RAPIER.Ray(origin, direction);
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      undefined,
      filterGroups,
      excludeCollider ?? undefined,
    );
    if (!hit) return null;
    const point = {
      x: origin.x + direction.x * hit.timeOfImpact,
      y: origin.y + direction.y * hit.timeOfImpact,
      z: origin.z + direction.z * hit.timeOfImpact,
    };
    return {
      placement: this.owners.get(hit.collider.handle) ?? null,
      collider: hit.collider,
      point,
      normal: hit.normal,
      distance: hit.timeOfImpact,
    };
  }

  /** The collider that belongs to a placement, if it has one. */
  colliderOf(placement) {
    return this.entries.get(placement)?.colliders[0] ?? null;
  }

  bodyOf(placement) {
    return this.entries.get(placement)?.body ?? null;
  }

  dispose() {
    this.clear();
  }
}
