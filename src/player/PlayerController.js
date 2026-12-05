import * as THREE from 'three';
import { settings, onSettingsChange } from '../settings/settings.js';

const MOVE_SPEED = 5.5;
const SPRINT_MULTIPLIER = 1.8;
const SPEED_SMOOTHING = 14;
const EYE_HEIGHT = 0.55;
const GROUND_STICK_SPEED = 2.5;
/** Radians per mouse pixel at sensitivity 1; the user's setting scales it. */
const LOOK_SENSITIVITY = 0.002;
/**
 * Pointer lock normally reports a handful of pixels per event. Browsers can
 * deliver one enormous delta when the OS cursor is re-centred (window focus
 * change, pointer-lock re-acquire, or a frame hitch while the physics engine
 * generates contacts against a wall). Applying that spike at 0.002 rad/px
 * whips the camera around — often close to 180° — so it is capped to a delta
 * a real mouse can produce between two events.
 */
const MAX_LOOK_DELTA = 150;

/**
 * PLAYER CONTROLLER
 *
 * Movement is swept through Rapier's kinematic character controller instead of
 * teleporting the body and guessing ground contact from a Y threshold. That is
 * what makes every collider in the world matter: slopes, stairs, ledges,
 * imported meshes and dynamic props all shape the movement the same way.
 */
export class PlayerController {
  constructor(camera, physics, element, callbacks = {}) {
    this.camera = camera;
    this.physics = physics;
    this.element = element;
    this.callbacks = callbacks;

    const player = physics.createPlayer();
    this.body = player.body;
    this.collider = player.collider;
    this.controller = player.controller;
    this.gravity = Math.abs(physics.gravity?.y ?? 9.81);

    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.locked = false;
    this.enabled = true;
    this.moveSpeed = MOVE_SPEED;
    this.speed = 0;
    this.sprinting = false;
    /** Field of view the user picked; triggers may override it temporarily. */
    this.defaultFov = settings.get('fov');
    this.lookScale = settings.get('mouseSensitivity') * LOOK_SENSITIVITY;
    this.pitchDirection = settings.get('invertY') ? -1 : 1;
    this.applyFov(this.defaultFov, true);
    this.unsubscribeSettings = onSettingsChange((key, value) => {
      if (key === 'mouseSensitivity') this.lookScale = value * LOOK_SENSITIVITY;
      else if (key === 'invertY') this.pitchDirection = value ? -1 : 1;
      else if (key === 'fov') this.applyFov(value);
    });

    this.verticalVelocity = 0;
    this.grounded = false;
    /** The first event after acquiring pointer lock can carry a stale delta. */
    this.skipLookEvent = false;
    /** Distance walked since the last footstep, so steps follow real ground speed. */
    this.stepDistance = 0;

    this.onKeyDown = (event) => {
      if (!this.enabled) return;
      this.keys.add(event.code);
    };
    this.onKeyUp = (event) => this.keys.delete(event.code);
    this.onMouseMove = (event) => {
      if (!this.enabled || !this.locked) return;
      if (this.skipLookEvent) {
        this.skipLookEvent = false;
        return;
      }
      const dx = THREE.MathUtils.clamp(event.movementX || 0, -MAX_LOOK_DELTA, MAX_LOOK_DELTA);
      const dy = THREE.MathUtils.clamp(event.movementY || 0, -MAX_LOOK_DELTA, MAX_LOOK_DELTA);
      if (!dx && !dy) return;
      this.yaw -= dx * this.lookScale;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * this.lookScale * this.pitchDirection, -1.35, 1.35);
    };
    this.onPointerLock = () => {
      this.locked = document.pointerLockElement === this.element;
      this.skipLookEvent = this.locked;
      if (this.locked) this.callbacks.onLock?.();
      else this.callbacks.onUnlock?.();
    };
    this.onClick = () => {
      if (this.enabled && !this.locked) this.element.requestPointerLock();
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLock);
    this.element.addEventListener('click', this.onClick);
    this.syncCamera();
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.keys.clear();
    if (!enabled) {
      this.speed = 0;
      this.sprinting = false;
      this.verticalVelocity = 0;
      // Stop the kinematic sweep where it is instead of leaving a queued move.
      const position = this.body.translation();
      this.body.setNextKinematicTranslation(position);
    }
    if (!enabled && document.pointerLockElement === this.element) {
      document.exitPointerLock();
    }
  }

  update(delta) {
    if (!this.enabled) return;
    const dt = Math.min(Math.max(delta, 0), 0.1);

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const direction = new THREE.Vector3();
    if (this.keys.has('KeyW')) direction.add(forward);
    if (this.keys.has('KeyS')) direction.sub(forward);
    if (this.keys.has('KeyD')) direction.add(right);
    if (this.keys.has('KeyA')) direction.sub(right);
    if (direction.lengthSq() > 0) direction.normalize();

    // Sprinting is a held multiplier on the authored move speed, eased in and
    // out so starting or stopping never snaps the camera.
    const moving = direction.lengthSq() > 0;
    const wantsSprint = moving && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
    const targetSpeed = this.moveSpeed * (wantsSprint ? SPRINT_MULTIPLIER : 1);
    this.speed = THREE.MathUtils.damp(this.speed, targetSpeed, SPEED_SMOOTHING, dt);
    this.sprinting = wantsSprint && this.speed > this.moveSpeed + 0.01;

    if (this.grounded) {
      // A small downward bias keeps the capsule glued to slopes and steps.
      this.verticalVelocity = -GROUND_STICK_SPEED;
    } else {
      this.verticalVelocity -= this.gravity * dt;
    }

    const desired = {
      x: direction.x * this.speed * dt,
      y: this.verticalVelocity * dt,
      z: direction.z * this.speed * dt,
    };

    this.controller.computeColliderMovement(this.collider, desired);
    const movement = this.controller.computedMovement();
    const position = this.body.translation();
    this.body.setNextKinematicTranslation({
      x: position.x + movement.x,
      y: position.y + movement.y,
      z: position.z + movement.z,
    });

    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.verticalVelocity < 0) {
      this.verticalVelocity = -GROUND_STICK_SPEED;
    }

    // Footsteps are paced by distance covered, not by a timer, so they stop
    // when the player stops and speed up when sprinting.
    if (this.grounded && moving && this.speed > 0.2) {
      this.stepDistance += this.speed * dt;
      if (this.stepDistance >= (this.sprinting ? 2.6 : 1.9)) {
        this.stepDistance = 0;
        this.callbacks.onStep?.(this.sprinting);
      }
    }
  }

  /** A teleport trigger drops the body at an entry point and clears fall speed. */
  teleportTo(position) {
    if (!this.body) return;
    const target = { x: position.x, y: position.y + 0.05, z: position.z };
    this.verticalVelocity = 0;
    this.speed = 0;
    this.body.setTranslation(target, true);
    this.body.setNextKinematicTranslation(target);
    this.syncCamera();
  }

  /** Trigger VALUE mode drives these during play; restarting play restores them. */
  setMoveSpeed(value) {
    this.moveSpeed = Math.max(0, Number(value) || 0);
  }

  resetStats() {
    this.moveSpeed = MOVE_SPEED;
    this.speed = 0;
    this.sprinting = false;
    this.applyFov(this.defaultFov, true);
  }

  /**
   * Sets the base field of view. A trigger-driven override (camera.fov differs
   * from the old base) is left alone unless `force` is set.
   */
  applyFov(fov, force = false) {
    const overridden = Math.abs(this.camera.fov - this.defaultFov) > 0.01;
    this.defaultFov = fov;
    if (overridden && !force) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  syncCamera() {
    if (!this.enabled) return;
    const position = this.body.translation();
    this.camera.position.set(position.x, position.y + EYE_HEIGHT, position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  dispose() {
    this.unsubscribeSettings?.();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLock);
    this.element.removeEventListener('click', this.onClick);
  }
}
