import * as THREE from 'three';

const MOVE_SPEED = 5.5;
const JUMP_SPEED = 5.2;
const EYE_HEIGHT = 0.55;
const GROUND_STICK_SPEED = 2.5;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER_TIME = 0.14;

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
    this.jumpSpeed = JUMP_SPEED;
    this.defaultFov = camera.fov;

    this.verticalVelocity = 0;
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;

    this.onKeyDown = (event) => {
      if (!this.enabled) return;
      this.keys.add(event.code);
      if (event.code === 'Space') {
        event.preventDefault();
        this.jumpBuffer = JUMP_BUFFER_TIME;
      }
    };
    this.onKeyUp = (event) => this.keys.delete(event.code);
    this.onMouseMove = (event) => {
      if (!this.enabled || !this.locked) return;
      this.yaw -= event.movementX * 0.002;
      this.pitch -= event.movementY * 0.002;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.35, 1.35);
    };
    this.onPointerLock = () => {
      this.locked = document.pointerLockElement === this.element;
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
    this.jumpBuffer = 0;
    if (!enabled) {
      this.coyote = 0;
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

    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? COYOTE_TIME : Math.max(0, this.coyote - dt);

    const wantsJump = this.jumpBuffer > 0 && (this.grounded || this.coyote > 0);
    if (wantsJump) {
      this.verticalVelocity = this.jumpSpeed;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
    } else if (this.grounded) {
      // A small downward bias keeps the capsule glued to slopes and steps.
      this.verticalVelocity = -GROUND_STICK_SPEED;
    } else {
      this.verticalVelocity -= this.gravity * dt;
    }

    const desired = {
      x: direction.x * this.moveSpeed * dt,
      y: this.verticalVelocity * dt,
      z: direction.z * this.moveSpeed * dt,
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
    if (this.grounded) {
      if (this.verticalVelocity < 0) this.verticalVelocity = -GROUND_STICK_SPEED;
    } else if (this.verticalVelocity > 0 && movement.y < desired.y * 0.5) {
      // Head hit a ceiling: stop rising instead of hanging under it.
      this.verticalVelocity = 0;
    }
  }

  /** Trigger VALUE mode drives these during play; restarting play restores them. */
  setMoveSpeed(value) {
    this.moveSpeed = Math.max(0, Number(value) || 0);
  }

  setJumpPower(value) {
    this.jumpSpeed = Math.max(0, Number(value) || 0);
  }

  resetStats() {
    this.moveSpeed = MOVE_SPEED;
    this.jumpSpeed = JUMP_SPEED;
    if (this.camera && Number.isFinite(this.defaultFov)) {
      this.camera.fov = this.defaultFov;
      this.camera.updateProjectionMatrix();
    }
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
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLock);
    this.element.removeEventListener('click', this.onClick);
  }
}
