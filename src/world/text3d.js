import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import typeface from 'three/examples/fonts/helvetiker_bold.typeface.json';

/**
 * 3D TEXT
 *
 * Turns a typed string into extruded letters that live in the world like any
 * other part: one Group with a centred, bottom-anchored block of geometry, so
 * the move/rotate/scale gizmo, snapping, materials and colours all apply
 * unchanged.
 *
 * The font is the typeface JSON bundled with Three.js, parsed once per session.
 */

const font = new FontLoader().parse(typeface);

export const TEXT_MAX_LENGTH = 400;

export function normalizeTextConfig(raw) {
  const fallback = { text: 'Text', size: 1, depth: 0.25 };
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const text = String(raw.text ?? '')
    .replace(/\r\n?/g, '\n')
    .slice(0, TEXT_MAX_LENGTH);
  const size = Number(raw.size);
  const depth = Number(raw.depth);
  return {
    text: text.trim() ? text : fallback.text,
    size: Number.isFinite(size) ? THREE.MathUtils.clamp(size, 0.1, 50) : fallback.size,
    depth: Number.isFinite(depth) ? THREE.MathUtils.clamp(depth, 0.01, 20) : fallback.depth,
  };
}

export function describeText(raw) {
  const config = normalizeTextConfig(raw);
  const firstLine = config.text.split('\n').find((line) => line.trim()) ?? 'Text';
  return firstLine.trim().slice(0, 40);
}

/** One line of letters, centred on x/z with its baseline at y = 0. */
function lineGeometry(line, config) {
  const geometry = new TextGeometry(line, {
    font,
    size: config.size,
    depth: config.depth,
    curveSegments: 5,
    bevelEnabled: true,
    bevelThickness: Math.max(0.002, config.depth * 0.14),
    bevelSize: Math.max(0.002, config.size * 0.014),
    bevelOffset: 0,
    bevelSegments: 2,
  });
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) {
    geometry.translate(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);
  }
  return geometry;
}

/**
 * Builds the placement root. The block is centred vertically as well, matching
 * editor primitives (a cube's position is its centre, not its base).
 */
export function createTextObject(rawConfig) {
  const config = normalizeTextConfig(rawConfig);
  const group = new THREE.Group();
  group.name = 'Text';

  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.04 });
  const lines = config.text.split('\n').map((line) => line.replace(/\s+$/, ''));
  const lineHeight = config.size * 1.32;
  const meshes = [];

  lines.forEach((line, index) => {
    if (!line.trim()) return;
    const mesh = new THREE.Mesh(lineGeometry(line, config), material);
    mesh.position.y = -index * lineHeight;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshes.push(mesh);
  });

  if (!meshes.length) return group;
  group.add(...meshes);
  group.updateMatrixWorld(true);

  const box = new THREE.Box3();
  for (const mesh of meshes) box.expandByObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  for (const mesh of meshes) mesh.position.y -= center.y;

  return group;
}
