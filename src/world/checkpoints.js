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

function cssColor(color) {
  return `#${new THREE.Color(color).getHexString()}`;
}

/** A numbered sprite so the route order is readable from a distance. */
function numberSprite(index, color = CHECKPOINT_COLOR) {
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
  context.strokeStyle = cssColor(color);
  context.stroke();
  context.fillStyle = cssColor(new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55));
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
export function createCheckpointObject(index = 1, color = CHECKPOINT_COLOR) {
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

  const number = normalizeCheckpointIndex(index, 1);
  const sprite = numberSprite(number, CHECKPOINT_COLOR);
  sprite.userData.checkpointNumber = true;

  root.add(disc, ring, post, sprite);
  root.userData.checkpoint = true;
  root.userData.markerColor = CHECKPOINT_COLOR;
  root.userData.markerNumber = number;
  if (color !== CHECKPOINT_COLOR) setCheckpointColor(root, color, number);
  return root;
}

/**
 * Rewrites the number on an existing marker (order changed in Properties). The
 * colour defaults to the one the marker already wears.
 */
export function setCheckpointNumber(root, index, color = root?.userData?.markerColor ?? CHECKPOINT_COLOR) {
  if (!root) return;
  const sprite = root.children.find((child) => child.userData?.checkpointNumber);
  if (!sprite) return;
  const number = normalizeCheckpointIndex(index, 1);
  const next = numberSprite(number, color);
  root.userData.markerNumber = number;
  sprite.material.map?.dispose();
  sprite.material.dispose();
  sprite.material = next.material;
  sprite.userData.checkpointNumber = true;
}

/**
 * Tints ring, disc, post and number with a monster's route colour. A no-op when
 * the marker already wears that colour and number, so it is cheap to call often.
 */
export function setCheckpointColor(root, color, index) {
  if (!root) return;
  const number = normalizeCheckpointIndex(index, 1);
  if (root.userData.markerColor === color && root.userData.markerNumber === number) return;
  const recolor = root.userData.markerColor !== color;
  root.userData.markerColor = color;
  if (recolor) {
    root.traverse((child) => {
      if (child.userData?.checkpointMarker) child.material.color.setHex(color);
    });
  }
  setCheckpointNumber(root, number, color);
}
