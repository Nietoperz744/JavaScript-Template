import * as THREE from 'three';
import { COLLISION_GROUPS } from '../physics/collisionLayers.js';
import { normalizeMonster } from '../world/monsters.js';
import { isMonsterPlacement, resolveRoutes } from '../world/monsterRoutes.js';
import { RouteOverlay } from '../world/RouteOverlay.js';
import { MonsterAnimator, prepareMonsterModel } from '../animation/MonsterAnimator.js';

/**
 * MONSTER SYSTEM
 *
 * A small pipeline, one stage after another, run for every monster each frame:
 *
 *   PERCEPTION  field-of-view fan + line of sight against the real colliders
 *               (staggered: each monster re-checks a few times per second)
 *   PLANNER     Dijkstra over a graph of numbered checkpoints, connected only
 *               where a level-height ray has a clear walkable line
 *   STEERING    wall probes at the body's safe buffer distance, separation from
 *               other monsters, plus Rapier's kinematic character controller
 *   LOCOMOTION  move, turn toward travel, and drive the MonsterAnimator
 *
 * Every monster owns its own state, route and animator. The route is the set of
 * checkpoints that belong to it (see world/monsterRoutes.js for the exact rules);
 * it is walked in numeric order as a loop or ping-pong, waiting `waitTime`
 * seconds at each marker, and abandoned when the monster sees the player. After
 * losing the player it walks back to the nearest checkpoint of its own route.
 *
 * Read-only state for other systems: getThreat(), onChaseStart / onChaseEnd.
 */

const TWO_PI = Math.PI * 2;
const GRAVITY = 9.81;
const ARRIVE_PADDING = 0.35;
const CHASE_REPATH = 0.3;
const PATROL_REPATH = 0.7;
const SEARCH_TIMEOUT = 8;
/** Seconds between line-of-sight checks of one monster (phases are randomised). */
const VISION_INTERVAL = 0.12;
/** Path searches (the expensive part) allowed per frame across all monsters. */
const PLAN_BUDGET = 2;
/** Extra gap kept between two monster bodies before they push apart. */
const SEPARATION_PADDING = 0.9;
/** Sideways spread of chasers around the player so they do not queue in one cell. */
const CHASE_SLOT_OFFSET = 0.9;
/** Seconds of pushing without progress before a monster sidesteps / skips a checkpoint. */
const STUCK_SECONDS = 1;
const DETOUR_SECONDS = 0.8;

const _origin = new THREE.Vector3();
const _target = new THREE.Vector3();
const _flat = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _line = new THREE.Vector3();
const _local = new THREE.Vector3();
const _world = new THREE.Vector3();
const _probe = new THREE.Vector3();
const _push = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);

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
    scene, placements, player, camera, physics, collisions, animations, isPlaying,
    onCatch = null, onChaseStart = null, onChaseEnd = null,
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
    /** Called with the monster placement when it spots the player / loses sight of them. */
    this.onChaseStart = onChaseStart;
    this.onChaseEnd = onChaseEnd;

    this.active = false;
    this.entities = new Map();
    this.list = [];
    this.views = new Map();
    this.overlay = new RouteOverlay(scene);
    this.graphSignature = '';
    this.graphNodes = [];
    this.graphEdges = [];
    this.elapsed = 0;
    this.planBudget = PLAN_BUDGET;
    this.player3 = new THREE.Vector3();
    this.hasPlayer = false;
    this.threat = { nearestDistance: Infinity, chasing: false, fear: 0 };
    this.prepared = new WeakSet();
  }

  /**
   * Read-only snapshot for audio, music and post-processing. The same object is
   * updated in place every frame (do not mutate it):
   *   nearestDistance  horizontal metres to the closest monster (Infinity: none / not playing)
   *   chasing          true while any monster is chasing the player
   *   fear             0..1, rises quickly when a monster is near or chasing, fades slowly
   */
  getThreat() {
    return this.threat;
  }

  monsterPlacements() {
    return this.placements.filter(isMonsterPlacement);
  }

  /** Every checkpoint marker, whoever owns it: they all serve as navigation waypoints. */
  checkpoints() {
    return this.placements.filter((placement) => placement?.isCheckpoint && placement.root);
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
    const dt = Math.min(Math.max(delta, 0), 1 / 20);
    this.updatePreviews(dt);
    if (!playing) return;
    this.elapsed += dt;
    this.planBudget = PLAN_BUDGET;
    this.syncGraph();
    this.readPlayer();
    for (const entity of this.list) this.step(entity, dt);
    this.updateThreat(dt);
  }

  start() {
    this.active = true;
    this.elapsed = 0;
    this.graphSignature = '';
    this.entities.clear();
    this.list.length = 0;
    const routes = resolveRoutes(this.placements);
    for (const placement of this.monsterPlacements()) {
      try {
        const entity = this.createEntity(placement, routes);
        this.entities.set(placement, entity);
        this.list.push(entity);
      } catch (error) {
        console.error(`[Monster] Could not start "${placement.name ?? placement.id}"`, error);
      }
    }
  }

  stop() {
    for (const entity of this.list) {
      this.physics?.removeCharacter?.(entity.character);
      entity.animator?.dispose();
      const root = entity.placement.root;
      if (!root) continue;
      // Put the authored pose back so the editor never shows a walked-off model.
      root.position.fromArray(entity.authoredPosition);
      root.rotation.fromArray(entity.authoredRotation);
      root.updateWorldMatrix(true, true);
      this.collisions?.markDirty?.(entity.placement);
    }
    this.entities.clear();
    this.list.length = 0;
    this.active = false;
    this.graphSignature = '';
    this.graphNodes = [];
    this.graphEdges = [];
    this.resetThreat();
  }

  createEntity(placement, routes) {
    placement.monster = normalizeMonster(placement.monster, this.clipsFor(placement));
    const monster = placement.monster;
    const root = placement.root;
    prepareMonsterModel(root);
    root.updateWorldMatrix(true, true);

    const world = root.getWorldPosition(new THREE.Vector3());
    const box = new THREE.Box3().setFromObject(root);
    let height = box.isEmpty() ? 1.7 : box.max.y - box.min.y;
    if (!Number.isFinite(height) || height < 0.35) height = 1.7;
    height = THREE.MathUtils.clamp(height, 0.5, 4.5);

    const radius = THREE.MathUtils.clamp(monster.buffer, 0.15, height * 0.45);
    const halfHeight = Math.max(0.12, height / 2 - radius);
    const faceRadians = THREE.MathUtils.degToRad(monster.faceOffset ?? 0);
    const animator = new MonsterAnimator(placement, this.animations, monster, faceRadians);
    // Feet of the pose it actually walks in (skinned), not of the bind pose.
    const feetY = animator.measureFeetY() ?? (box.isEmpty() ? world.y : box.min.y);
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
    const points = routes.routeFor(placement.id).map((checkpoint) => this.worldPosition(checkpoint));
    const route = { points, index: 0, dir: 1, waitLeft: 0, kind: routes.kindFor(placement.id) };
    route.index = this.nearestRouteIndex(route, world);

    return {
      placement,
      monster,
      character,
      animator,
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
      repathIn: Math.random() * PATROL_REPATH,
      pathGoal: new THREE.Vector3(Infinity, 0, 0),
      goal: new THREE.Vector3(),
      steer: new THREE.Vector3(),
      lastSeen: new THREE.Vector3(),
      hasLastSeen: false,
      lostFor: 0,
      route,
      slot: this.list.length % 2 === 0 ? 1 : -1,
      avoidSide: 1,
      stuckFor: 0,
      detour: 0,
      seen: false,
      visionIn: Math.random() * VISION_INTERVAL,
      groundSpeed: 0,
      caught: false,
      catchNotified: false,
      distance: Infinity,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Threat (read by audio / post-processing)                            */
  /* ------------------------------------------------------------------ */

  resetThreat() {
    this.threat.nearestDistance = Infinity;
    this.threat.chasing = false;
    this.threat.fear = 0;
  }

  updateThreat(dt) {
    let nearest = Infinity;
    let chasing = false;
    let target = 0;
    for (const entity of this.list) {
      nearest = Math.min(nearest, entity.distance);
      const close = THREE.MathUtils.clamp(1 - entity.distance / (entity.monster.viewDistance * 1.5), 0, 1);
      let fear = 0.5 * close * close;
      if (entity.state === 'chase') {
        chasing = true;
        fear = 0.55 + 0.45 * close;
      } else if (entity.state === 'search') {
        fear = 0.25 + 0.35 * close;
      }
      target = Math.max(target, fear);
    }
    const threat = this.threat;
    threat.nearestDistance = nearest;
    threat.chasing = chasing;
    const rate = target > threat.fear ? 3 : 0.7;
    threat.fear = THREE.MathUtils.clamp(threat.fear + (target - threat.fear) * (1 - Math.exp(-rate * dt)), 0, 1);
  }

  /* ------------------------------------------------------------------ */
  /* Pipeline stages                                                     */
  /* ------------------------------------------------------------------ */

  readPlayer() {
    const body = this.player?.body;
    this.hasPlayer = Boolean(body);
    if (!body) return;
    const translation = body.translation();
    this.player3.set(translation.x, translation.y, translation.z);
  }

  step(entity, dt) {
    const player = this.hasPlayer ? this.player3 : null;

    entity.visionIn -= dt;
    if (entity.visionIn <= 0) {
      entity.seen = player ? this.canSee(entity, player) : false;
      entity.visionIn = VISION_INTERVAL;
    }
    this.updateState(entity, player, dt);

    entity.distance = player ? horizontalDistance(entity.position, player) : Infinity;
    const chasing = entity.state === 'chase';
    entity.caught = Boolean(chasing && player && entity.distance <= entity.radius + 0.9);
    if (entity.caught && !entity.catchNotified) {
      entity.catchNotified = true;
      this.onCatch?.(entity.placement);
    } else if (!entity.caught) {
      entity.catchNotified = false;
    }

    const target = this.targetFor(entity, player, dt);
    this.plan(entity, target, dt);

    let steer = null;
    if (!entity.caught && target) steer = this.followPath(entity, target);
    const moving = Boolean(steer);
    let speed = 0;
    if (steer && entity.detour > 0) {
      entity.detour -= dt;
      steer.applyAxisAngle(_up, entity.avoidSide * 1.2);
    }

    if (moving) {
      this.turnToward(entity, steer, dt);
      steer = this.avoidWalls(entity, steer);
      steer = this.separate(entity, steer);
      speed = (chasing ? entity.monster.chaseSpeed : entity.monster.speed) * Math.min(1, steer.length());
    } else if (entity.caught && player) {
      // Stop and face the player while it stands over them.
      const toPlayer = _flat.set(player.x - entity.position.x, 0, player.z - entity.position.z);
      if (toPlayer.lengthSq() > 1e-4) this.turnToward(entity, toPlayer.normalize(), dt);
    }

    this.move(entity, steer, speed, dt);
    this.watchProgress(entity, speed, dt);
    this.applyPose(entity);
    entity.animator.update(dt, { moving, speed: entity.groundSpeed, chasing, caught: entity.caught });
  }

  /**
   * Wall probes are rays, which thin geometry (shelf boards, ledges) can slip
   * through. When the capsule keeps pushing without moving, sidestep for a
   * moment, re-plan, and on patrol give up on a checkpoint that cannot be reached.
   */
  watchProgress(entity, speed, dt) {
    if (speed > 0.4 && entity.groundSpeed < speed * 0.2) entity.stuckFor += dt;
    else entity.stuckFor = Math.max(0, entity.stuckFor - dt * 2);
    if (entity.stuckFor < STUCK_SECONDS) return;
    entity.stuckFor = 0;
    entity.detour = DETOUR_SECONDS;
    entity.avoidSide = -entity.avoidSide;
    entity.repathIn = 0;
    if (entity.state === 'patrol') this.advanceRoute(entity);
  }

  /** patrol -> chase -> search -> patrol, firing the chase hooks on the edges. */
  updateState(entity, player, dt) {
    const before = entity.state;
    if (entity.seen && player) {
      entity.state = 'chase';
      entity.lostFor = 0;
    } else if (entity.state === 'chase') {
      entity.state = 'search';
      entity.lostFor = 0;
    } else if (entity.state === 'search') {
      entity.lostFor += dt;
      if (entity.lostFor > SEARCH_TIMEOUT) {
        entity.state = 'patrol';
        this.returnToRoute(entity);
      }
    }
    if (entity.state === 'chase' && player) {
      entity.lastSeen.copy(player);
      entity.hasLastSeen = true;
    }
    if (before !== 'chase' && entity.state === 'chase') this.onChaseStart?.(entity.placement);
    else if (before === 'chase' && entity.state !== 'chase') this.onChaseEnd?.(entity.placement);
  }

  targetFor(entity, player, dt) {
    if (entity.state === 'chase') return this.chaseGoal(entity, player);
    if (entity.state === 'search') {
      if (!entity.hasLastSeen) return null;
      // Reached the last known spot: stand and look around until the search times out.
      return horizontalDistance(entity.position, entity.lastSeen) <= entity.radius + 0.4 ? null : entity.lastSeen;
    }
    return this.nextCheckpoint(entity, dt);
  }

  /** Chasers approach from slightly different sides so they do not queue in one cell. */
  chaseGoal(entity, player) {
    if (this.list.length < 2) return player;
    const dx = player.x - entity.position.x;
    const dz = player.z - entity.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 2.2 || distance > 9) return player;
    const spread = entity.slot * CHASE_SLOT_OFFSET * Math.min(1, (distance - 2.2) / 3);
    return entity.goal.set(player.x - (dz / distance) * spread, player.y, player.z + (dx / distance) * spread);
  }

  /* --- Route ---------------------------------------------------------- */

  nearestRouteIndex(route, position) {
    let best = 0;
    let bestDistance = Infinity;
    route.points.forEach((point, index) => {
      const distance = horizontalDistance(point, position);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }

  /** After losing the player: rejoin the closest checkpoint of this monster's own route. */
  returnToRoute(entity) {
    const route = entity.route;
    route.index = this.nearestRouteIndex(route, entity.position);
    route.dir = 1;
    route.waitLeft = 0;
  }

  /** Steps the route cursor: wraps around (loop) or reverses at the ends (ping-pong). */
  advanceRoute(entity) {
    const route = entity.route;
    const count = route.points.length;
    if (count < 2) return;
    if (entity.monster.routeMode === 'pingpong') {
      route.index += route.dir;
      if (route.index >= count || route.index < 0) {
        route.dir = -route.dir;
        route.index += 2 * route.dir;
      }
    } else {
      route.index = (route.index + 1) % count;
    }
  }

  nextCheckpoint(entity, dt) {
    const route = entity.route;
    if (!route.points.length) return null;
    if (route.waitLeft > 0) {
      route.waitLeft -= dt;
      return null;
    }
    route.index = Math.min(route.index, route.points.length - 1);
    // Arrive close to the marker itself, not the width of its ring, so the
    // monster visibly walks over each checkpoint before turning for the next.
    if (horizontalDistance(entity.position, route.points[route.index]) <= entity.radius + 0.15) {
      route.waitLeft = entity.monster.waitTime;
      this.advanceRoute(entity);
      if (route.waitLeft > 0) return null;
    }
    return route.points[route.index];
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
    // Searching the graph is the costly part: spread it across frames.
    if (this.planBudget <= 0 && entity.path.length) return;
    this.planBudget -= 1;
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
    return !this.blocked(eye, _line, length, entity.character?.collider ?? null);
  }

  clearLine(from, to, length, exclude) {
    if (length <= 1e-4) return true;
    _line.copy(to).sub(from).multiplyScalar(1 / length);
    return !this.blocked(from, _line, length, exclude);
  }

  /** Rays only see level geometry and props, never the player or other monsters. */
  blocked(origin, direction, distance, exclude) {
    if (!this.collisions?.raycast || distance <= 0.01) return false;
    const hit = this.collisions.raycast(origin, direction, distance, exclude, COLLISION_GROUPS.monster);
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
   * Returns the entity's own steer vector (length < 1 means "creeping").
   */
  avoidWalls(entity, steer) {
    const out = entity.steer.copy(steer).setY(0);
    if (out.lengthSq() < 1e-6) return out.set(0, 0, 0);
    out.normalize();
    const origin = _origin.set(entity.position.x, entity.position.y, entity.position.z);
    const probe = entity.radius * 2 + 1.1;
    const exclude = entity.character?.collider ?? null;
    if (!this.blocked(origin, out, probe, exclude)) return out;

    const angle = THREE.MathUtils.degToRad(40);
    const leftDir = _probe.copy(out).applyAxisAngle(_up, angle);
    const leftFree = !this.blocked(origin, leftDir, probe, exclude);
    const rightDir = _push.copy(out).applyAxisAngle(_up, -angle);
    const rightFree = !this.blocked(origin, rightDir, probe, exclude);
    if (leftFree && (!rightFree || entity.avoidSide >= 0)) {
      entity.avoidSide = 1;
      return out.copy(leftDir);
    }
    if (rightFree) {
      entity.avoidSide = -1;
      return out.copy(rightDir);
    }
    // Boxed in on every probe: creep forward so the controller slides along.
    return out.multiplyScalar(0.35);
  }

  /** Pushes the heading away from monsters that are too close (never stacks bodies). */
  separate(entity, steer) {
    _push.set(0, 0, 0);
    for (const other of this.list) {
      if (other === entity) continue;
      const dx = entity.position.x - other.position.x;
      const dz = entity.position.z - other.position.z;
      const range = entity.radius + other.radius + SEPARATION_PADDING;
      const distance = Math.hypot(dx, dz);
      if (distance >= range) continue;
      const weight = (range - distance) / range;
      if (distance < 1e-3) {
        // Exactly on top of each other: split sideways, opposite for each.
        _push.x += entity.slot * weight;
      } else {
        _push.x += (dx / distance) * weight;
        _push.z += (dz / distance) * weight;
      }
    }
    if (_push.lengthSq() < 1e-6) return steer;
    const length = steer.length();
    steer.addScaledVector(_push, 1.6);
    if (steer.lengthSq() < 1e-6) return steer.set(0, 0, 0);
    return steer.normalize().multiplyScalar(Math.max(length, 0.5));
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

    // Real ground speed (smoothed) drives the clip cadence, so feet never slide.
    if (dt > 1e-4) {
      const measured = Math.hypot(movement.x, movement.z) / dt;
      entity.groundSpeed += (measured - entity.groundSpeed) * Math.min(1, dt * 8);
    }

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

  /* ------------------------------------------------------------------ */
  /* Editor preview                                                      */
  /* ------------------------------------------------------------------ */

  /**
   * The vision fan and the route overlay live in the editor only. The fan
   * follows the model while it is dragged and rebuilds its wedge whenever the
   * field of view changes, so the authored angle and distance are always visible
   * before play.
   */
  updatePreviews(dt = 0) {
    const playing = Boolean(this.isPlaying());
    this.overlay.update(this.placements, playing, dt);
    const alive = new Set();
    if (!playing) {
      for (const placement of this.monsterPlacements()) {
        if (!placement.root) continue;
        if (!this.prepared.has(placement.root)) {
          prepareMonsterModel(placement.root);
          this.prepared.add(placement.root);
        }
        if (placement.monster?.preview === false) continue;
        alive.add(placement);
        this.updatePreview(placement);
      }
    }
    for (const [placement, view] of [...this.views]) {
      if (alive.has(placement)) continue;
      this.disposeView(view);
      this.views.delete(placement);
    }
  }

  disposeView(view) {
    view.group.removeFromParent();
    view.mesh.geometry.dispose();
    view.mesh.material.dispose();
    view.outline.geometry.dispose();
    view.outline.material.dispose();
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
    for (const view of this.views.values()) this.disposeView(view);
    this.views.clear();
    this.overlay.dispose();
  }
}
