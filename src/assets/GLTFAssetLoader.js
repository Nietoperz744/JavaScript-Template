import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads a glTF/GLB asset and adds its scene to the supplied Three.js scene.
 * Asset URLs must be rooted at /public, for example:
 * /assets/models/environment/example/scene.gltf
 */
export class GLTFAssetLoader {
  constructor() {
    this.loader = new GLTFLoader();
  }

  async load({ id, url, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] }) {
    if (!id || !url) {
      throw new Error('Each glTF asset requires a unique id and a url.');
    }

    const gltf = await this.loader.loadAsync(url);
    const root = gltf.scene;
    root.name = id;
    root.position.set(...position);
    root.rotation.set(...rotation);
    root.scale.set(...scale);

    root.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });

    return { id, root, animations: gltf.animations, gltf };
  }
}
