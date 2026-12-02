import * as THREE from 'three';

/**
 * Roblox Texture/Decal pipeline.
 *
 * A part can carry one surface image (`placement.texture`). It is drawn as a
 * thin plane pinned to one face, parented to the part root so it inherits the
 * part's transform, with UVs repeating from StudsPerTile exactly like Roblox.
 * Imported images live in the material database's texture store as Blobs.
 */

export const TEXTURE_FACES = ['Front', 'Back', 'Left', 'Right', 'Top', 'Bottom'];

export function defaultTexture(textureId = null) {
  return {
    textureId,
    face: 'Front',
    studsPerTileU: 3,
    studsPerTileV: 3,
    transparency: 0,
  };
}

const FACE_TRANSFORMS = {
  Front: { position: [0, 0, -0.502], rotation: [0, Math.PI, 0], width: (s) => s[0], height: (s) => s[1] },
  Back: { position: [0, 0, 0.502], rotation: [0, 0, 0], width: (s) => s[0], height: (s) => s[1] },
  Left: { position: [-0.502, 0, 0], rotation: [0, -Math.PI / 2, 0], width: (s) => s[2], height: (s) => s[1] },
  Right: { position: [0.502, 0, 0], rotation: [0, Math.PI / 2, 0], width: (s) => s[2], height: (s) => s[1] },
  Top: { position: [0, 0.502, 0], rotation: [-Math.PI / 2, 0, 0], width: (s) => s[0], height: (s) => s[2] },
  Bottom: { position: [0, -0.502, 0], rotation: [Math.PI / 2, 0, 0], width: (s) => s[0], height: (s) => s[2] },
};

const loader = new THREE.TextureLoader();
const baseTextures = new Map();

function baseTexture(registry, id) {
  const record = registry.getTexture(id);
  if (!record) return null;
  const token = registry.textureRevision(id);
  const key = `${id}:${token}`;
  if (baseTextures.has(key)) return baseTextures.get(key);
  const url = registry.textureUrl(id);
  if (!url) return null;
  const texture = loader.load(url, (loaded) => {
    loaded.colorSpace = THREE.SRGBColorSpace;
    loaded.needsUpdate = true;
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  baseTextures.set(key, texture);
  return texture;
}

/** Removes a part's decal (used when the texture is cleared). */
export function disposeDecal(root) {
  const group = root?.userData?.decalGroup;
  if (!group) return;
  const mesh = group.userData.mesh;
  if (mesh) {
    mesh.geometry?.dispose?.();
    mesh.material?.dispose?.();
  }
  root.remove(group);
  root.userData.decalGroup = null;
}

export function applyDecal(root, placement, registry) {
  const config = placement?.texture;
  const record = config?.textureId ? registry?.getTexture?.(config.textureId) : null;
  if (!root || !record) {
    if (root?.userData?.decalGroup) root.userData.decalGroup.visible = false;
    return;
  }

  let group = root.userData.decalGroup;
  // Cloned objects share userData, so a copied part can point at another part's
  // overlay; rebuild instead of adopting it.
  if (group && group.parent !== root) group = null;
  if (!group) {
    for (const child of [...root.children]) {
      if (child.userData.decalOverlay) root.remove(child);
    }
    group = new THREE.Group();
    group.userData.decalOverlay = true;
    group.name = 'Texture';
    root.add(group);
    root.userData.decalGroup = group;
  }
  group.visible = true;

  let mesh = group.userData.mesh;
  if (!mesh) {
    const material = new THREE.MeshStandardMaterial({
      transparent: true,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.userData.decalOverlay = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.mesh = mesh;
  }

  const base = baseTexture(registry, config.textureId);
  const textureKey = `${config.textureId}:${registry.textureRevision(config.textureId)}`;
  if (base && mesh.userData.textureKey !== textureKey) {
    const map = base.clone();
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    mesh.material.map?.dispose?.();
    mesh.material.map = map;
    mesh.material.needsUpdate = true;
    mesh.userData.textureKey = textureKey;
  }

  const face = FACE_TRANSFORMS[config.face] ? config.face : 'Front';
  const transform = FACE_TRANSFORMS[face];
  const scale = placement.scale ?? [1, 1, 1];
  const studsU = Math.max(0.05, Number(config.studsPerTileU) || 3);
  const studsV = Math.max(0.05, Number(config.studsPerTileV) || 3);

  mesh.position.fromArray(transform.position);
  mesh.rotation.fromArray(transform.rotation);
  mesh.scale.set(1, 1, 1);
  mesh.material.opacity = 1 - THREE.MathUtils.clamp(Number(config.transparency) || 0, 0, 1);
  mesh.material.transparent = mesh.material.opacity < 1;
  if (mesh.material.map) {
    mesh.material.map.repeat.set(transform.width(scale) / studsU, transform.height(scale) / studsV);
    mesh.material.map.needsUpdate = true;
  }
  mesh.visible = mesh.material.opacity > 0;
}
