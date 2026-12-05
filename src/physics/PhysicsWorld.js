import RAPIER from '@dimforge/rapier3d-compat';
import { COLLISION_GROUPS } from './collisionLayers.js';

const FIXED_STEP = 1 / 60;
const MAX_STEP = 1 / 30;
const MIN_STEP = 1 / 240;

const PLAYER_RADIUS = 0.35;
const PLAYER_HALF_HEIGHT = 0.55;
const PLAYER_STEP_OFFSET = 0.02;

/**
 * PHYSICS WORLD
 *
 * One Rapier world with a fixed ground collider and a kinematic character
 * controller. Static level colliders are owned by CollisionSystem, so this
 * class stays focused on simulation, gravity and the player body.
 */
export class PhysicsWorld {
  static async create({ gravity = -9.81 } = {}) {
    await RAPIER.init();
    const physics = new PhysicsWorld(gravity);
    physics.createGround();
    return physics;
  }

  constructor(gravity = -9.81) {
    this.gravity = { x: 0, y: gravity, z: 0 };
    this.world = new RAPIER.World(this.gravity);
    this.world.timestep = FIXED_STEP;
  }

  /**
   * The visible ground is a 200 x 200 plane at y = 0. The collider is a thin
   * slab whose top face sits exactly at y = 0, so feet, props and raycasts all
   * agree with what the renderer draws.
   */
  createGround() {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.1, 100)
        .setTranslation(0, -0.1, 0)
        .setFriction(1)
        .setRestitution(0)
        .setCollisionGroups(COLLISION_GROUPS.world),
      body,
    );
    return body;
  }

  /**
   * Kinematic capsule + Rapier's character controller. The controller does the
   * actual sweeping: slopes, steps, ground snapping and pushing dynamic props.
   * Capsule: radius 0.35, half height 0.55 -> 1.8 m tall, centre 0.9 above feet.
   */
  createPlayer(options = {}) {
    return this.createCharacter(options);
  }

  /**
   * A kinematic capsule with its own character controller. The player and every
   * monster use this; the radius is what keeps them a safe distance from walls.
   */
  createCharacter({
    position = { x: 0, y: 1.1, z: 0 },
    radius = PLAYER_RADIUS,
    halfHeight = PLAYER_HALF_HEIGHT,
    groups = COLLISION_GROUPS.player,
    mass = 70,
    stepOffset = PLAYER_STEP_OFFSET,
  } = {}) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(position.x, position.y, position.z),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius)
        .setFriction(0)
        .setRestitution(0)
        .setCollisionGroups(groups),
      body,
    );

    const controller = this.world.createCharacterController(stepOffset);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setSlideEnabled(true);
    controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((38 * Math.PI) / 180);
    controller.enableAutostep(0.4, 0.2, true);
    controller.enableSnapToGround(0.4);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(mass);

    return { body, collider, controller };
  }

  /** Releases a character created by createCharacter (leaving play). */
  removeCharacter(character) {
    if (!character) return;
    try {
      character.controller?.free?.();
    } catch {
      // The controller was already released with the world.
    }
    if (character.body) this.world.removeRigidBody(character.body);
    character.body = null;
    character.collider = null;
    character.controller = null;
  }

  get playerHeight() {
    return PLAYER_HALF_HEIGHT + PLAYER_RADIUS;
  }

    /**
   * Rapier's query pipeline (rays, shape casts, character sweeps) is only
   * populated by a step. One zero-cost warm-up step makes collisions work on
   * the very first rendered frame instead of the second.
   */
  prepare() {
    this.world.step();
  }

  /**
   * Variable timestep clamped to a sane range. The character controller runs
   * against collider positions from the previous step, so keeping the step
   * close to the frame keeps movement responsive; clamping avoids tunnelling
   * after a tab stall.
   */
  step(delta) {
    this.world.timestep = Math.min(Math.max(delta, MIN_STEP), MAX_STEP);
    this.world.step();
    return this.world.timestep;
  }

  dispose() {
    this.world.free();
  }
}
