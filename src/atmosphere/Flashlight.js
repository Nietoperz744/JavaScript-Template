import * as THREE from 'three';

/**
 * PLAYER FLASHLIGHT
 *
 * A SpotLight that follows the camera with a little weight: its aim lags behind
 * fast turns, it bobs while walking, and its beam carries a soft cookie texture.
 * Near a monster the battery "glitches" (stutters out for a moment).
 *
 * The light is never hidden or removed: switching it off only drops the intensity
 * to zero, so Three.js keeps the same shader light count (no material recompiles).
 * Shadows are limited to the beam's range, so only nearby objects are rendered
 * into the shadow map.
 */

/** Tunables. */
export const FLASHLIGHT = Object.freeze({
  color: 0xfff0d2,
  intensity: 70,
  range: 24,
  /** Beam half-angle in radians and penumbra softness. */
  angle: 0.5,
  penumbra: 0.65,
  decay: 1.7,
  /** Offset from the eye: right, down, forward (metres). */
  offset: new THREE.Vector3(0.2, -0.17, 0.12),
  /** Higher = the beam follows the view faster (per second). */
  aimStiffness: 11,
  bobAmount: 0.012,
  /** Fear above this value starts the battery glitches. */
  glitchFear: 0.3,
});

/** Soft, slightly irregular beam mask: bright core, dim rim, faint streaks. */
function createCookie() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.35, '#e6e6e6');
  gradient.addColorStop(0.7, '#8c8c8c');
  gradient.addColorStop(1, '#000000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  // Smudges on the lens: faint dark blotches so the beam is never a perfect disc.
  ctx.globalCompositeOperation = 'multiply';
  for (let index = 0; index < 22; index += 1) {
    const x = size * (0.2 + Math.random() * 0.6);
    const y = size * (0.2 + Math.random() * 0.6);
    const radius = size * (0.05 + Math.random() * 0.12);
    const blot = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const shade = 215 + Math.floor(Math.random() * 30);
    blot.addColorStop(0, `rgb(${shade},${shade},${shade})`);
    blot.addColorStop(1, 'rgb(255,255,255)');
    ctx.fillStyle = blot;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Flashlight {
  /**
   * @param {object} options
   * @param {THREE.Scene} options.scene
   * @param {THREE.PerspectiveCamera} options.camera
   */
  constructor({ scene, camera }) {
    this.scene = scene;
    this.camera = camera;
    this.on = true;
    this.active = false;
    this.glitch = 0;
    this.glitchTimer = 0;
    this.drain = 0;
    this.drainTimer = 40 + Math.random() * 40;
    this.level = 0;
    this.bobPhase = 0;
    this.shadowsOn = null;

    this.cookie = createCookie();
    const light = new THREE.SpotLight(
      FLASHLIGHT.color, 0, FLASHLIGHT.range, FLASHLIGHT.angle, FLASHLIGHT.penumbra, FLASHLIGHT.decay,
    );
    light.name = 'Flashlight';
    light.map = this.cookie;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.near = 0.2;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.02;
    light.shadow.radius = 2;
    light.castShadow = false;
    scene.add(light, light.target);
    this.light = light;

    this.aim = new THREE.Quaternion().copy(camera.quaternion);
    this.eye = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.offset = new THREE.Vector3();
  }

  /** Flips the torch. Returns the new state. */
  toggle() {
    this.on = !this.on;
    return this.on;
  }

  /** Shadows on/off (quality tier). Changing it recompiles lit materials once. */
  setShadows(enabled) {
    if (enabled === this.shadowsOn) return;
    this.shadowsOn = enabled;
    this.light.castShadow = enabled;
  }

  /** Called when play starts or stops; the beam is dark while editing. */
  setActive(active) {
    this.active = active;
    if (active) this.aim.copy(this.camera.quaternion);
  }

  /**
   * @param {number} dt
   * @param {{ fear: number, speed: number }} state
   * @returns {number} current output 0..1 (for dust / shafts to follow the beam)
   */
  update(dt, { fear = 0, speed = 0 } = {}) {
    const light = this.light;
    if (!this.active) {
      light.intensity = 0;
      light.shadow.autoUpdate = false;
      this.level = 0;
      return 0;
    }
    light.shadow.autoUpdate = true;

    // Battery behaviour: stutter near monsters, rare slow dips otherwise.
    this.glitchTimer -= dt;
    if (this.glitchTimer <= 0) {
      const scared = Math.max(0, fear - FLASHLIGHT.glitchFear) / (1 - FLASHLIGHT.glitchFear);
      if (Math.random() < scared * 0.55) {
        this.glitch = 0.03 + Math.random() * 0.35;
        this.glitchTimer = 0.04 + Math.random() * 0.12;
      } else {
        this.glitch = 1;
        this.glitchTimer = 0.1 + Math.random() * (1.2 - scared);
      }
    }
    this.drainTimer -= dt;
    if (this.drainTimer <= 0) {
      this.drain = 1;
      this.drainTimer = 45 + Math.random() * 60;
    }
    this.drain = Math.max(0, this.drain - dt * 0.4);
    const dip = 1 - 0.5 * Math.sin(Math.PI * Math.min(1, this.drain));
    const flickerLevel = this.glitch < 1 ? this.glitch : 1;
    const target = this.on ? flickerLevel * dip : 0;
    this.level += (target - this.level) * Math.min(1, dt * (target < this.level ? 40 : 14));
    light.intensity = FLASHLIGHT.intensity * this.level;

    // Aim lags behind the view; position follows the eye with a walking bob.
    this.aim.slerp(this.camera.quaternion, 1 - Math.exp(-FLASHLIGHT.aimStiffness * dt));
    this.bobPhase += dt * (3 + speed * 1.6);
    const bob = Math.min(1, speed / 5) * FLASHLIGHT.bobAmount;
    this.offset.copy(FLASHLIGHT.offset);
    this.offset.y += Math.sin(this.bobPhase * 2) * bob;
    this.offset.x += Math.cos(this.bobPhase) * bob * 0.6;
    this.offset.applyQuaternion(this.camera.quaternion);
    this.eye.copy(this.camera.position).add(this.offset);
    light.position.copy(this.eye);
    this.forward.set(0, 0, -1).applyQuaternion(this.aim);
    light.target.position.copy(this.eye).addScaledVector(this.forward, 10);
    return this.level;
  }

  dispose() {
    this.scene.remove(this.light, this.light.target);
    this.light.dispose?.();
    this.cookie.dispose();
  }
}
