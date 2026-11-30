import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads Roblox glTF/GLB exports into a clean placement group.
 * The placement group's position is always the exact world position from mapLayout.
 */
export class GLTFAssetLoader {
  constructor() {
    this.loader = new GLTFLoader();
  }

  async load({ id, url, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] }) {
    if (!id || !url) throw new Error('Each glTF asset requires an id and a url.');

    const gltf = await this.loader.loadAsync(url);
    const model = gltf.scene;
    model.name = `${id}-model`;

    model.rotation.set(...rotation);
    model.scale.set(...scale);
    model.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(model);
    if (!bounds.isEmpty()) {
      const center = bounds.getCenter(new THREE.Vector3());
      // Normalize the exported Roblox coordinates inside the model, not on the placement root.
      model.position.set(-center.x, -bounds.min.y, -center.z);
    }

    model.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });

    const root = new THREE.Group();
    root.name = id;
    root.position.set(...position);
    root.add(model);
    root.userData.model = model;
    root.updateMatrixWorld(true);

    return { id, root, animations: gltf.animations, gltf };
  }
}
