import * as THREE from 'three';
import { createScene } from '../scene/createScene.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { PlayerController } from '../player/PlayerController.js';
import { createHud } from '../ui/HUD.js';
import { GLTFAssetLoader } from '../assets/GLTFAssetLoader.js';
import { ASSET_CATALOG } from '../assets/sceneAssets.js';
import { WORLD_LAYOUT } from '../world/mapLayout.js';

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

    await this.loadWorld();
    this.resize();
    window.addEventListener('resize', this.onResize);
    this.callbacks.onReady?.();
  }

  async loadWorld() {
    if (WORLD_LAYOUT.length === 0) return;

    const assetLoader = new GLTFAssetLoader();

    for (const placement of WORLD_LAYOUT) {
      const assetDefinition = ASSET_CATALOG[placement.assetId];

      if (!assetDefinition) {
        console.error(`[World] Unknown asset "${placement.assetId}" for placement "${placement.id}". Add it to src/assets/sceneAssets.js.`);
        continue;
      }

      try {
        const asset = await assetLoader.load({
          ...assetDefinition,
          ...placement,
          id: placement.id,
        });
        this.sceneData.scene.add(asset.root);
        this.loadedAssets.push(asset);
        console.info(`[World] Placed "${placement.id}" using "${placement.assetId}"`);
      } catch (error) {
        console.error(`[World] Could not place "${placement.id}" from ${assetDefinition.url}`, error);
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
