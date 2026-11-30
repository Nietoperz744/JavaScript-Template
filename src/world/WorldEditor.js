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
    this.selectToolMode = false;
    this.step = 1;
    this.primitiveCount = 0;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.cameraTarget = new THREE.Vector3(0, 0, 0);
    this.cameraKeys = new Set();
    this.cameraPointerMode = null;
    this.lastPointer = new THREE.Vector2();
    this.shiftDown = false;
    this.cameraMoveSpeed = 8;
    this.cameraSpherical = new THREE.Spherical();
    this.camera.position.set(0, 5, 12);
    this.camera.lookAt(this.cameraTarget);
    this.cameraSpherical.setFromVector3(this.camera.position.clone().sub(this.cameraTarget));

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
    this.onKeyDown = (event) => this.handleKeyDown(event);
    this.onKeyUp = (event) => this.cameraKeys.delete(event.code);
    this.onMouseDown = (event) => this.handleMouseDown(event);
    this.onMouseMove = (event) => this.handleMouseMove(event);
    this.onMouseUp = () => { this.cameraPointerMode = null; };
    this.onWheel = (event) => {
      if (!this.enabled) return;
      event.preventDefault();
      // Match the usual editor convention: wheel down zooms in, wheel up zooms out.
      this.cameraSpherical.radius = THREE.MathUtils.clamp(this.cameraSpherical.radius * (event.deltaY > 0 ? 0.89 : 1.12), 1, 500);
      this.updateCameraFromOrbit();
    };
    this.onContextMenu = (event) => { if (this.enabled) event.preventDefault(); };
    this.onShift = (event) => { this.shiftDown = event.shiftKey; };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('keydown', this.onShift);
    window.addEventListener('keyup', this.onShift);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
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
        <p class="editor-instruction">Click to select. Right-drag: orbit + WASD/QE: fly · Middle-drag: pan · Wheel: zoom.</p>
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
        <p class="editor-footnote">DEL delete · Ctrl+D duplicate · F focus · 1 select · 2 move · 3 scale · 4 rotate · Shift slower camera.</p>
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


  handleKeyDown(event) {
    if (!this.enabled || (event.target instanceof HTMLElement && (event.target.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)))) return;
    if (['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE'].includes(event.code)) {
      this.cameraKeys.add(event.code); event.preventDefault(); return;
    }
    if (event.code === 'Delete' || event.code === 'Backspace') { event.preventDefault(); this.deleteSelected(); return; }
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyD') { event.preventDefault(); this.cloneSelected(); return; }
    if (event.code === 'Escape') { this.select(null); return; }
    if (event.code === 'KeyF') { this.focusSelected(); return; }
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.code === 'Digit1') this.selectTool();
      if (event.code === 'Digit2') this.setMode('translate');
      if (event.code === 'Digit3') this.setMode('scale');
      if (event.code === 'Digit4') this.setMode('rotate');
      if (event.code === 'Comma') this.orbitCamera(-0.12, 0);
      if (event.code === 'Period') this.orbitCamera(0.12, 0);
      if (event.code === 'PageUp') this.orbitCamera(0, -0.08);
      if (event.code === 'PageDown') this.orbitCamera(0, 0.08);
    }
  }

  selectTool() {
    this.selectToolMode = true;
    this.transformControls.detach();
    this.root.querySelectorAll('[data-mode]').forEach((button) => button.classList.remove('active'));
  }

  handleMouseDown(event) {
    if (!this.enabled) return;
    if (event.button === 2 || event.button === 1) {
      this.cameraPointerMode = event.button === 2 ? 'look' : 'pan';
      this.lastPointer.set(event.clientX, event.clientY);
      event.preventDefault();
    }
  }

  handleMouseMove(event) {
    if (!this.enabled || !this.cameraPointerMode) return;
    const dx = event.clientX - this.lastPointer.x, dy = event.clientY - this.lastPointer.y;
    this.lastPointer.set(event.clientX, event.clientY);
    // Reverse the previous orbit direction so mouse movement matches the editor convention.
    if (this.cameraPointerMode === 'look') this.orbitCamera(dx * 0.004, dy * 0.004);
    else {
      const amount = this.camera.position.distanceTo(this.cameraTarget) * 0.0015;
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
      const offset = right.multiplyScalar(-dx * amount).add(up.multiplyScalar(dy * amount));
      this.camera.position.add(offset); this.cameraTarget.add(offset); this.updateCameraOrbitFromPosition();
    }
  }

  orbitCamera(theta, phi) {
    this.cameraSpherical.theta -= theta;
    this.cameraSpherical.phi = THREE.MathUtils.clamp(this.cameraSpherical.phi + phi, 0.08, Math.PI - 0.08);
    this.updateCameraFromOrbit();
  }

  updateCameraOrbitFromPosition() {
    this.cameraSpherical.setFromVector3(this.camera.position.clone().sub(this.cameraTarget));
    this.camera.lookAt(this.cameraTarget);
    this.camera.updateMatrixWorld();
  }

  updateCameraFromOrbit() {
    this.camera.position.copy(this.cameraTarget).add(new THREE.Vector3().setFromSpherical(this.cameraSpherical));
    this.camera.lookAt(this.cameraTarget);
    this.camera.updateMatrixWorld();
  }

  focusSelected() {
    if (!this.selected) return;
    const bounds = new THREE.Box3().setFromObject(this.selected.root);
    if (bounds.isEmpty()) return;
    this.cameraTarget.copy(bounds.getCenter(new THREE.Vector3()));
    this.cameraSpherical.radius = Math.max(bounds.getSize(new THREE.Vector3()).length() * 2.2, 3);
    this.updateCameraFromOrbit();
  }

  updateCameraMovement(delta) {
    // Keep keyboard flight available while right-dragging to look around; middle-drag stays pan-only.
    if (!this.enabled || this.cameraPointerMode === 'pan' || !this.cameraKeys.size) return;
    const forward = this.camera.getWorldDirection(new THREE.Vector3()); forward.y = 0;
    if (forward.lengthSq()) forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0,1,0)).normalize();
    const move = new THREE.Vector3();
    if (this.cameraKeys.has('KeyW')) move.add(forward);
    if (this.cameraKeys.has('KeyS')) move.sub(forward);
    if (this.cameraKeys.has('KeyD')) move.add(right);
    if (this.cameraKeys.has('KeyA')) move.sub(right);
    if (this.cameraKeys.has('KeyE')) move.y++;
    if (this.cameraKeys.has('KeyQ')) move.y--;
    if (!move.lengthSq()) return;
    // Shift is a precision/slower movement modifier, not a speed boost.
    move.normalize().multiplyScalar(delta * this.cameraMoveSpeed * (this.shiftDown ? 0.35 : 1));
    this.camera.position.add(move); this.cameraTarget.add(move); this.updateCameraOrbitFromPosition();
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
      if (!this.selectToolMode) this.transformControls.attach(placement.root);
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
    this.selectToolMode = false;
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

  update(delta = 1 / 60) {
    this.updateCameraMovement(delta);
    if (this.enabled && this.selected) this.helper.setFromObject(this.selected.root);
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    window.removeEventListener('keydown', this.onKeyDown); window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('keydown', this.onShift); window.removeEventListener('keyup', this.onShift);
    this.canvas.removeEventListener('mousedown', this.onMouseDown); window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp); this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.root.remove();
    this.scene.remove(this.helper);
    this.scene.remove(this.transformControls.getHelper());
    this.transformControls.dispose();
  }
}
