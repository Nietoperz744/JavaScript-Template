import * as THREE from 'three';

/**
 * PATROL CHECKPOINTS
 *
 * A checkpoint is an editor-only marker with a number. Placed in the world and
 * numbered in order, the markers form the route a monster walks when it is not
 * chasing the player. They are hidden during play, exactly like entry points.
 */

export const CHECKPOINT_COLOR = 0xffc247;

export function normalizeCheckpointIndex(value, fallback = 1) {
  const index = Math.round(Number(value));
  if (!Number.isFinite(index)) return fallback;
  return THREE.MathUtils.clamp(index, 1, 999);
}

/** A numbered sprite so the route order is readable from a distance. */
function numberSprite(index) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, size, size);
  context.beginPath();
  context.arc(size / 2, size / 2, size * 0.4, 0, Math.PI * 2);
  context.fillStyle = 'rgba(24, 20, 10, 0.82)';
  context.fill();
  context.lineWidth = 7;
  context.strokeStyle = '#ffc247';
  context.stroke();
  context.fillStyle = '#ffe6a8';
  context.font = `bold ${index > 99 ? 46 : 60}px ui-sans-serif, system-ui, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(index), size / 2, size / 2 + 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  }));
  sprite.scale.set(0.8, 0.8, 1);
  sprite.position.y = 1.5;
  sprite.renderOrder = 20;
  // Editor markers must never take part in picking, sound-occlusion rays or the
  // monster's line-of-sight casts; a Sprite would also need a camera to raycast.
  sprite.raycast = () => {};
  return sprite;
}

/**
 * Ground ring plus floating number. The group origin sits on the floor so the
 * marker can be dragged with the usual tools without hovering.
 */
export function createCheckpointObject(index = 1) {
  const root = new THREE.Group();
  root.name = 'Checkpoint';

  const ringGeometry = new THREE.TorusGeometry(0.62, 0.045, 8, 32);
  const ring = new THREE.Mesh(
    ringGeometry,
    new THREE.MeshBasicMaterial({ color: CHECKPOINT_COLOR, transparent: true, opacity: 0.95 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.userData.checkpointMarker = true;

  const discGeometry = new THREE.CircleGeometry(0.6, 28);
  const disc = new THREE.Mesh(
    discGeometry,
    new THREE.MeshBasicMaterial({
      color: CHECKPOINT_COLOR,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.02;
  disc.userData.checkpointMarker = true;

  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: CHECKPOINT_COLOR, transparent: true, opacity: 0.55 }),
  );
  post.position.y = 0.55;
  post.userData.checkpointMarker = true;

  const sprite = numberSprite(normalizeCheckpointIndex(index, 1));
  sprite.userData.checkpointNumber = true;

  root.add(disc, ring, post, sprite);
  root.userData.checkpoint = true;
  return root;
}

/** Rewrites the number on an existing marker (order changed in Properties). */
export function setCheckpointNumber(root, index) {
  if (!root) return;
  const sprite = root.children.find((child) => child.userData?.checkpointNumber);
  if (!sprite) return;
  const next = numberSprite(normalizeCheckpointIndex(index, 1));
  sprite.material.map?.dispose();
  sprite.material.dispose();
  sprite.material = next.material;
  sprite.userData.checkpointNumber = true;
}
