import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

const STORAGE_KEY = 'browser-game-world-layout';

export function readSavedLayout(fallback) {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : fallback;
  } catch (error) {
    console.warn('[Editor] Could not read saved layout. Using project layout.', error);
    return fallback;
  }
}

export function createPrimitiveObject(type) {
  const root = new THREE.Group();
  root.name = type;
  let geometry;

  if (type === 'sphere') geometry = new THREE.SphereGeometry(0.5, 24, 16);
  else if (type === 'cylinder') geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  else if (type === 'cone') geometry = new THREE.ConeGeometry(0.5, 1, 24);
  else if (type === 'plane') geometry = new THREE.BoxGeometry(1, 0.08, 1);
  else geometry = new THREE.BoxGeometry(1, 1, 1);

  const material = new THREE.MeshStandardMaterial({
    color: type === 'plane' ? 0x7d9b78 : 0xb8c5ce,
    roughness: 0.78,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = type === 'sphere' ? 0.5 : type === 'plane' ? 0.04 : 0.5;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  return root;
}

export class WorldEditor {
  constructor({ scene, camera, canvas, player, placements }) {
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.player = player;
    this.placements = placements;
    this.enabled = false;
    this.selected = null;
    this.step = 1;
    this.primitiveCount = 0;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this.helper = new THREE.BoxHelper(new THREE.Group(), 0xffc857);
    this.helper.visible = false;
    this.scene.add(this.helper);

    this.transformControls = new TransformControls(this.camera, this.canvas);
    this.transformControls.setMode('translate');
    this.transformControls.setSpace('world');
    this.transformControls.setSize(0.85);
    this.scene.add(this.transformControls.getHelper());

    this.createInterface();
    this.onCanvasPointerDown = (event) => this.selectFromPointer(event);
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.transformControls.addEventListener('dragging-changed', (event) => {
      if (event.value) this.player.setEnabled(false);
    });
    this.transformControls.addEventListener('objectChange', () => this.syncSelectedTransform());
  }

  createInterface() {
    this.root = document.createElement('div');
    this.root.id = 'world-editor';
    this.root.innerHTML = `
      <section class="world-menu">
        <div class="world-menu-card">
          <span class="editor-eyebrow">THREE.JS WORLD BUILDER</span>
          <h1>Choose your world</h1>
          <p>Play your current map or create a new one in the live editor.</p>
          <button data-action="play" class="menu-play">PLAY</button>
          <button data-action="new-map" class="menu-edit">EDIT / CREATE NEW MAP</button>
        </div>
      </section>

      <div class="editor-toolbar">
        <button data-action="menu">MENU</button>
        <span class="editor-live">● LIVE EDITOR</span>
      </div>

      <section class="editor-panel">
        <header><div><small>WORLD BUILDER</small><strong>Scene editor</strong></div><span class="editor-status">LIVE</span></header>
        <p class="editor-instruction">Click an object to select it. Drag the colored arrows to move it.</p>
        <div class="editor-selected">Nothing selected</div>
        <label class="editor-label">CREATE SHAPE</label>
        <div class="editor-shapes">
          <button data-shape="cube">＋ CUBE</button>
          <button data-shape="sphere">＋ SPHERE</button>
          <button data-shape="cylinder">＋ CYLINDER</button>
          <button data-shape="cone">＋ CONE</button>
          <button data-shape="plane">＋ PLANE</button>
        </div>
        <label class="editor-label">GIZMO MODE</label>
        <div class="editor-modes">
          <button data-mode="translate" class="active">MOVE</button>
          <button data-mode="rotate">ROTATE</button>
          <button data-mode="scale">SCALE</button>
        </div>
        <label class="editor-label">MOVE STEP</label>
        <div class="editor-steps">
          <button data-step="0.1">0.1</button><button data-step="0.5">0.5</button>
          <button data-step="1" class="active">1</button><button data-step="5">5</button>
        </div>
        <div class="editor-actions">
          <button data-action="clone">CLONE</button>
          <button data-action="delete" class="danger">DELETE</button>
        </div>
        <button data-action="save" class="editor-save">SAVE LAYOUT</button>
        <p class="editor-footnote">Changes appear immediately and are saved in this browser when you save.</p>
      </section>
    `;
    this.root.classList.add('menu-open');
    document.body.appendChild(this.root);

    this.root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.action === 'play') this.enterPlay();
      if (button.dataset.action === 'new-map') this.createNewMap();
      if (button.dataset.action === 'menu') this.showMenu();
      if (button.dataset.action === 'clone') this.cloneSelected();
      if (button.dataset.action === 'delete') this.deleteSelected();
      if (button.dataset.action === 'save') this.save();
      if (button.dataset.shape) this.addPrimitive(button.dataset.shape);
      if (button.dataset.mode) this.setMode(button.dataset.mode);
      if (button.dataset.step) this.setStep(Number(button.dataset.step));
    });
  }

  showMenu() {
    this.enabled = false;
    this.root.classList.remove('editing');
    this.root.classList.add('menu-open');
    document.body.classList.remove('editing-world', 'playing');
    this.player.setEnabled(false);
    this.select(null);
  }

  enterPlay() {
    this.root.classList.remove('menu-open', 'editing');
    document.body.classList.remove('editing-world');
    document.body.classList.add('playing');
    this.enabled = false;
    this.player.setEnabled(true);
    const startMessage = document.querySelector('#start-message');
    if (startMessage) startMessage.classList.remove('hidden');
  }

  createNewMap() {
    for (const placement of [...this.placements]) this.scene.remove(placement.root);
    this.placements.length = 0;
    localStorage.removeItem(STORAGE_KEY);
    this.enabled = true;
    this.root.classList.remove('menu-open');
    this.root.classList.add('editing');
    document.body.classList.add('editing-world');
    document.body.classList.remove('playing');
    this.player.setEnabled(false);
    this.addPrimitive('cube', [0, 0, -4]);
  }

  selectFromPointer(event) {
    if (!this.enabled || event.button !== 0 || this.transformControls.dragging || this.transformControls.axis) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const roots = this.placements.map((item) => item.root).filter(Boolean);
    const hits = this.raycaster.intersectObjects(roots, true);
    if (!hits.length) {
      this.select(null);
      return;
    }
    let object = hits[0].object;
    while (object && !object.userData.editorPlacement) object = object.parent;
    this.select(object?.userData.editorPlacement ?? null);
  }

  select(placement) {
    this.selected = placement;
    this.helper.visible = Boolean(placement);
    if (placement) {
      this.helper.setFromObject(placement.root);
      this.transformControls.attach(placement.root);
    } else {
      this.transformControls.detach();
    }
    const label = this.root.querySelector('.editor-selected');
    if (label) label.textContent = placement ? placement.id : 'Nothing selected';
  }

  addPrimitive(type, position = null) {
    const id = `${type}-${++this.primitiveCount}`;
    const root = createPrimitiveObject(type);
    const spawnPosition = position ?? (this.selected
      ? [this.selected.position[0] + 1.5, this.selected.position[1], this.selected.position[2]]
      : [this.camera.position.x, 0, this.camera.position.z - 4]);
    root.position.set(...spawnPosition);
    const placement = {
      id,
      assetId: null,
      primitiveType: type,
      position: [...spawnPosition],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      root,
    };
    root.userData.editorPlacement = placement;
    this.scene.add(root);
    this.placements.push(placement);
    this.select(placement);
    this.persist();
  }

  syncSelectedTransform() {
    if (!this.selected) return;
    this.selected.position = this.selected.root.position.toArray();
    this.selected.rotation = this.selected.root.rotation.toArray().slice(0, 3);
    this.selected.scale = this.selected.root.scale.toArray();
    this.helper.setFromObject(this.selected.root);
    this.persist();
  }

  setMode(mode) {
    this.transformControls.setMode(mode);
    this.root.querySelectorAll('[data-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === mode);
    });
  }

  setStep(step) {
    this.step = step;
    this.transformControls.setTranslationSnap(step);
    this.root.querySelectorAll('[data-step]').forEach((button) => {
      button.classList.toggle('active', Number(button.dataset.step) === step);
    });
  }

  cloneSelected() {
    if (!this.selected) return;
    const source = this.selected;
    // Avoid cloning the circular editor reference stored on userData.
    const sourcePlacement = source.root.userData.editorPlacement;
    delete source.root.userData.editorPlacement;
    const clone = source.root.clone(true);
    source.root.userData.editorPlacement = sourcePlacement;
    const copy = {
      id: `${source.id}-copy-${Date.now().toString(36)}`,
      assetId: source.assetId,
      primitiveType: source.primitiveType ?? null,
      position: [...source.position],
      rotation: [...source.rotation],
      scale: [...source.scale],
      root: clone,
    };
    copy.position[0] += this.step;
    clone.position.set(...copy.position);
    clone.userData.editorPlacement = copy;
    this.scene.add(clone);
    this.placements.push(copy);
    this.select(copy);
    this.persist();
  }

  deleteSelected() {
    if (!this.selected) return;
    this.scene.remove(this.selected.root);
    this.placements.splice(this.placements.indexOf(this.selected), 1);
    this.select(null);
    this.persist();
  }

  getLayout() {
    return this.placements.map(({ id, assetId, primitiveType, position, rotation, scale }) => ({
      id, assetId, primitiveType, position: [...position], rotation: [...rotation], scale: [...scale],
    }));
  }

  persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.getLayout()));
    } catch (error) {
      console.warn('[Editor] Could not save layout to browser storage.', error);
    }
  }

  save() {
    const json = JSON.stringify(this.getLayout(), null, 2);
    this.persist();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'map-layout.json';
    link.click();
    URL.revokeObjectURL(url);
    const button = this.root.querySelector('.editor-save');
    button.textContent = 'SAVED ✓';
    setTimeout(() => { if (button) button.textContent = 'SAVE LAYOUT'; }, 1400);
  }

  update() {
    if (this.enabled && this.selected) this.helper.setFromObject(this.selected.root);
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.root.remove();
    this.scene.remove(this.helper);
    this.scene.remove(this.transformControls.getHelper());
    this.transformControls.dispose();
  }
}
