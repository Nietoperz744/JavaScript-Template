import * as THREE from 'three';
import { GLTFAssetLoader } from '../assets/GLTFAssetLoader.js';
import {
  MONSTER_MODEL, CAMERA_SHOT, MONSTER_SHOT, SET_SHOT, SHOT_COLORS, FLICKER, STILL_TIME,
} from './menuConfig.js';
import { createAisle, createDust } from './menuSet.js';
import { createMenuPost } from './menuPost.js';

const _head = new THREE.Vector3();
const _ndc = new THREE.Vector3();
const _target = new THREE.Vector3();

/** Smooth, cheap pseudo-noise in [-1, 1] from a few incommensurate sines. */
const wobble = (t, seed) => (
  Math.sin(t * 1.0 + seed) * 0.5 + Math.sin(t * 2.31 + seed * 1.7) * 0.3 + Math.sin(t * 4.07 + seed * 0.6) * 0.2
);

/**
 * The cinematic menu shot: the game's monster sprinting down a dark shelf aisle
 * straight at the lens, with a rim light, haze beams, dust, depth of field, grain
 * and a handheld camera. A dedicated lightweight renderer on its own canvas, so
 * it can be started, paused and fully disposed independently of the game.
 */
export class MenuScene {
  /** @param {HTMLElement} container element that receives the canvas */
  constructor(container) {
    this.container = container;
    this.time = 0;
    this.running = false;
    this.disposed = false;
    this.quality = 'high';
    this.nextFlash = 5;
    this.flashStart = -10;
    this.shift = CAMERA_SHOT.frameShift;
    this.lift = 0;
    this.fadeIn = 0;
    this.mixer = null;
    this.monster = null;
  }

  /** Builds the renderer, set, lights and post chain, then loads the monster. */
  async init({ quality = 'high' } = {}) {
    this.quality = quality;
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = quality === 'high';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(SHOT_COLORS.background, 1);
    this.renderer = renderer;
    this.canvas = renderer.domElement;
    this.canvas.className = 'menu-scene-canvas';
    this.container.appendChild(this.canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(SHOT_COLORS.background);
    scene.fog = new THREE.FogExp2(SHOT_COLORS.fog, 0.052);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(CAMERA_SHOT.fov, 16 / 9, 0.1, 80);

    this.aisle = createAisle();
    scene.add(this.aisle.root);
    this.dust = createDust(quality === 'high' ? 900 : 450);
    this.aisle.fx.add(this.dust.points);
    this.buildLights();

    this.post = createMenuPost(renderer, scene, this.camera, { quality, fxGroup: this.aisle.fx });
    this.resize();

    await this.loadMonster();
    this.update(0);
  }

  buildLights() {
    const { scene } = this;
    scene.add(new THREE.HemisphereLight(0x24364d, 0x0c0908, 0.28));

    // Hard rim light from behind and above the monster: the signature of the shot.
    const rim = new THREE.SpotLight(SHOT_COLORS.rim, SHOT_COLORS.rimStrength, 34, 0.42, 0.85, 1.6);
    rim.position.set(0.5, 3.0, -12.5);
    rim.target.position.set(MONSTER_SHOT.position[0], 1.0, MONSTER_SHOT.position[1]);
    rim.castShadow = this.quality === 'high';
    rim.shadow.mapSize.set(1024, 1024);
    rim.shadow.bias = -0.0004;
    rim.shadow.camera.near = 2;
    rim.shadow.camera.far = 22;
    scene.add(rim, rim.target);
    this.rim = rim;

    // Two grazing edge lights from behind the monster's shoulders: thin bright outlines on both sides.
    this.edgeLights = [[-1.6, SHOT_COLORS.warmFill, 0.6], [1.6, SHOT_COLORS.rim, 1]].map(([x, color, gain]) => {
      const edge = new THREE.SpotLight(color, SHOT_COLORS.edgeStrength * gain, 18, 0.5, 0.9, 1.5);
      edge.position.set(x, 2.3, MONSTER_SHOT.position[1] - 3.2);
      edge.target.position.set(MONSTER_SHOT.position[0], 1.2, MONSTER_SHOT.position[1]);
      scene.add(edge, edge.target);
      return edge;
    });

    // Warm low practical on the left shelf: separates the shadow side from the black.
    const warm = new THREE.PointLight(SHOT_COLORS.warmFill, SHOT_COLORS.warmFillStrength, 9, 1.8);
    warm.position.set(-1.45, 1.1, -6.2);
    scene.add(warm);
    this.warm = warm;

    // Cold front fill (very low) so the monster's face is not pure black.
    const fill = new THREE.SpotLight(0x5f7fa6, SHOT_COLORS.fillStrength, 18, 0.5, 1, 1.5);
    fill.position.set(1.6, 1.8, 3);
    fill.target.position.set(MONSTER_SHOT.position[0], 1.2, MONSTER_SHOT.position[1]);
    scene.add(fill, fill.target);
    this.fill = fill;

    // Two lamp lights that travel with the aisle segments passing the monster.
    this.lampLights = [1, 3].map(() => {
      const light = new THREE.PointLight(0xa8c8ff, 5, 7, 1.8);
      scene.add(light);
      return light;
    });
  }

  async loadMonster() {
    const loader = new GLTFAssetLoader();
    const asset = await loader.load({ id: 'menu-monster', url: MONSTER_MODEL.url });
    if (this.disposed) return;
    const root = new THREE.Group();
    const bounds = new THREE.Box3().setFromObject(asset.root);
    const fit = bounds.isEmpty() ? 1 : MONSTER_MODEL.height / (bounds.max.y - bounds.min.y);
    asset.root.scale.setScalar(fit);
    asset.root.rotation.y = MONSTER_MODEL.yaw;
    root.add(asset.root);
    root.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.frustumCulled = false;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => { if (material.map) material.map.anisotropy = 4; });
    });
    this.scene.add(root);
    this.monster = root;
    this.monsterHeight = MONSTER_MODEL.height;

    const clip = asset.animations.find((item) => item.name === MONSTER_MODEL.clip) ?? asset.animations[0];
    if (clip) {
      this.mixer = new THREE.AnimationMixer(asset.root);
      const action = this.mixer.clipAction(clip);
      action.timeScale = MONSTER_SHOT.clipSpeed;
      action.play();
      // Start mid-stride so the first frame already shows a dynamic pose.
      this.mixer.setTime(clip.duration * 0.15);
    }
  }

  /** Resizes the renderer and post chain to the container. */
  resize() {
    if (!this.renderer) return;
    const width = Math.max(2, this.container.clientWidth || window.innerWidth);
    const height = Math.max(2, this.container.clientHeight || window.innerHeight);
    const pixelRatio = this.quality === 'high' ? Math.min(window.devicePixelRatio, 1.5) : 1;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.frame(width / height);
    this.dust.update(this.time, height * pixelRatio * 0.55);
  }

  /**
   * Frames the shot for an aspect ratio: wide screens push the monster to the right of
   * the menu text; tall (phone) screens centre it and widen the lens so it still fits.
   */
  frame(aspect) {
    this.camera.aspect = aspect;
    this.camera.fov = CAMERA_SHOT.fov * Math.max(1, 1.3 / aspect) ** 0.55;
    const wide = aspect > 1.2;
    this.shift = wide ? CAMERA_SHOT.frameShift : 0.1;
    // On phones the text sits below the monster, so the aim point drops and the monster rides high.
    this.lift = wide ? 0 : CAMERA_SHOT.portraitLift;
    this.camera.updateProjectionMatrix();
  }

  /** Starts (or resumes) the animation loop. */
  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastTick = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min((now - this.lastTick) / 1000, 0.1);
      this.lastTick = now;
      this.update(dt);
      this.post.render();
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Pauses rendering (the GPU stays idle while the player is in the world). */
  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
  }

  /** Advances the shot by `dt` seconds. */
  update(dt) {
    this.time += dt;
    const t = this.time;
    this.fadeIn = Math.min(1, this.fadeIn + dt / 1.4);

    this.aisle.update(dt, t);
    this.dust.update(t);
    this.mixer?.update(dt);

    // Monster: surges towards the lens and falls back, like it is hunting.
    const lunge = Math.sin((t / MONSTER_SHOT.lungePeriod) * Math.PI * 2) * 0.5 + 0.5;
    if (this.monster) {
      this.monster.position.set(MONSTER_SHOT.position[0], 0, MONSTER_SHOT.position[1] + lunge * MONSTER_SHOT.lungeDistance);
    }
    const monsterZ = MONSTER_SHOT.position[1] + lunge * MONSTER_SHOT.lungeDistance;

    // Camera: slow dolly plus handheld shake.
    const dolly = (Math.sin((t / CAMERA_SHOT.dollyPeriod) * Math.PI * 2) * 0.5 + 0.5) * CAMERA_SHOT.dollyDistance;
    const s = CAMERA_SHOT.shakeSpeed;
    const [px, py, pz] = CAMERA_SHOT.position;
    this.camera.position.set(
      px + wobble(t * s, 1.3) * CAMERA_SHOT.shakePosition,
      py + wobble(t * s * 1.2, 7.1) * CAMERA_SHOT.shakePosition,
      pz - dolly,
    );
    const [tx, ty, tz] = CAMERA_SHOT.target;
    _target.set(tx - this.shift, ty - this.lift + wobble(t * s * 0.8, 3.3) * 0.02, tz);
    this.camera.lookAt(_target);
    this.camera.rotateZ(wobble(t * s * 0.9, 5.2) * CAMERA_SHOT.shakeRoll);
    this.camera.updateMatrixWorld();

    this.updateLights(t, monsterZ);

    // Lightning-like flash with a double pulse.
    if (t > this.nextFlash) {
      this.flashStart = t;
      const [min, max] = FLICKER.flashEvery;
      this.nextFlash = t + min + Math.random() * (max - min);
    }
    const f = (t - this.flashStart) / FLICKER.flashDuration;
    const flash = f >= 0 && f < 1 ? Math.max(0, Math.sin(f * Math.PI * 3.0)) * (1 - f) : 0;
    this.rim.intensity = SHOT_COLORS.rimStrength * (1 + flash * FLICKER.flashStrength * 0.5);

    // Where the radial blur converges: the monster's head on screen.
    _head.set(MONSTER_SHOT.position[0], this.monsterHeight ? this.monsterHeight * 0.75 : 1.5, monsterZ);
    const focus = this.camera.position.distanceTo(_head);
    _ndc.copy(_head).project(this.camera);
    this.post.update({
      time: t,
      focus,
      center: new THREE.Vector2(_ndc.x * 0.5 + 0.5, _ndc.y * 0.5 + 0.5),
      flash: flash * 0.35,
      fade: this.fadeIn,
    });
  }

  updateLights(t, monsterZ) {
    const { segments } = this.aisle;
    this.lampLights.forEach((light, i) => {
      const segment = segments[1 + i * 2];
      light.position.set(0, SET_SHOT.ceilingHeight - 0.4, segment.group.position.z);
      light.intensity = 5 * this.aisle.lampLevel(segment.index, t);
    });
    this.warm.intensity = SHOT_COLORS.warmFillStrength * (0.8 + 0.2 * Math.sin(t * 3.1) * Math.sin(t * 1.3 + 2));
    this.fill.target.position.z = monsterZ;
    this.edgeLights.forEach((edge) => { edge.target.position.z = monsterZ; edge.position.z = monsterZ - 3.2; });
    this.rim.target.position.z = monsterZ;
  }

  /**
   * Renders one frame at a fixed moment of the loop at an arbitrary resolution
   * and returns it as a Blob. Used to bake the menu's first-paint still.
   * @param {{ width: number, height: number, type?: string, quality?: number, time?: number, shift?: number }} options
   */
  async renderStill({ width, height, type = 'image/png', quality = 0.92, time = STILL_TIME }) {
    const wasRunning = this.running;
    this.stop();
    const previous = { time: this.time, fade: this.fadeIn, ratio: this.renderer.getPixelRatio() };
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.frame(width / height);
    this.fadeIn = 1;
    // Step the loop in small increments so the lamp flicker, dust and clip land on `time`.
    this.time = 0;
    this.nextFlash = 999;
    while (this.time < time) this.update(Math.min(1 / 30, time - this.time));
    this.dust.update(this.time, height * 0.55);
    this.update(0);
    this.post.render();
    const blob = await new Promise((resolve) => this.canvas.toBlob(resolve, type, quality));
    this.time = previous.time;
    this.fadeIn = previous.fade;
    this.nextFlash = this.time + 5;
    this.renderer.setPixelRatio(previous.ratio);
    this.resize();
    if (wasRunning) this.start();
    return blob;
  }

  /** Frees every GPU resource and removes the canvas. */
  dispose() {
    this.disposed = true;
    this.stop();
    this.mixer?.stopAllAction();
    this.aisle?.dispose();
    this.dust?.dispose();
    this.monster?.traverse((object) => {
      object.geometry?.dispose?.();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        if (!material) return;
        Object.values(material).forEach((value) => value?.isTexture && value.dispose());
        material.dispose();
      });
    });
    this.post?.dispose();
    this.rim?.shadow?.map?.dispose();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss?.();
    this.canvas?.remove();
  }
}
