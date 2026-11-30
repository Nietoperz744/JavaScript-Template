import * as THREE from 'three';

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

export class WorldEditor {
  constructor({ scene, camera, canvas, player, placements, onChange }) {
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.player = player;
    this.placements = placements;
    this.onChange = onChange;
    this.enabled = false;
    this.selected = null;
    this.step = 1;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.helper = new THREE.BoxHelper(new THREE.Group(), 0xffc857);
    this.helper.visible = false;
    this.scene.add(this.helper);
    this.createInterface();
    this.onCanvasClick = (event) => this.selectFromPointer(event);
    this.canvas.addEventListener('pointerdown', this.onCanvasClick);
  }

  createInterface() {
    this.root = document.createElement('div');
    this.root.id = 'world-editor';
    this.root.innerHTML = `
      <button class="editor-toggle" data-action="toggle">✎ EDIT MODE</button>
      <section class="editor-panel">
        <header><div><small>WORLD BUILDER</small><strong>Scene editor</strong></div><span class="editor-status">LIVE</span></header>
        <p class="editor-instruction">Click an object in the world to select it.</p>
        <div class="editor-selected">Nothing selected</div>
        <label class="editor-label">MOVE OBJECT</label>
        <div class="editor-move-grid">
          <button data-move="0,0,-1">Z −</button>
          <button data-move="0,1,0">Y +</button>
          <button data-move="0,0,1">Z +</button>
          <button data-move="-1,0,0">X −</button>
          <button data-move="0,-1,0">Y −</button>
          <button data-move="1,0,0">X +</button>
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
        <p class="editor-footnote">Changes appear immediately. Save stores this layout in this browser and downloads a JSON backup.</p>
      </section>
    `;
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.action === 'toggle') this.toggle();
      if (button.dataset.action === 'clone') this.cloneSelected();
      if (button.dataset.action === 'delete') this.deleteSelected();
      if (button.dataset.action === 'save') this.save();
      if (button.dataset.move) this.moveSelected(button.dataset.move.split(',').map(Number));
      if (button.dataset.step) this.setStep(Number(button.dataset.step));
    });
  }

  toggle(force) {
    this.enabled = typeof force === 'boolean' ? force : !this.enabled;
    this.root.classList.toggle('active', this.enabled);
    document.body.classList.toggle('editing-world', this.enabled);
    this.player.setEnabled(!this.enabled);
    if (!this.enabled) this.select(null);
  }

  selectFromPointer(event) {
    if (!this.enabled) return;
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
    if (placement) this.helper.setFromObject(placement.root);
    const label = this.root.querySelector('.editor-selected');
    label.textContent = placement ? placement.id : 'Nothing selected';
  }

  moveSelected(axis) {
    if (!this.selected) return;
    const position = this.selected.position;
    for (let i = 0; i < 3; i++) position[i] += axis[i] * this.step;
    this.selected.root.position.set(...position);
    this.helper.setFromObject(this.selected.root);
    this.onChange?.();
  }

  setStep(step) {
    this.step = step;
    this.root.querySelectorAll('[data-step]').forEach((button) => {
      button.classList.toggle('active', Number(button.dataset.step) === step);
    });
  }

  cloneSelected() {
    if (!this.selected) return;
    const source = this.selected;
    const clone = source.root.clone(true);
    const copy = {
      id: `${source.id}-copy-${Date.now().toString(36)}`,
      assetId: source.assetId,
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
    this.onChange?.();
  }

  deleteSelected() {
    if (!this.selected) return;
    this.scene.remove(this.selected.root);
    this.placements.splice(this.placements.indexOf(this.selected), 1);
    this.select(null);
    this.onChange?.();
  }

  getLayout() {
    return this.placements.map(({ id, assetId, position, rotation, scale }) => ({
      id, assetId, position: [...position], rotation: [...rotation], scale: [...scale],
    }));
  }

  save() {
    const layout = this.getLayout();
    const json = JSON.stringify(layout, null, 2);
    localStorage.setItem(STORAGE_KEY, json);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'map-layout.json';
    link.click();
    URL.revokeObjectURL(url);
    this.root.querySelector('.editor-save').textContent = 'SAVED ✓';
    setTimeout(() => {
      const button = this.root.querySelector('.editor-save');
      if (button) button.textContent = 'SAVE LAYOUT';
    }, 1400);
  }

  update() {
    if (this.enabled && this.selected) this.helper.setFromObject(this.selected.root);
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this.onCanvasClick);
    this.root.remove();
    this.scene.remove(this.helper);
  }
}
