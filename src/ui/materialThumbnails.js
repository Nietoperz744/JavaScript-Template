import * as THREE from 'three';
import { configureTextureQuality } from '../assets/texturePipeline.js';

/**
 * Renders Studio-style material balls for the Material Manager, the Properties
 * material picker and the Model tab material strip. One tiny WebGL renderer is
 * shared by every thumbnail; results are cached by material revision.
 */
export class MaterialThumbnails {
  constructor(registry) {
    this.registry = registry;
    this.cache = new Map();
    this.pending = new Map();
    this.renderQueue = Promise.resolve();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.mesh = null;
  }

  ensureRenderer() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(256, 256, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    configureTextureQuality(this.renderer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    this.camera.position.set(0, 0.15, 3.1);
    this.camera.lookAt(0, 0, 0);

    const key = new THREE.DirectionalLight(0xffffff, 3.1);
    key.position.set(-1.8, 2.4, 2.6);
    const fill = new THREE.DirectionalLight(0xcfe0ff, 1.2);
    fill.position.set(2.4, 0.6, 1.4);
    const rim = new THREE.DirectionalLight(0xffffff, 1.6);
    rim.position.set(0.4, -1.6, -1.8);
    this.scene.add(key, fill, rim, new THREE.AmbientLight(0xffffff, 0.55));

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.92, 64, 42), new THREE.MeshStandardMaterial());
    this.scene.add(this.mesh);
  }

  /** @returns {Promise<string>} a data URL, cached per revision. */
  async thumbnail(id, size = 96) {
    const key = `${id ?? 'Plastic'}:${size}:${this.registry.revision(id)}`;
    if (this.cache.has(key)) return this.cache.get(key);
    if (this.pending.has(key)) return this.pending.get(key);

    // The renderer and its single mesh are shared. Serialise jobs so a folder
    // import cannot launch hundreds of simultaneous bitmap decodes/renders.
    const job = this.renderQueue.then(async () => {
      this.ensureRenderer();
      const material = await this.registry.previewMaterial(id);
      try {
        this.mesh.material = material;
        this.renderer.setSize(size, size, false);
        this.renderer.render(this.scene, this.camera);
        const url = this.renderer.domElement.toDataURL('image/png');
        this.cache.set(key, url);
        return url;
      } finally {
        material.dispose();
        this.mesh.material = new THREE.MeshStandardMaterial();
      }
    });
    this.renderQueue = job.catch(() => {});

    this.pending.set(key, job);
    try {
      return await job;
    } finally {
      this.pending.delete(key);
    }
  }

  /** Re-renders just one material after its fields or maps change. */
  invalidate(id) {
    for (const key of [...this.cache.keys()]) {
      if (key.startsWith(`${id}:`)) this.cache.delete(key);
    }
  }

  invalidateAll() {
    this.cache.clear();
  }
}
