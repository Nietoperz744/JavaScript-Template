import * as THREE from 'three';

const MOVE_SPEED = 5.5;
const JUMP_SPEED = 5.2;
const EYE_HEIGHT = 0.55;

export class PlayerController {
  constructor(camera, physics, element, callbacks = {}) {
    this.camera = camera;
    this.physics = physics;
    this.element = element;
    this.callbacks = callbacks;
    this.body = physics.createPlayer().body;
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.locked = false;
    this.enabled = true;
    this.jumpQueued = false;
    this.moveSpeed = MOVE_SPEED;
    this.jumpSpeed = JUMP_SPEED;
    this.defaultFov = camera.fov;

    this.onKeyDown = (event) => {
      if (!this.enabled) return;
      this.keys.add(event.code);
      if (event.code === 'Space') {
        event.preventDefault();
        this.jumpQueued = true;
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
    this.jumpQueued = false;
    if (!enabled) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    if (!enabled && document.pointerLockElement === this.element) {
      document.exitPointerLock();
    }
  }

  update() {
    if (!this.enabled) return;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const direction = new THREE.Vector3();
    if (this.keys.has('KeyW')) direction.add(forward);
    if (this.keys.has('KeyS')) direction.sub(forward);
    if (this.keys.has('KeyD')) direction.add(right);
    if (this.keys.has('KeyA')) direction.sub(right);
    if (direction.lengthSq() > 0) direction.normalize();

    const velocity = this.body.linvel();
    this.body.setLinvel({
      x: direction.x * this.moveSpeed,
      y: velocity.y,
      z: direction.z * this.moveSpeed,
    }, true);

    if (this.jumpQueued) {
      const position = this.body.translation();
      if (position.y < 1.18) {
        this.body.setLinvel({ x: velocity.x, y: this.jumpSpeed, z: velocity.z }, true);
      }
      this.jumpQueued = false;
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
