import * as THREE from 'three';

/**
 * MAP SPAWN
 *
 * Every map has exactly one spawn: a small green cube the author can drag like
 * any other part. It exists in edit mode only — play mode hides it and drops the
 * player's feet on it, so moving the cube is how the level's start point is set.
 * There is no ribbon button for it: the editor adds one automatically when the
 * map has none, and the player falls back to the world origin without it.
 */

export const SPAWN_COLOR = { fill: 0x2fd88a, edge: 0x7dffc4 };

/** Player capsule centre above the spawn point (feet), matching the physics capsule. */
export const SPAWN_EYE_OFFSET = 0.85;

/** A small cube sitting on the floor whose origin is the spawn point itself. */
export function createSpawnObject() {
  const root = new THREE.Group();
  root.name = 'Spawn';
  const geometry = new THREE.BoxGeometry(0.6, 0.6, 0.6);
  // Lifted so the cube rests on the surface the spawn point sits on.
  geometry.translate(0, 0.3, 0);
  const fill = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: SPAWN_COLOR.fill,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  fill.userData.spawnMarker = true;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: SPAWN_COLOR.edge, transparent: true, opacity: 1 }),
  );
  edges.userData.spawnMarker = true;
  root.add(fill, edges);
  return root;
}
