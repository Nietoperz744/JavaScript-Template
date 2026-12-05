import * as THREE from 'three';
import { COLLISION_GROUPS } from '../physics/collisionLayers.js';
import { normalizeMonster } from '../world/monsters.js';

/**
 * MONSTER SYSTEM
 *
 * A small pipeline, one stage after another, run for every monster each frame:
 *
 *   PERCEPTION  field-of-view fan + line of sight against the real colliders
 *   PLANNER     Dijkstra over a graph of numbered checkpoints, connected only
 *               where a level-height ray has a clear walkable line
 *   STEERING    wall probes at the body's safe buffer distance, plus Rapier's
 *               kinematic character controller (so the capsule can never clip)
 *   LOCOMOTION  move, turn toward travel, and drive the imported walk/chase clips
 *
 * The planner is only consulted when the straight line is blocked, so a clear
 * chase costs one raycast. Checkpoint markers are the route: the monster walks
 * them in numeric order, loops, and abandons the route when it sees the player.
 */

const TWO_PI = Math.PI * 2;
const GRAVITY = 9.81;
const ARRIVE_PADDING = 0.35;
const CHASE_REPATH = 0.3;
const PATROL_REPATH = 0.7;
const SEARCH_TIMEOUT = 8;

const _origin = new THREE.Vector3();
const _target = new THREE.Vector3();
const _flat = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _line = new THREE.Vector3();
const _local = new THREE.Vector3();
const _world = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();

function horizontalDistance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function angleDelta(from, to) {
  return (((to - from + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI - Math.PI;
}

/** A flat vision sector of radius 1, scaled to the authored view distance. */
function createVisionGeometry(angleDegrees) {
  const angle = THREE.MathUtils.degToRad(angleDegrees);
  const segments = THREE.MathUtils.clamp(Math.round(angleDegrees / 5), 8, 64);
  const positions = [];
  for (let index = 0; index < segments; index += 1) {
    const a = -angle / 2 + (angle * index) / segments;
    const b = -angle / 2 + (angle * (index + 1)) / segments;
    positions.push(0, 0, 0, Math.sin(a), 0, Math.cos(a), Math.sin(b), 0, Math.cos(b));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

function createVisionOutline(angleDegrees) {
  const angle = THREE.MathUtils.degToRad(angleDegrees);
  const segments = THREE.MathUtils.clamp(Math.round(angleDegrees / 5), 8, 64);
  const points = [new THREE.Vector3(0, 0, 0)];
  for (let index = 0; index <= segments; index += 1) {
    const a = -angle / 2 + (angle * index) / segments;
    points.push(new THREE.Vector3(Math.sin(a), 0, Math.cos(a)));
  }
  points.push(new THREE.Vector3(0, 0, 0));
  return new THREE.BufferGeometry().setFromPoints(points);
}

export class MonsterSystem {
  constructor({
    scene, placements, player, camera, physics, collisions, animations, isPlaying, onCatch = null,
  }) {
    this.scene = scene;
    this.placements = placements;
    this.player = player;
    this.camera = camera;
    this.physics = physics;
    this.collisions = collisions;
    this.animations = animations ?? null;
    this.isPlaying = isPlaying ?? (() => false);
    /** Called once each time a monster reaches the player. */
    this.onCatch = onCatch;

    this.active = false;
    this.entities = new Map();
    this.views = new Map();
    this.graphSignature = '';
    this.graphNodes = [];
    this.graphEdges = [];
    this.elapsed = 0;
  }

  monsterPlacements() {
    return this.placements.filter((placement) => placement?.root
      && placement.monster?.enabled
      && !placement.isCheckpoint
      && !placement.isSpawn
      && !placement.isTrigger
      && !placement.isFolder);
  }

  checkpoints() {
    return this.placements
      .filter((placement) => placement?.isCheckpoint && placement.root)
      .sort((a, b) => (a.checkpointIndex ?? 1) - (b.checkpointIndex ?? 1));
  }

  worldPosition(placement) {
    if (!placement?.root) return new THREE.Vector3();
    placement.root.updateWorldMatrix(true, false);
    return placement.root.getWorldPosition(new THREE.Vector3());
  }

  clipsFor(placement) {
    const clips = this.animations?.clipsFor?.(placement) ?? [];
    if (clips.length) return clips.map((clip) => clip.name).filter(Boolean);
    return (placement.root?.animations ?? []).map((clip) => clip.name).filter(Boolean);
  }

  /* ------------------------------------------------------------------ */
  /* Play lifecycle                                                      */
  /* ------------------------------------------------------------------ */

  update(delta) {
    const playing = Boolean(this.isPlaying());
    if (playing !== this.active) {
      if (playing) this.start();
      else this.stop();
    }
    this.updatePreviews();
    if (!playing) return;
    const dt = Math.min(Math.max(delta, 0), 1 / 20);
    this.elapsed += dt;
    this.syncGraph();
    for (const entity of this.entities.values()) this.step(entity, dt);
  }

  start() {
    this.active = true;
    this.elapsed = 0;
    this.graphSignature = '';
    this.entities.clear();
    for (const placement of this.monsterPlacements()) {
      try {
        this.entities.set(placement, this.createEntity(placement));
      } catch (error) {
        console.error(`[Monster] Could not start "${placement.name ?? placement.id}"`, error);
      }
    }
  }

  stop() {
    for (const entity of this.entities.values()) {
      this.physics?.removeCharacter?.(entity.character);
      const root = entity.placement.root;
      if (!root) continue;
      // Put the authored pose back so the editor never shows a walked-off model.
      root.position.fromArray(entity.authoredPosition);
      root.rotation.fromArray(entity.authoredRotation);
      root.updateWorldMatrix(true, false);
      this.collisions?.markDirty?.(entity.placement);
      entity.currentClip = null;
    }
    this.entities.clear();
    this.active = false;
    this.graphSignature = '';
    this.graphNodes = [];
    this.graphEdges = [];
  }

  createEntity(placement) {
    placement.monster = normalizeMonster(placement.monster, this.clipsFor(placement));
    const monster = placement.monster;
    const root = placement.root;
    root.updateWorldMatrix(true, false);

    const world = root.getWorldPosition(new THREE.Vector3());
    const box = new THREE.Box3().setFromObject(root);
    let height = box.isEmpty() ? 1.7 : box.max.y - box.min.y;
    if (!Number.isFinite(height) || height < 0.35) height = 1.7;
    height = THREE.MathUtils.clamp(height, 0.5, 4.5);

    const radius = THREE.MathUtils.clamp(monster.buffer, 0.15, height * 0.45);
    const halfHeight = Math.max(0.12, height / 2 - radius);
    const feetY = box.isEmpty() ? world.y : box.min.y;
    const rootOffsetY = world.y - feetY;
    const centerY = feetY + halfHeight + radius;

    const character = this.physics.createCharacter({
      position: { x: world.x, y: centerY, z: world.z },
      radius,
      halfHeight,
      groups: COLLISION_GROUPS.monster,
      mass: 55,
    });

    _euler.setFromQuaternion(root.getWorldQuaternion(_quat), 'YXZ');
    const checkpoints = this.checkpoints();
    const start = { x: world.x, z: world.z };
    let best = 0;
    let bestDistance = Infinity;
    checkpoints.forEach((checkpoint, index) => {
      const point = this.worldPosition(checkpoint);
      const distance = Math.hypot(point.x - start.x, point.z - start.z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });

    return {
      placement,
      monster,
      character,
      radius,
      halfHeight,
      rootOffsetY,
      position: new THREE.Vector3(world.x, centerY, world.z),
      authoredPosition: [...(placement.position ?? [0, 0, 0])],
      authoredRotation: [...(placement.rotation ?? [0, 0, 0])],
      heading: _euler.y,
      velocityY: 0,
      grounded: false,
      state: 'patrol',
      path: [],
      repathIn: 0,
      pathGoal: new THREE.Vector3(Infinity, 0, 0),
      lastSeen: null,
      lostFor: 0,
      routeIndex: best,
      avoidSide: 1,
      currentClip: null,
      caught: false,
      catchNotified: false,
      distance: Infinity,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Pipeline stages                                                     */
  /* ------------------------------------------------------------------ */

  step(entity, dt) {
    const playerPosition = this.playerPosition();
    const seen = playerPosition ? this.canSee(entity, playerPosition) : false;

    if (seen) {
      entity.state = 'chase';
      entity.lastSeen = playerPosition.clone();
      entity.lostFor = 0;
    } else if (entity.state === 'chase') {
      entity.state = 'search';
      entity.lostFor = 0;
    } else if (entity.state === 'search') {
      entity.lostFor += dt;
      if (entity.lostFor > SEARCH_TIMEOUT) entity.state = 'patrol';
    }

    entity.distance = playerPosition ? horizontalDistance(entity.position, playerPosition) : Infinity;
    const target = this.targetFor(entity, playerPosition);
    entity.caught = Boolean(seen && playerPosition && entity.distance <= entity.radius + 0.9);
    if (entity.caught) entity.lastSeen = playerPosition.clone();
    if (entity.caught && !entity.catchNotified) {
      entity.catchNotified = true;
      this.onCatch?.(entity.placement);
    } else if (!entity.caught) {
      entity.catchNotified = false;
    }

    this.plan(entity, target, dt);

    let steer = null;
    if (!entity.caught && target) steer = this.followPath(entity, target);
    const moving = Boolean(steer);
    const speed = moving
      ? (entity.state === 'chase' ? entity.monster.chaseSpeed : entity.monster.speed)
      : 0;

    if (moving) {
      this.turnToward(entity, steer, dt);
      steer = this.avoidWalls(entity, steer);
    } else if (entity.caught && playerPosition) {
      // Stop and face the player. A chase/attack clip, when authored, keeps
      // playing while it stands over you.
      const toPlayer = _flat.set(playerPosition.x - entity.position.x, 0, playerPosition.z - entity.position.z);
      if (toPlayer.lengthSq() > 1e-4) this.turnToward(entity, toPlayer.normalize(), dt);
    }

    this.move(entity, steer, speed, dt);
    this.applyPose(entity);
    this.animate(entity, moving);
  }

  playerPosition() {
    const body = this.player?.body;
    if (!body) return null;
    const translation = body.translation();
    return new THREE.Vector3(translation.x, translation.y, translation.z);
  }

  targetFor(entity, playerPosition) {
    if (entity.state === 'chase') return playerPosition;
    if (entity.state === 'search' && entity.lastSeen) return entity.lastSeen;
    return this.nextCheckpoint(entity);
  }

  nextCheckpoint(entity) {
    const checkpoints = this.checkpoints();
    if (!checkpoints.length) return null;
    for (let guard = 0; guard < checkpoints.length; guard += 1) {
      if (entity.routeIndex >= checkpoints.length) entity.routeIndex = 0;
      const checkpoint = checkpoints[entity.routeIndex];
      const point = this.worldPosition(checkpoint);
      // Arrive close to the marker itself, not the width of its ring, so the
      // monster visibly walks over each checkpoint before turning for the next.
      if (horizontalDistance(entity.position, point) <= entity.radius + 0.15) {
        entity.routeIndex = (entity.routeIndex + 1) % checkpoints.length;
        continue;
      }
      return point;
    }
    return this.worldPosition(checkpoints[0]);
  }

  /* --- Planner ------------------------------------------------------- */

  syncGraph() {
    const checkpoints = this.checkpoints();
    const signature = checkpoints
      .map((checkpoint) => `${checkpoint.id}:${checkpoint.position?.join(',')}`)
      .join('|');
    if (signature === this.graphSignature) return;
    this.graphSignature = signature;
    this.graphNodes = checkpoints.map((checkpoint) => {
      const point = this.worldPosition(checkpoint);
      return new THREE.Vector3(point.x, point.y + 1, point.z);
    });
    this.graphEdges = this.graphNodes.map(() => []);
    for (let a = 0; a < this.graphNodes.length; a += 1) {
      for (let b = a + 1; b < this.graphNodes.length; b += 1) {
        const from = this.graphNodes[a];
        const to = this.graphNodes[b];
        const distance = from.distanceTo(to);
        if (this.clearLine(from, to, distance, null)) {
          this.graphEdges[a].push(b);
          this.graphEdges[b].push(a);
        }
      }
    }
  }

  plan(entity, target, dt) {
    if (!target) {
      entity.path.length = 0;
      return;
    }
    entity.repathIn -= dt;
    const goalMoved = entity.pathGoal.distanceToSquared(target) > 4;
    if (entity.repathIn > 0 && !goalMoved) return;
    entity.repathIn = entity.state === 'chase' ? CHASE_REPATH : PATROL_REPATH;
    entity.pathGoal.copy(target);
    const path = this.planPath(entity, target);
    entity.path = path ?? [];
  }

  /**
   * Straight line first; otherwise Dijkstra over the checkpoint graph with the
   * monster and its goal spliced in as temporary nodes.
   */
  planPath(entity, target) {
    const from = new THREE.Vector3(entity.position.x, entity.position.y + 0.55, entity.position.z);
    const goal = new THREE.Vector3(target.x, from.y, target.z);
    const exclude = entity.character?.collider ?? null;
    const direct = from.distanceTo(goal);
    if (this.clearLine(from, goal, direct, exclude)) return [goal];

    this.syncGraph();
    const nodes = this.graphNodes;
    const count = nodes.length;
    if (!count) return null;

    const distance = new Array(count).fill(Infinity);
    const previous = new Array(count).fill(-1);
    const visited = new Array(count).fill(false);
    for (let index = 0; index < count; index += 1) {
      const length = from.distanceTo(nodes[index]);
      if (this.clearLine(from, nodes[index], length, exclude)) distance[index] = length;
    }

    const goalCost = new Array(count).fill(Infinity);
    for (let index = 0; index < count; index += 1) {
      const length = nodes[index].distanceTo(goal);
      if (this.clearLine(nodes[index], goal, length, exclude)) goalCost[index] = length;
    }

    let bestGoal = -1;
    let bestCost = Infinity;
    for (let round = 0; round < count; round += 1) {
      let current = -1;
      let currentCost = Infinity;
      for (let index = 0; index < count; index += 1) {
        if (!visited[index] && distance[index] < currentCost) {
          currentCost = distance[index];
          current = index;
        }
      }
      if (current < 0) break;
      visited[current] = true;
      const throughCurrent = currentCost + goalCost[current];
      if (goalCost[current] < Infinity && throughCurrent < bestCost) {
        bestCost = throughCurrent;
        bestGoal = current;
      }
      for (const neighbour of this.graphEdges[current]) {
        if (visited[neighbour]) continue;
        const link = nodes[current].distanceTo(nodes[neighbour]);
        if (currentCost + link < distance[neighbour]) {
          distance[neighbour] = currentCost + link;
          previous[neighbour] = current;
        }
      }
    }

    if (bestGoal < 0) return null;
    const path = [goal];
    let cursor = bestGoal;
    while (cursor >= 0) {
      path.push(nodes[cursor]);
      cursor = previous[cursor];
    }
    return path.reverse();
  }

  /* --- Perception ---------------------------------------------------- */

  canSee(entity, playerPosition) {
    const monster = entity.monster;
    const eye = _origin.set(entity.position.x, entity.position.y + entity.halfHeight * 0.3, entity.position.z);
    const flat = _flat.set(playerPosition.x - eye.x, 0, playerPosition.z - eye.z);
    const distance = flat.length();
    if (distance > monster.viewDistance || distance < 0.001) return false;
    flat.normalize();

    const facing = entity.heading + THREE.MathUtils.degToRad(monster.faceOffset ?? 0);
    _forward.set(Math.sin(facing), 0, Math.cos(facing));
    const dot = THREE.MathUtils.clamp(_forward.dot(flat), -1, 1);
    if (Math.acos(dot) > THREE.MathUtils.degToRad(monster.fov) / 2) return false;

    _line.set(playerPosition.x - eye.x, playerPosition.y - eye.y, playerPosition.z - eye.z);
    const length = _line.length();
    if (length < 1e-3) return true;
    _line.multiplyScalar(1 / length);
    return !this.blocked(eye, _line, Math.max(0.1, length - 0.55), entity.character?.collider ?? null);
  }

  clearLine(from, to, length, exclude) {
    if (length <= 1e-4) return true;
    _line.copy(to).sub(from).multiplyScalar(1 / length);
    return !this.blocked(from, _line, length, exclude);
  }

  blocked(origin, direction, distance, exclude) {
    if (!this.collisions?.raycast || distance <= 0.01) return false;
    const hit = this.collisions.raycast(origin, direction, distance, exclude);
    return Boolean(hit && hit.distance < distance - 0.02);
  }

  /* --- Steering ------------------------------------------------------ */

  followPath(entity, target) {
    while (entity.path.length) {
      const point = entity.path[0];
      if (horizontalDistance(entity.position, point) > entity.radius + ARRIVE_PADDING) break;
      entity.path.shift();
    }
    const point = entity.path[0] ?? target;
    const steer = _target.set(point.x - entity.position.x, 0, point.z - entity.position.z);
    if (steer.lengthSq() < 1e-6) return null;
    return steer.normalize();
  }

  /**
   * The safe buffer distance is the capsule radius. Three short probes look for
   * a wall inside it; when the way forward is blocked the monster turns just
   * enough to follow the freer side instead of grinding into the corner.
   */
  avoidWalls(entity, steer) {
    const direction = _target.copy(steer).setY(0);
    if (direction.lengthSq() < 1e-6) return null;
    direction.normalize();
    const origin = _origin.set(entity.position.x, entity.position.y, entity.position.z);
    const probe = entity.radius * 2 + 1.1;
    const exclude = entity.character?.collider ?? null;
    if (!this.blocked(origin, direction, probe, exclude)) return direction.clone();

    const angle = THREE.MathUtils.degToRad(40);
    const left = direction.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    const right = direction.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
    const leftFree = !this.blocked(origin, left, probe, exclude);
    const rightFree = !this.blocked(origin, right, probe, exclude);
    if (leftFree && !rightFree) {
      entity.avoidSide = 1;
      return left;
    }
    if (rightFree && !leftFree) {
      entity.avoidSide = -1;
      return right;
    }
    if (leftFree && rightFree) return entity.avoidSide >= 0 ? left : right;

    // Boxed in on every probe: creep forward so the controller slides along.
    return direction.multiplyScalar(0.35);
  }

  turnToward(entity, direction, dt) {
    const facing = Math.atan2(direction.x, direction.z)
      + THREE.MathUtils.degToRad(entity.monster.faceOffset ?? 0);
    const step = entity.monster.turnSpeed * dt;
    entity.heading += THREE.MathUtils.clamp(angleDelta(entity.heading, facing), -step, step);
    entity.heading = ((entity.heading + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
  }

  move(entity, steer, speed, dt) {
    const character = entity.character;
    if (!character?.body) return;

    if (entity.grounded) entity.velocityY = -2;
    else entity.velocityY -= GRAVITY * dt;

    const desired = {
      x: (steer?.x ?? 0) * speed * dt,
      y: entity.velocityY * dt,
      z: (steer?.z ?? 0) * speed * dt,
    };
    character.controller.computeColliderMovement(character.collider, desired);
    const movement = character.controller.computedMovement();
    const translation = character.body.translation();
    const next = {
      x: translation.x + movement.x,
      y: translation.y + movement.y,
      z: translation.z + movement.z,
    };
    character.body.setNextKinematicTranslation(next);
    entity.grounded = character.controller.computedGrounded();
    if (entity.grounded && entity.velocityY < 0) entity.velocityY = -2;

    // Track the capsule independently of the physics step so perception and the
    // model pose stay in step with the movement that was just solved.
    entity.position.set(next.x, next.y, next.z);
  }

  applyPose(entity) {
    const root = entity.placement.root;
    if (!root) return;
    const y = entity.position.y - (entity.halfHeight + entity.radius) + entity.rootOffsetY;
    _local.set(entity.position.x, y, entity.position.z);
    if (root.parent) root.parent.worldToLocal(_local);
    root.position.copy(_local);
    root.rotation.set(entity.authoredRotation[0], entity.heading, entity.authoredRotation[2]);
  }

  /* --- Animation ----------------------------------------------------- */

  animate(entity, moving) {
    const monster = entity.monster;
    const chasing = entity.state === 'chase';
    const clip = moving
      ? (chasing ? monster.chaseClip ?? monster.walkClip : monster.walkClip ?? monster.chaseClip)
      // Standing still over the player: keep a chase/attack clip going if authored.
      : (chasing ? monster.chaseClip : null);
    if (!clip) {
      if (entity.currentClip) {
        this.animations?.stop(entity.placement);
        entity.currentClip = null;
      }
      return;
    }
    if (entity.currentClip === clip) return;
    // Crossfade instead of stacking both actions on the same skeleton.
    if (entity.currentClip) this.animations?.stop(entity.placement, entity.currentClip, 0.18);
    const started = this.animations?.play(entity.placement, clip, { restart: true, loop: true, fade: 0.2 });
    entity.currentClip = started ? clip : null;
  }

  /* ------------------------------------------------------------------ */
  /* Editor preview                                                      */
  /* ------------------------------------------------------------------ */

  /**
   * The vision fan lives in the editor only. It follows the model while it is
   * dragged and rebuilds its wedge whenever the field of view changes, so the
   * authored angle and distance are always visible before play.
   */
  updatePreviews() {
    const playing = Boolean(this.isPlaying());
    const alive = new Set();
    if (!playing) {
      for (const placement of this.monsterPlacements()) {
        if (!placement.root || placement.monster?.preview === false) continue;
        alive.add(placement);
        this.updatePreview(placement);
      }
    }
    for (const [placement, view] of [...this.views]) {
      if (alive.has(placement)) continue;
      view.group.removeFromParent();
      view.mesh.geometry.dispose();
      view.mesh.material.dispose();
      view.outline.geometry.dispose();
      view.outline.material.dispose();
      this.views.delete(placement);
    }
  }

  updatePreview(placement) {
    const monster = placement.monster;
    const fov = Math.round(monster.fov);
    let view = this.views.get(placement);
    if (!view) {
      const group = new THREE.Group();
      group.name = 'Monster View';
      const mesh = new THREE.Mesh(
        createVisionGeometry(fov),
        new THREE.MeshBasicMaterial({
          color: 0xff4a4a,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      mesh.renderOrder = 5;
      const outline = new THREE.Line(
        createVisionOutline(fov),
        new THREE.LineBasicMaterial({ color: 0xff9a8a, transparent: true, opacity: 0.85 }),
      );
      outline.renderOrder = 6;
      group.add(mesh, outline);
      this.scene?.add(group);
      view = { group, mesh, outline, angle: fov };
      this.views.set(placement, view);
    }
    if (view.angle !== fov) {
      view.mesh.geometry.dispose();
      view.mesh.geometry = createVisionGeometry(fov);
      view.outline.geometry.dispose();
      view.outline.geometry = createVisionOutline(fov);
      view.angle = fov;
    }

    const root = placement.root;
    root.updateWorldMatrix(true, false);
    const world = root.getWorldPosition(_world);
    if (view.groundOffset === undefined) {
      const box = new THREE.Box3().setFromObject(root);
      view.groundOffset = (box.isEmpty() ? 0 : box.min.y - world.y) + 0.05;
    }
    _euler.setFromQuaternion(root.getWorldQuaternion(_quat), 'YXZ');
    view.group.position.set(world.x, world.y + view.groundOffset, world.z);
    view.group.rotation.y = _euler.y + THREE.MathUtils.degToRad(monster.faceOffset ?? 0);
    view.group.scale.set(monster.viewDistance, 1, monster.viewDistance);
    view.group.visible = true;
  }

  dispose() {
    this.stop();
    for (const view of this.views.values()) {
      view.group.removeFromParent();
      view.mesh.geometry.dispose();
      view.mesh.material.dispose();
      view.outline.geometry.dispose();
      view.outline.material.dispose();
    }
    this.views.clear();
  }
}
