import * as THREE from 'three';
import { createScene } from '../scene/createScene.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { PlayerController } from '../player/PlayerController.js';
import { createHud } from '../ui/HUD.js';
import { GLTFAssetLoader } from '../assets/GLTFAssetLoader.js';
import { SCENE_ASSETS } from '../assets/sceneAssets.js';

export class Game {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.clock = new THREE.Clock();
    this.running = false;
    this.loadedAssets = [];
    this.onResize = () => this.resize();
  }

  async init() {
    this.sceneData = createScene(this.container);
    this.physics = await PhysicsWorld.create();
    this.player = new PlayerController(this.sceneData.camera, this.physics, this.container, this.callbacks);
    this.hud = createHud();

    await this.loadSceneAssets();
    this.resize();
    window.addEventListener('resize', this.onResize);
    this.callbacks.onReady?.();
  }

  async loadSceneAssets() {
    if (SCENE_ASSETS.length === 0) return;

    const assetLoader = new GLTFAssetLoader();

    for (const definition of SCENE_ASSETS) {
      try {
        const asset = await assetLoader.load(definition);
        this.sceneData.scene.add(asset.root);
        this.loadedAssets.push(asset);
        console.info(`[Assets] Loaded "${asset.id}" from ${definition.url}`);
      } catch (error) {
        console.error(`[Assets] Could not load "${definition.id}" from ${definition.url}`, error);
      }
    }
  }

  start() {
    this.running = true;
    this.rendererLoop();
  }

  rendererLoop = () => {
    if (!this.running) return;
    requestAnimationFrame(this.rendererLoop);
    const delta = Math.min(this.clock.getDelta(), 1 / 20);
    this.player.update(delta);
    this.physics.step(delta);
    this.player.syncCamera();
    this.sceneData.renderer.render(this.sceneData.scene, this.sceneData.camera);
  };

  resize() {
    if (!this.sceneData) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.sceneData.camera.aspect = width / height;
    this.sceneData.camera.updateProjectionMatrix();
    this.sceneData.renderer.setSize(width, height);
    this.sceneData.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  }

  dispose() {
    this.running = false;
    window.removeEventListener('resize', this.onResize);
    this.player?.dispose();
    this.sceneData?.renderer.dispose();
  }
}
