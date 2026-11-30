import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads glTF/GLB assets and places them using a predictable bottom-center anchor.
 * The exported Roblox world coordinates are normalized automatically.
 */
export class GLTFAssetLoader {
  constructor() {
    this.loader = new GLTFLoader();
  }

  async load({ id, url, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] }) {
    if (!id || !url) {
      throw new Error('Each glTF asset requires an id and a url.');
    }

    const gltf = await this.loader.loadAsync(url);
    const root = gltf.scene;
    root.name = id;

    // Apply rotation and scale before measuring, so the anchor matches the
    // final orientation and size of the imported model.
    root.position.set(0, 0, 0);
    root.rotation.set(...rotation);
    root.scale.set(...scale);
    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(root);
    if (!bounds.isEmpty()) {
      const center = bounds.getCenter(new THREE.Vector3());
      // Position means the bottom-center of the model, not its Roblox origin.
      root.position.set(
        position[0] - center.x,
        position[1] - bounds.min.y,
        position[2] - center.z
      );
    } else {
      root.position.set(...position);
    }

    root.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });

    root.updateMatrixWorld(true);
    return { id, root, animations: gltf.animations, gltf };
  }
}
