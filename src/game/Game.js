import * as THREE from 'three';
import { createScene } from '../scene/createScene.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { CollisionSystem } from '../physics/CollisionSystem.js';
import { PlayerController } from '../player/PlayerController.js';
import { InteractionSystem } from '../player/InteractionSystem.js';
import { createHud } from '../ui/HUD.js';
import { GLTFAssetLoader } from '../assets/GLTFAssetLoader.js';
import { AssetLibrary } from '../assets/AssetLibrary.js';
import { configureTextureQuality } from '../assets/texturePipeline.js';
import { AssetFactory } from '../assets/AssetFactory.js';
import { loadRepoLayout, saveRepoLayout } from '../assets/repoLibrary.js';
import { ASSET_CATALOG } from '../assets/sceneAssets.js';
import { WORLD_LAYOUT } from '../world/mapLayout.js';
import { WorldEditor, readSavedLayout, createPrimitiveObject, applyAppearance, setMaterialRegistry } from '../world/WorldEditor.js';
import { MaterialRegistry } from '../world/materials.js';
import { TriggerSystem, createEntryPointObject, createTriggerObject, normalizeTrigger } from '../world/triggers.js';
import { createCheckpointObject, normalizeCheckpointIndex } from '../world/checkpoints.js';
import { createSpawnObject } from '../world/spawn.js';
import { normalizeMonster } from '../world/monsters.js';
import { LIGHT_LABELS, applyLightConfig, createLightObject, normalizeLight } from '../world/lights.js';
import { createSoundEmitterObject, normalizeSoundEmitter } from '../world/sounds.js';
import { SoundEngine } from '../audio/SoundEngine.js';
import { applyGraphicsQuality, bindGraphicsQuality } from '../settings/graphicsQuality.js';
import { createPostProcessing } from '../render/PostProcessing.js';
import { Atmosphere } from '../atmosphere/Atmosphere.js';
import { SoundSystem } from '../world/sounds.js';
import { PerfOverlay } from '../debug/PerfOverlay.js';
import { ShadowScheduler } from '../optimize/ShadowScheduler.js';
import { AnimationSystem, normalizeAnimationConfig } from '../animation/AnimationSystem.js';
import { createTextObject, normalizeTextConfig } from '../world/text3d.js';
import { CarrySystem, normalizeCarryTurn } from './CarrySystem.js';
import { KeysAndDoors } from './KeysAndDoors.js';
import { MonsterSystem } from './MonsterSystem.js';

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
    // Adopt the real GPU limits before any imported map is decoded, so textures
    // are uploaded at full resolution with the best anisotropic filtering.
    configureTextureQuality(this.sceneData.renderer);
    this.unbindQuality = bindGraphicsQuality(this.sceneData.renderer, () => this.resize());
    this.post = createPostProcessing(this.sceneData.renderer, this.sceneData.scene, this.sceneData.camera);
    this.physics = await PhysicsWorld.create();
    this.player = new PlayerController(this.sceneData.camera, this.physics, this.container, {
      ...this.callbacks,
      onStep: (sprinting) => this.sounds?.footstep(sprinting),
    });
    this.hud = createHud();
    this.sounds = new SoundEngine({
      camera: this.sceneData.camera,
      getOccluders: () => this.soundOccluders(),
    });
    this.animations = new AnimationSystem({ placements: this.worldPlacements });

    this.assetLibrary = await new AssetLibrary().init();
    this.assetFactory = new AssetFactory();
    this.materialRegistry = await new MaterialRegistry().init();
    setMaterialRegistry(this.materialRegistry);

    await this.loadWorld();

    // One collider set for the whole world, built from the rendered meshes
    // before the editor starts mutating them.
    this.collisions = new CollisionSystem(this.physics);
    const stats = this.collisions.build(this.worldPlacements);
    console.info(
      `[Physics] ${stats.bodies} collision bodies, ${stats.colliders} colliders, `
      + `${stats.triangles.toLocaleString()} collision triangles.`,
    );
    this.physics.prepare();

    this.editor = new WorldEditor({
      scene: this.sceneData.scene,
      camera: this.sceneData.camera,
      canvas: this.sceneData.renderer.domElement,
      player: this.player,
      placements: this.worldPlacements,
      assetLibrary: this.assetLibrary,
      assetFactory: this.assetFactory,
      renderer: this.sceneData.renderer,
      sun: this.sceneData.sun,
      hemisphere: this.sceneData.hemisphere,
      physics: this.physics,
      collisions: this.collisions,
      materialRegistry: this.materialRegistry,
    });
    this.soundSystem = new SoundSystem({
      placements: this.worldPlacements,
      engine: this.sounds,
      camera: this.sceneData.camera,
    });
    this.editor.animations = this.animations;
    this.editor.sounds = this.sounds;
    this.editor.soundSystem = this.soundSystem;
    this.triggers = new TriggerSystem({
      placements: this.worldPlacements,
      player: this.player,
      camera: this.sceneData.camera,
      scene: this.sceneData.scene,
      renderer: this.sceneData.renderer,
      sun: this.sceneData.sun,
      hemisphere: this.sceneData.hemisphere,
      editor: this.editor,
      audio: this.sounds,
      animations: this.animations,
    });
    this.editor.triggers = this.triggers;
    this.carry = new CarrySystem({
      camera: this.sceneData.camera,
      scene: this.sceneData.scene,
      collisions: this.collisions,
      placements: this.worldPlacements,
      isPlaying: () => Boolean(this.editor?.playing),
    });
    this.locks = new KeysAndDoors({
      collisions: this.collisions,
      placements: this.worldPlacements,
      isPlaying: () => Boolean(this.editor?.playing),
      onKeys: (names) => this.hud?.setKeys(names),
    });
    this.monsters = new MonsterSystem({
      scene: this.sceneData.scene,
      placements: this.worldPlacements,
      player: this.player,
      camera: this.sceneData.camera,
      physics: this.physics,
      collisions: this.collisions,
      animations: this.animations,
      isPlaying: () => Boolean(this.editor?.playing),
      onCatch: () => this.handleCaught(),
    });
    this.editor.monsters = this.monsters;
    this.atmosphere = new Atmosphere({
      sceneData: this.sceneData,
      post: this.post,
      placements: this.worldPlacements,
      sounds: this.sounds,
      player: this.player,
      getEditor: () => this.editor,
      getMonsters: () => this.monsters,
    });
    // The mood layer reshapes the editor's lighting (caps it in play mode).
    this.editor.onLightingApplied = () => this.sceneData.shapeLighting();
    this.editor.applyLightingSettings(this.editor.serviceSettings.lighting);
    this.interaction = new InteractionSystem({
      camera: this.sceneData.camera,
      element: this.container,
      placements: this.worldPlacements,
      isActive: () => Boolean(this.editor?.playing),
      labelFor: (placement) => this.locks?.labelFor(placement) ?? null,
      isAvailable: (placement) => this.locks?.isAvailable(placement) ?? true,
    });
    this.player.setEnabled(false);
    this.initPhysicsDebug();
    this.resize();
    window.addEventListener('resize', this.onResize);
    this.perfOverlay = new PerfOverlay(this.sceneData.renderer);
    this.shadowScheduler = new ShadowScheduler({
      scene: this.sceneData.scene,
      camera: this.sceneData.camera,
      isEditing: () => Boolean(this.editor?.enabled),
    });
    if (import.meta.env?.DEV) window.__game = this;
    this.callbacks.onReady?.();
  }

  async loadWorld() {
    // The checked-in layout is what a different computer (or a cleared browser)
    // starts from; a local layout still wins so unsaved edits are never lost.
    const local = readSavedLayout(null);
    const repoLayout = await loadRepoLayout();
    const layout = Array.isArray(local) ? local : repoLayout ?? WORLD_LAYOUT;
    // First run with a browser-only layout: copy it into the repo once, so the
    // other computer starts from this world instead of the default map.
    if (Array.isArray(local) && !repoLayout?.length) await saveRepoLayout(local);
    if (!layout.length) return;
    const assetLoader = new GLTFAssetLoader();
    const created = new Map();
    // Only the inventory assets this map uses are downloaded, all in parallel.
    await this.assetFactory.preload(layout
      .filter((entry) => entry.type === 'asset')
      .map((entry) => this.assetLibrary.get(entry.assetId)));

    for (const placementData of layout) {
      const isModel = placementData.type === 'model';
      const isFolder = placementData.type === 'folder';
      const isTrigger = placementData.type === 'trigger' || placementData.isTrigger === true;
      const isEntryPoint = placementData.type === 'entryPoint' || placementData.isEntryPoint === true;
      const isSpawn = placementData.type === 'spawn' || placementData.isSpawn === true;
      const isCheckpoint = placementData.type === 'checkpoint' || placementData.isCheckpoint === true;
      const isSoundEmitter = placementData.type === 'sound' || placementData.isSoundEmitter === true;
      const isLight = placementData.type === 'light' || placementData.isLight === true;
      const isText = placementData.type === 'text' || placementData.isText === true;
      const isContainer = isModel || isFolder;
      const isInventoryAsset = placementData.type === 'asset';
      const inventoryRecord = isInventoryAsset ? this.assetLibrary.get(placementData.assetId) : null;
      const assetDefinition = placementData.primitiveType || isContainer || isInventoryAsset ? null : ASSET_CATALOG[placementData.assetId];
      if (isInventoryAsset && !inventoryRecord) {
        console.error(`[World] Placement "${placementData.id}" needs inventory asset "${placementData.assetId}", which is not imported. Re-import it to restore this part.`);
        continue;
      }
      if (!placementData.primitiveType && !isContainer && !isInventoryAsset && !isTrigger && !isEntryPoint && !isSpawn && !isCheckpoint && !isSoundEmitter && !isLight && !isText && !assetDefinition) {
        console.error(`[World] Unknown asset "${placementData.assetId}" for placement "${placementData.id}". Add it to src/assets/sceneAssets.js.`);
        continue;
      }

      try {
        const placement = {
          id: placementData.id,
          name: placementData.name ?? null,
          assetId: placementData.assetId ?? null,
          primitiveType: placementData.primitiveType ?? null,
          isModel,
          isFolder,
          position: [...(placementData.position ?? [0, 0, 0])],
          rotation: [...(placementData.rotation ?? [0, 0, 0])],
          scale: [...(placementData.scale ?? [1, 1, 1])],
          color: placementData.color ?? null,
          transparency: placementData.transparency ?? 0,
          material: placementData.material ?? null,
          texture: placementData.texture ? { ...placementData.texture } : null,
          assetKind: placementData.assetKind ?? null,
          physics: placementData.physics === 'dynamic' ? 'dynamic' : 'static',
          interactable: placementData.interactable === true,
          carryable: placementData.carryable === true,
          carryTurn: normalizeCarryTurn(placementData.carryTurn),
          keyId: placementData.keyId ?? null,
          door: placementData.door === true,
          doorKey: placementData.doorKey ?? null,
          doorHinge: placementData.doorHinge === 'right' ? 'right' : 'left',
          doorSwing: placementData.doorSwing === 'toward' ? 'toward' : 'away',
          isCheckpoint,
          checkpointIndex: normalizeCheckpointIndex(placementData.checkpointIndex, 1),
          routeMonsterId: isCheckpoint && placementData.routeMonsterId ? String(placementData.routeMonsterId) : null,
          monster: placementData.monster && typeof placementData.monster === 'object'
            ? { ...placementData.monster }
            : null,
          isTrigger,
          trigger: isTrigger ? normalizeTrigger(placementData.trigger) : null,
          isEntryPoint,
          isSpawn,
          isSoundEmitter,
          sound: isSoundEmitter ? normalizeSoundEmitter(placementData.sound) : null,
          animation: placementData.animation ? { ...placementData.animation } : null,
          isLight,
          isText,
          text: isText ? normalizeTextConfig(placementData.text) : null,
          lightType: placementData.lightType ?? (isLight ? 'point' : null),
          light: isLight ? normalizeLight(placementData.light, placementData.lightType) : null,
          parent: null,
          parentId: placementData.parentId ?? null,
          children: [],
        };
        let asset;
        if (isInventoryAsset) {
          placement.assetKind = inventoryRecord.kind;
          placement.root = await this.assetFactory.instantiate(inventoryRecord);
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
          applyAppearance(placement.root, placement);
        } else if (isLight) {
          placement.root = createLightObject(placement.light, { editing: false });
          placement.root.name = placement.name ?? LIGHT_LABELS[placement.lightType] ?? 'Light';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
        } else if (isSoundEmitter) {
          placement.root = createSoundEmitterObject();
          placement.root.name = placement.name ?? 'Sound';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
        } else if (isText) {
          placement.root = createTextObject(placement.text);
          placement.root.name = placement.name ?? 'Text';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
          applyAppearance(placement.root, placement);
        } else if (isCheckpoint) {
          placement.root = createCheckpointObject(placement.checkpointIndex);
          placement.root.name = placement.name ?? 'Checkpoint';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
        } else if (isSpawn) {
          placement.root = createSpawnObject();
          placement.root.name = placement.name ?? 'Spawn';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
          placement.root.visible = false;
        } else if (isEntryPoint) {
          placement.root = createEntryPointObject();
          placement.root.name = placement.name ?? 'Entry Point';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
          placement.root.visible = false;
        } else if (isTrigger) {
          placement.root = createTriggerObject(placement.trigger?.mode);
          placement.root.name = placement.name ?? 'Trigger';
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
          placement.root.visible = false;
        } else if (isContainer) {
          placement.root = new THREE.Group();
          placement.root.name = placement.name ?? (isFolder ? 'Folder' : 'Model');
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
        } else if (placementData.primitiveType) {
          // Older layouts anchored primitives by their bottom face; the editor now
          // uses the part's centre as its position, so lift legacy entries once.
          if (placementData.centered !== true) {
            const lift = (placementData.primitiveType === 'plane' ? 0.04 : 0.5) * placement.scale[1];
            placement.position[1] += lift;
          }
          placement.root = createPrimitiveObject(placementData.primitiveType);
          placement.root.position.set(...placement.position);
          placement.root.rotation.set(...placement.rotation);
          placement.root.scale.set(...placement.scale);
          applyAppearance(placement.root, placement);
        } else {
          asset = await assetLoader.load({ ...assetDefinition, ...placement, id: placement.id });
          placement.root = asset.root;
          applyAppearance(placement.root, placement);
        }
        // Imported GLB/FBX animation clips travel on the placement root.
        if (placement.root?.animations?.length) {
          placement.animation = normalizeAnimationConfig(placement.animation, placement.root.animations);
        } else {
          placement.animation = null;
        }
        // Monster clips can live on the model root or any nested skeleton.
        if (placement.monster) {
          const clips = this.animations?.clipsFor?.(placement) ?? placement.root?.animations ?? [];
          placement.monster = normalizeMonster(placement.monster, clips);
        }
        created.set(placement.id, placement);
        if (asset) this.loadedAssets.push(asset);
        console.info(`[World] Placed "${placement.id}" using "${placement.assetId ?? placement.primitiveType ?? (isText ? 'text' : 'model')}"`);
      } catch (error) {
        console.error(`[World] Could not place "${placement.id}"`, error);
      }
    }

    // Second pass: rebuild the Model hierarchy now that every root exists.
    for (const placement of created.values()) {
      const parent = placement.parentId ? created.get(placement.parentId) : null;
      if (parent?.root) {
        placement.parent = parent;
        parent.children.push(placement);
        parent.root.add(placement.root);
      } else {
        this.sceneData.scene.add(placement.root);
      }
      placement.root.userData.editorPlacement = placement;
      // Lights nested in a part/model mount on their host (spot lights on a face).
      if (placement.isLight) applyLightConfig(placement.root, placement.light, false);
      this.worldPlacements.push(placement);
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
    this.collisions?.update();
    this.physics.step(delta);
    this.player.syncCamera();
    this.carry?.update(delta);
    this.locks?.update(delta);
    this.interaction?.update();
    this.updatePhysicsDebug();
    this.sounds?.updateListener(this.sceneData.camera);
    this.animations?.update(delta);
    this.triggers?.update(delta);
    this.monsters?.update(delta);
    this.soundSystem?.update(delta);
    this.editor?.update(delta);
    this.atmosphere?.update(delta);
    this.shadowScheduler.update();
    this.post.render(delta);
  };

  /**
   * A monster reached the player: show the death card and put the player back
   * on the map's spawn marker. The catch guard stops the same touch from
   * restarting the countdown every frame.
   */
  handleCaught() {
    if (this.deathTimer) return;
    this.hud?.setDeath(true);
    this.editor?.respawnPlayer?.();
    this.sounds?.stopAll?.();
    this.deathTimer = window.setTimeout(() => {
      this.deathTimer = null;
      this.hud?.setDeath(false);
    }, 1600);
  }

  /** Solid meshes the audio engine casts its wall/occlusion rays at. */
  soundOccluders() {
    return this.worldPlacements
      .filter((item) => item.root && !item.isTrigger && !item.isLight && !item.isEntryPoint && !item.isSpawn
        && !item.isSoundEmitter && !item.isFolder)
      .map((item) => item.root);
  }

  resize() {
    if (!this.sceneData) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.sceneData.camera.aspect = width / height;
    this.sceneData.camera.updateProjectionMatrix();
    this.sceneData.renderer.setSize(width, height);
    applyGraphicsQuality(this.sceneData.renderer);
    this.post?.setSize(width, height);
  }

  /**
   * Visualises Rapier's own collider wireframes (`?physicsDebug`), which is the
   * quickest way to confirm an imported mesh got an exact collision shape.
   */
  initPhysicsDebug() {
    const enabled = new URLSearchParams(window.location.search).has('physicsDebug')
      || window.location.hash.toLowerCase().includes('physicsdebug');
    if (!enabled) return;
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.LineBasicMaterial({
      vertexColors: true,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    this.physicsDebug = new THREE.LineSegments(geometry, material);
    this.physicsDebug.frustumCulled = false;
    this.sceneData.scene.add(this.physicsDebug);
  }

  updatePhysicsDebug() {
    if (!this.physicsDebug) return;
    const buffers = this.physics.world.debugRender();
    const geometry = this.physicsDebug.geometry;
    geometry.setAttribute('position', new THREE.BufferAttribute(buffers.vertices, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 4));
  }

  dispose() {
    this.running = false;
    if (this.deathTimer) window.clearTimeout(this.deathTimer);
    this.deathTimer = null;
    window.removeEventListener('resize', this.onResize);
    this.editor?.dispose();
    this.perfOverlay?.dispose();
    this.shadowScheduler?.dispose();
    this.player?.dispose();
    this.unbindQuality?.();
    this.atmosphere?.dispose();
    this.post?.dispose();
    this.animations?.dispose();
    this.soundSystem?.dispose();
    this.sounds?.dispose();
    this.triggers?.dispose?.();
    this.interaction?.dispose();
    this.carry?.dispose();
    this.locks?.dispose();
    this.monsters?.dispose();
    this.collisions?.dispose();
    this.physics?.dispose();
    this.sceneData?.renderer.dispose();
  }
}
