import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { COLLISION_GROUPS } from './collisionLayers.js';
import { cachedStaticSoup, mergeParts, prepareStaticSoup } from './staticMeshCollider.js';

/**
 * COLLISION SHAPE BUILDER
 *
 * Converts a placement's visual Three.js hierarchy into Rapier collider
 * descriptions. Nothing here touches the physics world: it only produces a
 * blueprint, which keeps shapes testable and lets the collision system rebuild
 * a placement without leaking bodies.
 *
 * Accuracy rules, in priority order:
 *   1. Primitives use their exact analytic shape (cuboid, ball, cylinder, cone).
 *      Sphere/cylinder/cone fall back to mesh hulls when their scale is not
 *      compatible with the analytic shape, so the collider never drifts from
 *      the rendered geometry.
 *   2. Wedges are convex; their exact triangles are used for static bodies and
 *      their exact convex hull when a body is simulated.
 *   3. Imported meshes use a triangle mesh built from the live vertices with the
 *      full world transform baked in — the collider matches the render exactly,
 *      including hierarchy, pivot normalisation and non-uniform scale.
 *   4. Dynamic (simulated) placements use one convex hull per mesh because
 *      Rapier cannot collide a dynamic triangle mesh against a static one.
 *   5. A sheared world transform (rotated child under a non-uniformly scaled
 *      parent) cannot be represented by a local collider, so the shape is baked
 *      in world space instead of approximated.
 *
 * Editor-only geometry (gizmo helpers, trigger volumes, light markers, decal
 * overlays, decal assets, hidden objects) is excluded so invisible decorations
 * never block the player.
 */

const SCALE_EPSILON = 1e-6;
const TRS_EPSILON = 1e-4;

const TRIMESH_FLAGS =
  (RAPIER.TriMeshFlags?.DELETE_DEGENERATE_TRIANGLES ?? 0)
  | (RAPIER.TriMeshFlags?.FIX_INTERNAL_EDGES ?? 0);

/** Editor-only meshes carry these flags on themselves or an ancestor. */
function isEditorGeometry(object, root) {
  let node = object;
  while (node) {
    const data = node.userData;
    if (data?.decalOverlay || data?.triggerVolume || data?.lightHelper || data?.lightBulb) return true;
    if (node === root) break;
    node = node.parent;
  }
  return false;
}

function isDecalMaterial(material) {
  if (!material) return false;
  return Array.isArray(material)
    ? material.some((entry) => entry?.userData?.decal)
    : Boolean(material.userData?.decal);
}

/** Every mesh that should physically exist, in render order. */
export function collidableMeshes(root) {
  const meshes = [];
  if (!root) return meshes;
  root.updateWorldMatrix(true, true);
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    if (!object.visible) return;
    if (isEditorGeometry(object, root)) return;
    if (isDecalMaterial(object.material)) return;
    const position = object.geometry.attributes?.position;
    if (!position || position.count < 3) return;
    meshes.push(object);
  });
  return meshes;
}

function decomposeMatrix(matrix) {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  matrix.decompose(position, quaternion, scale);
  return { position, quaternion, scale };
}

/**
 * A world matrix is exactly translation * rotation * scale unless a parent adds
 * shear (rotated child under a non-uniformly scaled parent). Only in the shear
 * case does the collider have to be baked in world space instead of local space.
 */
function isExactTrs(matrix) {
  const { position, quaternion, scale } = decomposeMatrix(matrix);
  const recomposed = new THREE.Matrix4().compose(position, quaternion, scale);
  const a = matrix.elements;
  const b = recomposed.elements;
  for (let index = 0; index < 16; index += 1) {
    if (Math.abs(a[index] - b[index]) > TRS_EPSILON) return false;
  }
  return true;
}

function nearlyEqual(a, b) {
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= SCALE_EPSILON * scale;
}

function isUsableExtent(value) {
  return Number.isFinite(value) && value > SCALE_EPSILON;
}

/**
 * Exact analytic colliders for the editor primitives. Returns null when the
 * scale makes the analytic shape impossible (e.g. a squashed sphere), so the
 * caller can use the real mesh instead.
 */
function primitiveShapes(type, scale) {
  const sx = Math.abs(scale.x);
  const sy = Math.abs(scale.y);
  const sz = Math.abs(scale.z);
  if (!isUsableExtent(sx) || !isUsableExtent(sy) || !isUsableExtent(sz)) return null;

  switch (type) {
    case 'cube':
      return [RAPIER.ColliderDesc.cuboid(0.5 * sx, 0.5 * sy, 0.5 * sz)];
    case 'plane':
      // createPrimitiveObject builds a 1 x 0.08 x 1 slab for floors.
      return [RAPIER.ColliderDesc.cuboid(0.5 * sx, 0.04 * sy, 0.5 * sz)];
    case 'sphere':
      if (!nearlyEqual(sx, sy) || !nearlyEqual(sy, sz)) return null;
      return [RAPIER.ColliderDesc.ball(0.5 * sx)];
    case 'cylinder':
      if (!nearlyEqual(sx, sz)) return null;
      return [RAPIER.ColliderDesc.cylinder(0.5 * sy, 0.5 * sx)];
    case 'cone':
      if (!nearlyEqual(sx, sz)) return null;
      return [RAPIER.ColliderDesc.cone(0.5 * sy, 0.5 * sx)];
    default:
      return null;
  }
}

/** One entry per mesh (or per instance of an InstancedMesh). */
function collectParts(meshes, { toLocal, worldBaked, scale }) {
  const parts = [];
  const scaleVector = scale;

  const append = (geometry, matrix) => {
    const position = geometry.attributes?.position;
    if (!position) return 0;
    const index = geometry.index;
    const vertexCount = position.count;
    const elements = matrix.elements;
    const part = { vertices: [], indices: [] };
    for (let i = 0; i < vertexCount; i += 1) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const wx = elements[0] * x + elements[4] * y + elements[8] * z + elements[12];
      const wy = elements[1] * x + elements[5] * y + elements[9] * z + elements[13];
      const wz = elements[2] * x + elements[6] * y + elements[10] * z + elements[14];
      part.vertices.push(wx * scaleVector.x, wy * scaleVector.y, wz * scaleVector.z);
    }
    if (index) {
      for (let i = 0; i < index.count; i += 1) part.indices.push(index.getX(i));
    } else {
      for (let i = 0; i < vertexCount; i += 1) part.indices.push(i);
    }
    if (part.indices.length < 3) return 0;
    parts.push(part);
    return part.indices.length / 3;
  };

  for (const mesh of meshes) {
    const meshMatrix = worldBaked
      ? new THREE.Matrix4().copy(mesh.matrixWorld)
      : new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld);

    if (mesh.isInstancedMesh && mesh.instanceMatrix?.array) {
      const array = mesh.instanceMatrix.array;
      const count = mesh.count ?? Math.floor(array.length / 16);
      for (let i = 0; i < count; i += 1) {
        const instance = new THREE.Matrix4().fromArray(array, i * 16);
        append(mesh.geometry, new THREE.Matrix4().multiplyMatrices(meshMatrix, instance));
      }
    } else {
      append(mesh.geometry, meshMatrix);
    }
  }
  return parts;
}

/**
 * Identity of a local-frame collider: same geometry, same local matrices and
 * same baked scale produce the same triangles, whichever placement owns them.
 */
function soupKey(meshes, toLocal, scale) {
  const matrix = new THREE.Matrix4();
  const round = (value) => Math.round(value * 1e5) / 1e5 + 0;
  const parts = meshes.map((mesh) => {
    matrix.multiplyMatrices(toLocal, mesh.matrixWorld);
    const instances = mesh.isInstancedMesh ? mesh.count : 0;
    return `${mesh.geometry.uuid}:${instances}:${matrix.elements.map(round).join(',')}`;
  });
  return `${parts.join('|')}@${round(scale.x)},${round(scale.y)},${round(scale.z)}`;
}

function convexHullFromPart(part) {
  if (part.vertices.length < 12) return null;
  const points = new Float32Array(part.vertices);
  const desc = RAPIER.ColliderDesc.convexHull(points);
  return desc ?? null;
}

function boundsCuboid(vertices) {
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    minX = Math.min(minX, vertices[i]); maxX = Math.max(maxX, vertices[i]);
    minY = Math.min(minY, vertices[i + 1]); maxY = Math.max(maxY, vertices[i + 1]);
    minZ = Math.min(minZ, vertices[i + 2]); maxZ = Math.max(maxZ, vertices[i + 2]);
  }
  if (!Number.isFinite(minX)) return null;
  return RAPIER.ColliderDesc
    .cuboid((maxX - minX) / 2, (maxY - minY) / 2, (maxZ - minZ) / 2)
    .setTranslation((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
}

function configure(desc, mode) {
  if (mode === 'dynamic') {
    desc.setFriction(0.7);
    desc.setRestitution(0.02);
    desc.setDensity(1);
    desc.setCollisionGroups?.(COLLISION_GROUPS.prop);
  } else {
    desc.setFriction(0.9);
    desc.setRestitution(0);
    desc.setCollisionGroups?.(COLLISION_GROUPS.world);
  }
  return desc;
}

/**
 * Builds everything needed to create a rigid body for a placement.
 * Returns null when the placement has no collidable geometry.
 */
export function buildColliderBlueprint(placement, { mode = 'static' } = {}) {
  const root = placement?.root;
  if (!root) return null;
  const meshes = collidableMeshes(root);
  if (!meshes.length) return null;

  root.updateWorldMatrix(true, true);
  const worldMatrix = root.matrixWorld;
  const { position, quaternion, scale } = decomposeMatrix(worldMatrix);

  // A static collider can live in world space when local space cannot represent
  // the transform exactly; a dynamic body needs a local frame, so shear is
  // accepted there (Rapier decomposes the body transform the same way).
  const worldBaked = mode === 'static' && !isExactTrs(worldMatrix);
  const bodyPosition = worldBaked ? new THREE.Vector3() : position.clone();
  const bodyQuaternion = worldBaked ? new THREE.Quaternion() : quaternion.clone();
  const toLocal = new THREE.Matrix4().copy(worldMatrix).invert();
  const bakeScale = worldBaked ? new THREE.Vector3(1, 1, 1) : scale.clone();
  const descs = [];

  // Analytic primitives assume a clean TRS transform; a sheared parent falls
  // through to the exact mesh path instead.
  const analytic = placement.primitiveType && isExactTrs(worldMatrix)
    ? primitiveShapes(placement.primitiveType, bakeScale)
    : null;
  if (analytic) {
    for (const desc of analytic) descs.push(configure(desc, mode));
  }

  let triangles = 0;
  if (!descs.length && mode === 'static') {
    // Static imported meshes: shared between identical placements and simplified.
    const build = () => mergeParts(collectParts(meshes, { toLocal, worldBaked, scale: bakeScale }));
    const soup = worldBaked ? prepareStaticSoup(build()) : cachedStaticSoup(soupKey(meshes, toLocal, bakeScale), build);
    if (soup.triangles > 0) {
      descs.push(configure(RAPIER.ColliderDesc.trimesh(soup.vertices, soup.indices, TRIMESH_FLAGS), mode));
      triangles = soup.triangles;
    }
  }

  if (!descs.length && mode === 'dynamic') {
    // Rapier cannot pair two triangle meshes; convex hulls keep props solid.
    const parts = collectParts(meshes, { toLocal, worldBaked, scale: bakeScale });
    triangles = parts.reduce((total, part) => total + part.indices.length / 3, 0);
    for (const part of parts) {
      const hull = convexHullFromPart(part);
      if (hull) descs.push(configure(hull, mode));
      else if (part.vertices.length) {
        const fallback = boundsCuboid(part.vertices);
        if (fallback) descs.push(configure(fallback, mode));
      }
    }
  }

  if (!descs.length) return null;

  return {
    descs,
    bodyPosition,
    bodyQuaternion,
    scale: scale.clone(),
    worldBaked,
    triangles,
    meshes: meshes.length,
  };
}
