import * as THREE from 'three';

/**
 * Roblox-style PointLight and SpotLight objects.
 *
 * Light properties mirror Roblox Studio:
 *   Enabled, Color, Brightness, Range, Shadows  (both)
 *   Face, Angle                                 (SpotLight only)
 *
 * The visible marker and the range/angle helper only show while editing; the
 * Three.js light itself stays in the scene in both modes.
 */

/** Flicker presets, played back by the atmosphere's LightDirector (src/atmosphere). */
export const LIGHT_FLICKERS = ['none', 'subtle', 'candle', 'neon', 'buzz', 'broken'];

export const LIGHT_LABELS = {
  point: 'PointLight',
  spot: 'SpotLight',
};

export const LIGHT_FACES = ['Front', 'Back', 'Left', 'Right', 'Top', 'Bottom'];

const FACE_DIRECTIONS = {
  Front: [0, 0, -1],
  Back: [0, 0, 1],
  Left: [-1, 0, 0],
  Right: [1, 0, 0],
  Top: [0, 1, 0],
  Bottom: [0, -1, 0],
};

const HELPER_COLOR = 0xffcf70;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hexColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

export function createLightConfig(type = 'point') {
  const spot = type === 'spot';
  return {
    type: spot ? 'spot' : 'point',
    enabled: true,
    color: '#ffffff',
    brightness: 1,
    range: spot ? 16 : 8,
    shadows: false,
    angle: 90,
    face: 'Front',
    flicker: 'subtle',
  };
}

/** Three.js candela for a Roblox Brightness: keeps the same visual weight at Range. */
export function lightBaseIntensity(config) {
  return config.brightness * (config.type === 'spot' ? 18 : 12);
}

export function normalizeLight(raw, fallbackType = 'point') {
  const type = raw?.type === 'spot' ? 'spot' : raw?.type === 'point' ? 'point' : fallbackType === 'spot' ? 'spot' : 'point';
  const base = createLightConfig(type);
  return {
    type,
    enabled: raw?.enabled !== false,
    color: hexColor(raw?.color, base.color),
    brightness: clamp(Number(raw?.brightness ?? base.brightness) || 0, 0, 20),
    range: clamp(Number(raw?.range ?? base.range) || base.range, 0.1, 300),
    shadows: Boolean(raw?.shadows),
    angle: clamp(Number(raw?.angle ?? base.angle) || 0, 0, 180),
    face: LIGHT_FACES.includes(raw?.face) ? raw.face : base.face,
    flicker: LIGHT_FLICKERS.includes(raw?.flicker) ? raw.flicker : base.flicker,
  };
}

function faceDirection(face) {
  const [x, y, z] = FACE_DIRECTIONS[face] ?? FACE_DIRECTIONS.Front;
  return new THREE.Vector3(x, y, z);
}

function lineMaterial() {
  return new THREE.LineBasicMaterial({
    color: HELPER_COLOR,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) material.dispose();
    }
  });
  object.removeFromParent();
}

/** The part or model a light is parented to; lights and triggers never host lights. */
export function lightParent(root) {
  const parent = root?.parent;
  const placement = parent?.userData?.editorPlacement;
  if (!placement || placement.isLight || placement.isTrigger || placement.isEntryPoint) return null;
  return parent;
}

/**
 * Bounds of a light's parent in that parent's local space, ignoring editor
 * helpers (the light's own marker/range ghost or a nested trigger volume).
 */
export function parentLocalBounds(root) {
  const parent = root?.parent;
  if (!parent) return null;
  parent.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const matrix = new THREE.Matrix4();
  const local = new THREE.Box3();
  const box = new THREE.Box3();
  const walk = (object) => {
    for (const child of object.children) {
      if (child.userData.lightHelper || child.userData.triggerVolume || child.userData.soundEmitter) continue;
      if (child.isMesh && child.geometry) {
        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        if (child.geometry.boundingBox) {
          local.copy(child.geometry.boundingBox);
          matrix.multiplyMatrices(inverse, child.matrixWorld);
          local.applyMatrix4(matrix);
          box.union(local);
        }
      }
      walk(child);
    }
  };
  walk(parent);
  return box.isEmpty() ? null : box;
}

/** Centre of the chosen face on a parent's local bounds: where a nested spot mounts. */
export function faceAnchor(bounds, face) {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const direction = faceDirection(face);
  if (direction.x) center.x += (direction.x * size.x) / 2;
  if (direction.y) center.y += (direction.y * size.y) / 2;
  if (direction.z) center.z += (direction.z * size.z) / 2;
  return center;
}

/** Range ghost for a point light: three great circles so it reads in 3D. */
function pointHelper(range) {
  const group = new THREE.Group();
  group.userData.lightHelper = true;
  const material = lineMaterial();
  const segments = 56;
  const circles = [
    (angle) => new THREE.Vector3(Math.cos(angle) * range, 0, Math.sin(angle) * range),
    (angle) => new THREE.Vector3(Math.cos(angle) * range, Math.sin(angle) * range, 0),
    (angle) => new THREE.Vector3(0, Math.cos(angle) * range, Math.sin(angle) * range),
  ];
  for (const build of circles) {
    const points = [];
    for (let index = 0; index <= segments; index += 1) {
      points.push(build((index / segments) * Math.PI * 2));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    group.add(new THREE.Line(geometry, material));
  }
  return group;
}

/** Cone ghost for a spot light: apex, four edges and the end ring. */
function spotHelper(range, angle, face) {
  const group = new THREE.Group();
  group.userData.lightHelper = true;
  const direction = faceDirection(face);
  const half = Math.min(Math.PI / 2, Math.max(0.01, THREE.MathUtils.degToRad(angle) / 2));
  const radius = Math.tan(half) * range;
  const up = Math.abs(direction.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(direction, up).normalize();
  const v = new THREE.Vector3().crossVectors(direction, u).normalize();
  const material = lineMaterial();
  const apex = direction.clone().multiplyScalar(0.08);
  const end = (angleRad) => direction.clone().multiplyScalar(range)
    .addScaledVector(u, Math.cos(angleRad) * radius)
    .addScaledVector(v, Math.sin(angleRad) * radius);

  for (let quarter = 0; quarter < 4; quarter += 1) {
    const geometry = new THREE.BufferGeometry().setFromPoints([apex, end((quarter * Math.PI) / 2)]);
    group.add(new THREE.Line(geometry, material));
  }

  const ring = [];
  for (let index = 0; index <= 56; index += 1) ring.push(end((index / 56) * Math.PI * 2));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), material));
  return group;
}

function buildHelper(root, config) {
  const state = root.userData.lightState;
  const key = `${config.type}|${config.range}|${config.angle}|${config.face}`;
  if (state.helper && state.helperKey === key) {
    state.helper.visible = state.editing;
    return;
  }
  if (state.helper) disposeObject(state.helper);
  state.helperKey = key;
  state.helper = config.type === 'spot'
    ? spotHelper(config.range, config.angle, config.face)
    : pointHelper(config.range);
  state.helper.visible = state.editing;
  root.add(state.helper);
}

function buildMarker(root, config) {
  const state = root.userData.lightState;
  if (!state.marker) {
    const marker = new THREE.Group();
    marker.userData.lightHelper = true;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 14, 10),
      new THREE.MeshBasicMaterial({ color: config.color }),
    );
    bulb.userData.lightBulb = true;
    const shell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.2, 0),
      new THREE.MeshBasicMaterial({ color: HELPER_COLOR, wireframe: true, transparent: true, opacity: 0.7 }),
    );
    marker.add(bulb, shell);
    state.marker = marker;
    root.add(marker);
  }
  state.marker.children[0]?.material.color.set(config.color);
  state.marker.visible = state.editing;
}

function ensureLight(root, type) {
  const state = root.userData.lightState;
  if (state.light && state.light.userData.lightType === type) return state.light;
  if (state.light) {
    if (state.light.target) state.light.target.removeFromParent();
    state.light.removeFromParent();
  }
  const light = type === 'spot'
    ? new THREE.SpotLight(0xffffff, 1, 16, Math.PI / 4, 0.16, 2)
    : new THREE.PointLight(0xffffff, 1, 8, 2);
  light.userData.lightType = type;
  light.name = 'Light';
  if (type === 'spot') {
    light.target = new THREE.Object3D();
    light.target.name = 'LightTarget';
    root.add(light.target);
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.near = 0.1;
    light.shadow.bias = -0.0015;
    light.shadow.normalBias = 0.02;
    light.shadow.focus = 1;
  } else {
    light.shadow.mapSize.set(512, 512);
    light.shadow.bias = -0.004;
    light.shadow.normalBias = 0.03;
  }
  root.add(light);
  state.light = light;
  return light;
}

/** Applies a Roblox light config to an existing light object. */
export function applyLightConfig(root, rawConfig, editing = true) {
  if (!root?.userData?.lightState) return null;
  const state = root.userData.lightState;
  const config = normalizeLight(rawConfig, state.config?.type ?? 'point');
  state.config = config;
  state.editing = Boolean(editing);

  const light = ensureLight(root, config.type);
  light.color.set(config.color);
  // Roblox Brightness is relative to a default light; Three.js uses physical
  // units, so scale it to keep the same visual weight at Range.
  light.intensity = lightBaseIntensity(config);
  light.distance = config.range;
  light.decay = 2;
  light.castShadow = config.shadows;
  light.visible = config.enabled;
  if (config.type === 'spot') {
    const direction = faceDirection(config.face);
    light.angle = Math.min(Math.PI / 2, Math.max(0.01, THREE.MathUtils.degToRad(config.angle) / 2));
    light.penumbra = 0.16;
    // Nested in a part or model a spot sits on the chosen face and shines out of
    // it; loose in the world it stays where the move tool put it.
    const bounds = lightParent(root) ? parentLocalBounds(root) : null;
    if (bounds) root.position.copy(faceAnchor(bounds, config.face));
    light.position.set(0, 0, 0);
    light.target.position.copy(direction).multiplyScalar(Math.max(1, config.range * 0.5));
    light.target.updateMatrixWorld();
    light.shadow.camera.updateProjectionMatrix?.();
  } else {
    light.position.set(0, 0, 0);
  }

  buildMarker(root, config);
  buildHelper(root, config);
  return config;
}

export function createLightObject(rawConfig, { editing = true } = {}) {
  const root = new THREE.Group();
  const config = normalizeLight(rawConfig, rawConfig?.type ?? 'point');
  root.name = LIGHT_LABELS[config.type] ?? 'Light';
  root.userData.lightState = {
    config,
    light: null,
    target: null,
    marker: null,
    helper: null,
    editing: Boolean(editing),
  };
  applyLightConfig(root, config, editing);
  return root;
}

export function setLightHelperVisible(root, visible) {
  const state = root?.userData?.lightState;
  if (!state) return;
  state.editing = Boolean(visible);
  if (state.marker) state.marker.visible = state.editing;
  if (state.helper) state.helper.visible = state.editing;
}

/** Short Explorer/Properties description, e.g. "SpotLight · Front · 16". */
export function describeLight(raw) {
  const config = normalizeLight(raw);
  if (config.type === 'spot') return `SpotLight · ${config.face} · ${config.range}`;
  return `PointLight · ${config.range}`;
}
