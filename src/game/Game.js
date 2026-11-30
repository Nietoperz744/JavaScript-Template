import * as THREE from 'three';
import { createScene } from '../scene/createScene.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { PlayerController } from '../player/PlayerController.js';
import { createHud } from '../ui/HUD.js';
import { GLTFAssetLoader } from '../assets/GLTFAssetLoader.js';
import { ASSET_CATALOG } from '../assets/sceneAssets.js';
import { WORLD_LAYOUT } from '../world/mapLayout.js';
import { WorldEditor, readSavedLayout, createPrimitiveObject } from '../world/WorldEditor.js';

export class Game {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.clock = new THREE.Clock();
    this.running = false;
    this.loadedAssets = [];
    this.worldPlacements = [];
    this.onResize = () => this.resize();
  }

  async init() {
    this.sceneData = createScene(this.container);
    this.physics = await PhysicsWorld.create();
    this.player = new PlayerController(this.sceneData.camera, this.physics, this.container, this.callbacks);
    this.hud = createHud();

    await this.loadWorld();
    this.editor = new WorldEditor({
      scene: this.sceneData.scene,
      camera: this.sceneData.camera,
      canvas: this.sceneData.renderer.domElement,
      player: this.player,
      placements: this.worldPlacements,
    });
    this.player.setEnabled(false);
    this.resize();
    window.addEventListener('resize', this.onResize);
    this.callbacks.onReady?.();
  }

  async loadWorld() {
    const layout = readSavedLayout(WORLD_LAYOUT);
    if (!layout.length) return;
    const assetLoader = new GLTFAssetLoader();

    for (const placementData of layout) {
      const assetDefinition = placementData.primitiveType ? null : ASSET_CATALOG[placementData.assetId];
      if (!placementData.primitiveType && !assetDefinition) {
        console.error(`[World] Unknown asset "${placementData.assetId}" for placement "${placementData.id}". Add it to src/assets/sceneAssets.js.`);
        continue;
      }

      try {
        const placement = {
          id: placementData.id,
          assetId: placementData.assetId,
          primitiveType: placementData.primitiveType ?? null,
          position: [...(placementData.position ?? [0, 0, 0])],
          rotation: [...(placementData.rotation ?? [0, 0, 0])],
          scale: [...(placementData.scale ?? [1, 1, 1])],
        };
        let asset;
        if (placementData.primitiveType) {
          placement.root = createPrimitiveObject(placementData.primitiveType);
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
        } else {
          asset = await assetLoader.load({ ...assetDefinition, ...placement, id: placement.id });
          placement.root = asset.root;
        }
        placement.root.userData.editorPlacement = placement;
        this.sceneData.scene.add(placement.root);
        this.worldPlacements.push(placement);
        if (asset) this.loadedAssets.push(asset);
        console.info(`[World] Placed "${placement.id}" using "${placement.assetId}"`);
      } catch (error) {
        console.error(`[World] Could not place "${placement.id}"`, error);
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
    this.editor?.update(delta);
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
    this.editor?.dispose();
    this.player?.dispose();
    this.sceneData?.renderer.dispose();
  }
}
