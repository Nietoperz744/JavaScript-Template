import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { prepareTexture, tuneModelTextures } from './texturePipeline.js';
import { ensureRecordFiles } from './repoLibrary.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';

export const MODEL_FORMATS = ['glb', 'gltf', 'obj', 'fbx'];

/**
 * Skinned models cannot use Object3D.clone (bones would point at the original
 * skeleton), so every placement clone goes through SkeletonUtils.
 */
export function cloneModelRoot(root) {
  const clone = cloneSkinned(root);
  if (Array.isArray(root.animations)) clone.animations = root.animations;
  return clone;
}
export const IMAGE_FORMATS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

export function formatOf(name = '') {
  const index = name.lastIndexOf('.');
  return index === -1 ? '' : name.slice(index + 1).toLowerCase();
}

export const isModelFormat = (name) => MODEL_FORMATS.includes(formatOf(name));
export const isImageFormat = (name) => IMAGE_FORMATS.includes(formatOf(name));

/**
 * Recentre an imported model on its bottom-center so the editor can place it
 * like a Part. Roblox exports keep their own scale.
 */
export function normalizeModel(model) {
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  if (!bounds.isEmpty()) {
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -bounds.min.y, -center.z);
  }
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return model;
}

function objectUrlsFor(files) {
  const urls = new Map();
  const created = [];
  for (const file of files) {
    const url = URL.createObjectURL(file.blob);
    created.push(url);
    const full = String(file.path || file.name).toLowerCase().replace(/\\/g, '/');
    urls.set(full, url);
    urls.set(full.split('/').pop(), url);
  }
  return { urls, created };
}

function createManager(urls) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (!url || url.startsWith('blob:') || url.startsWith('data:')) return url;
    const clean = decodeURIComponent(url.split('?')[0]).replace(/\\/g, '/').toLowerCase();
    return urls.get(clean) || urls.get(clean.split('/').pop()) || url;
  });
  return manager;
}

export class AssetFactory {
  constructor() {
    /** Parsed templates keyed by `assetId:updatedAt`, cloned per placement. */
    this.templates = new Map();
  }

  invalidate(assetId) {
    for (const key of [...this.templates.keys()]) {
      if (key.startsWith(`${assetId}:`)) this.templates.delete(key);
    }
  }

  /** Parsed template for a record; concurrent callers share one in-flight build. */
  getTemplate(record) {
    const key = `${record.id}:${record.updatedAt ?? 0}`;
    let pending = this.templates.get(key);
    if (!pending) {
      pending = (record.kind === 'decal' ? this.buildDecal(record) : this.buildModel(record));
      this.templates.set(key, pending);
      pending.catch(() => this.templates.delete(key));
    }
    return pending;
  }

  /**
   * Starts downloading and parsing every distinct record at once, so a map that
   * uses 40 shelves of one asset waits for that asset a single time and the
   * different assets arrive in parallel instead of one after another.
   */
  async preload(records) {
    const unique = [...new Map(records.filter(Boolean).map((record) => [record.id, record])).values()];
    await Promise.allSettled(unique.map((record) => this.getTemplate(record)));
  }

  /** A fresh placement root: position is bottom-center, children are the asset. */
  async instantiate(record) {
    const template = await this.getTemplate(record);
    const root = new THREE.Group();
    root.name = record.name || record.id;
    const model = cloneModelRoot(template.root);
    root.add(model);
    // Animation clips are immutable and shared; every placement keeps a handle.
    root.animations = template.animations ?? [];
    return root;
  }

  async buildModel(record) {
    // Library records only list their files; fetch the ones this model needs.
    await ensureRecordFiles(record);
    const { urls, created } = objectUrlsFor(record.files);
    const manager = createManager(urls);
    const entry = record.files.find((file) => file.path === record.entry || file.name === record.entry)
      ?? record.files[0];
    const format = formatOf(entry.name);

    if (!MODEL_FORMATS.includes(format)) {
      throw new Error(`Unsupported model format ".${format}"`);
    }

    let model;
    let animations = [];
    if (format === 'glb' || format === 'gltf') {
      const loader = new GLTFLoader(manager);
      const data = format === 'glb' ? await entry.blob.arrayBuffer() : await entry.blob.text();
      const gltf = await loader.parseAsync(data, '');
      model = gltf.scene;
      animations = gltf.animations ?? [];
    } else if (format === 'fbx') {
      // FBX keeps its animation stack; textures referenced by the file are
      // resolved through the same blob URL manager as glTF sidecars.
      const loader = new FBXLoader(manager);
      model = loader.parse(await entry.blob.arrayBuffer(), '');
      animations = model.animations ?? [];
    } else {
      const loader = new OBJLoader(manager);
      const mtl = record.files.find((file) => formatOf(file.name) === 'mtl');
      if (mtl) {
        try {
          const mtlLoader = new MTLLoader(manager);
          mtlLoader.setMaterialOptions({ side: THREE.DoubleSide });
          const materials = mtlLoader.parse(await mtl.blob.text(), '');
          materials.preload();
          loader.setMaterials(materials);
        } catch (error) {
          console.warn(`[Assets] Could not read MTL for "${record.name}"`, error);
        }
      }
      model = loader.parse(await entry.blob.text());
    }

    if (!model) throw new Error('The file did not contain any geometry.');
    normalizeModel(model);
    tuneModelTextures(model);

    const root = new THREE.Group();
    root.name = record.name || record.id;
    root.add(model);

    // Textures are decoded by the time the loaders resolve; release the URLs later
    // so any late async texture still has a chance to finish.
    setTimeout(() => created.forEach((url) => URL.revokeObjectURL(url)), 8000);
    if (animations.length) {
      console.info(`[Assets] "${record.name}" contains ${animations.length} animation clip(s): ${animations.map((clip) => clip.name).join(', ')}`);
    }
    return { root, animations };
  }

  async buildDecal(record) {
    await ensureRecordFiles(record);
    const file = record.files[0];
    if (!file) throw new Error('The decal has no image file.');
    const url = URL.createObjectURL(file.blob);
    const texture = prepareTexture(await new THREE.TextureLoader().loadAsync(url), { srgb: true });

    const image = texture.image;
    const aspect = image?.width && image?.height ? image.width / image.height : 1;
    const width = aspect >= 1 ? 2 : 2 * aspect;
    const height = aspect >= 1 ? 2 / aspect : 2;

    const geometry = new THREE.PlaneGeometry(width, height);
    // Anchor the decal on its bottom edge, matching Part placement.
    geometry.translate(0, height / 2, 0);
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      color: 0xffffff,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0,
      alphaTest: 0.01,
    });
    material.userData.decal = true;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    const root = new THREE.Group();
    root.name = record.name || record.id;
    root.add(mesh);

    setTimeout(() => URL.revokeObjectURL(url), 8000);
    return { root };
  }
}
