import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { AssetImporter } from '../assets/AssetImporter.js';
import { cloneModelRoot } from '../assets/AssetFactory.js';
import { AssetPanel } from '../ui/AssetPanel.js';
import { MaterialManager } from '../ui/MaterialManager.js';
import { TriggerPanel } from '../ui/TriggerPanel.js';
import { TRIGGER_MODES, applyTriggerAppearance, createEntryPointObject, createTriggerConfig, createTriggerObject, describeTrigger, normalizeTrigger } from './triggers.js';
import { createCheckpointObject, normalizeCheckpointIndex, setCheckpointNumber } from './checkpoints.js';
import { isMonsterPlacement, monsterLabel, resolveRoutes } from './monsterRoutes.js';
import { SPAWN_EYE_OFFSET, createSpawnObject } from './spawn.js';
import { MONSTER_DEFAULTS, describeMonster, normalizeMonster } from './monsters.js';
import { SOUND_COLOR, createSoundEmitterConfig, createSoundEmitterObject, describeSoundEmitter, normalizeSoundEmitter } from './sounds.js';
import { normalizeAnimationConfig } from '../animation/AnimationSystem.js';
import { BUILTIN_SOUNDS, soundLabel, listAudioClips, saveAudioClip } from '../audio/clips.js';
import {
  LIGHT_FACES,
  LIGHT_FLICKERS,
  LIGHT_LABELS,
  applyLightConfig,
  createLightConfig,
  createLightObject,
  faceAnchor,
  normalizeLight,
  parentLocalBounds,
  setLightHelperVisible,
} from './lights.js';
import { applyDecal, defaultTexture, disposeDecal, TEXTURE_FACES } from './decals.js';
import { MaterialThumbnails } from '../ui/materialThumbnails.js';
import { PART_MATERIALS, createTextureId } from './materials.js';
import { fetchRobloxImage, parseAssetId } from './robloxAssets.js';
import { saveRepoLayout } from '../assets/repoLibrary.js';
import { createTextObject, describeText, normalizeTextConfig } from './text3d.js';
import { normalizeCarryTurn } from '../game/CarrySystem.js';

const STORAGE_KEY = 'browser-game-world-layout';
const MAX_HISTORY = 200;
const SELECTION_COLOR = 0x4d8fd6;
const HOVER_COLOR = 0x9fc7ee;

export const PRIMITIVE_LABELS = {
  cube: 'Block',
  sphere: 'Ball',
  cylinder: 'Cylinder',
  cone: 'Cone',
  wedge: 'Wedge',
  cornerWedge: 'Corner Wedge',
  plane: 'Baseplate',
};

const RIBBON_LABELS = {
  cube: 'BLOCK',
  sphere: 'BALL',
  cylinder: 'CYLINDER',
  cone: 'CONE',
  wedge: 'WEDGE',
  cornerWedge: 'CORNER',
  plane: 'PLATE',
};

export const DEFAULT_COLORS = {
  cube: '#b8c5ce',
  sphere: '#b8c5ce',
  cylinder: '#b8c5ce',
  cone: '#b8c5ce',
  wedge: '#b8c5ce',
  cornerWedge: '#b8c5ce',
  plane: '#7d9b78',
  gltf: '#ffffff',
};

/** Classic BrickColor swatches, for quick part recolouring. */
export const BRICK_COLORS = [
  '#f2f3f3', '#a3a2a5', '#635f62', '#16191f',
  '#c4281c', '#d25a21', '#f5cd30', '#4b974b',
  '#287f47', '#0d69ac', '#04afec', '#6b327c',
  '#7c5c46', '#694028', '#e68eb2', '#aa00aa',
];

const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"';

export const PART_ICONS = {
  cube: svg(`<path d="M12 2.8 20.4 7.4v9.2L12 21.2 3.6 16.6V7.4z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="m3.6 7.4 8.4 4.6 8.4-4.6M12 12v9.2" ${stroke} stroke-opacity=".85"/>`),
  sphere: svg(`<circle cx="12" cy="12" r="8.2" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4"/><ellipse cx="9.3" cy="9.3" rx="2.3" ry="1.7" fill="currentColor" fill-opacity=".4"/>`),
  cylinder: svg(`<path d="M4.8 6.6v10.8c0 1.7 3.2 3 7.2 3s7.2-1.3 7.2-3V6.6" fill="currentColor" fill-opacity=".14"/><ellipse cx="12" cy="6.6" rx="7.2" ry="3" ${stroke}/><path d="M4.8 6.6v10.8c0 1.7 3.2 3 7.2 3s7.2-1.3 7.2-3V6.6" ${stroke}/>`),
  cone: svg(`<path d="M12 3.2 19.2 17.4c0 1.6-3.2 2.9-7.2 2.9s-7.2-1.3-7.2-2.9z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><ellipse cx="12" cy="17.4" rx="7.2" ry="2.9" ${stroke} stroke-opacity=".45"/>`),
  wedge: svg(`<path d="M3.6 19.6V7.4l16.8 12.2z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M3.6 19.6h16.8" ${stroke} stroke-opacity=".5"/>`),
  cornerWedge: svg(`<path d="M12 3.4 20.4 19.9H3.6z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 3.4v16.5" ${stroke} stroke-opacity=".45"/>`),
  plane: svg(`<path d="M2.6 15.2 12 9.6l9.4 5.6L12 20.8z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`),
};

const MODEL_ICON = svg(`<path d="M12 3.2 20 12l-8 8.8L4 12z" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`);

const FOLDER_ICON = svg(`<path d="M2.8 6.6h6.3l2 2.2h10.1v9.6H2.8z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M2.8 6.6V4.8h5.6l1.5 1.5" ${stroke}/>`);

const DEFAULT_FOLDER_COLOR = '#d9b45c';

const WORKSPACE_ICON = svg(`<rect x="3.2" y="3.2" width="17.6" height="17.6" ${stroke}/><path d="M3.2 9.4h17.6M9.4 9.4v11.4" ${stroke} stroke-opacity=".55"/>`);
const LIGHTING_ICON = svg(`<circle cx="12" cy="12" r="4.4" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.4"/><path d="M12 2.6v2.4M12 19v2.4M2.6 12h2.4M19 12h2.4M5.4 5.4l1.7 1.7M16.9 16.9l1.7 1.7M18.6 5.4l-1.7 1.7M7.1 16.9l-1.7 1.7" ${stroke}/>`);
const MATERIAL_ICON = svg(`<path d="M12 2.8 21 8.4 12 14 3 8.4z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M3 8.4v7.2L12 21.2l9-5.6V8.4M12 14v7.2" ${stroke}/>`);
const TRIGGER_ICON = svg(`<path d="M4.6 6.4 12 2.6l7.4 3.8v9.4L12 21.4 4.6 17.2z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M13.4 6.8 9 13h2.7l-1.1 4.6 4.6-6.4h-2.8z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>`);
const TRIGGER_SETTINGS_ICON = svg(`<path d="M5 6.4h14M5 12h14M5 17.6h14" ${stroke}/><circle cx="9" cy="6.4" r="2" fill="currentColor" fill-opacity=".35" stroke="currentColor" stroke-width="1.4"/><circle cx="15" cy="12" r="2" fill="currentColor" fill-opacity=".35" stroke="currentColor" stroke-width="1.4"/><circle cx="9" cy="17.6" r="2" fill="currentColor" fill-opacity=".35" stroke="currentColor" stroke-width="1.4"/>`);
const TELEPORT_ICON = svg(`<path d="M3.6 7.2 8.6 4.4l5 2.8v7.2l-5 2.8-5-2.8z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M13.6 12h7M17.8 9.2 20.6 12l-2.8 2.8" ${stroke}/>`);
const TEXT_ICON = svg(`<path d="M4.4 5.4V3.6h15.2v1.8" ${stroke}/><path d="M12 3.6v16.8M8.8 20.4h6.4" ${stroke}/>`);
const CHECKPOINT_ICON = svg(`<circle cx="12" cy="12" r="7.4" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 1.8v2.4M12 19.8v2.4" ${stroke}/>`);
const MONSTER_ICON = svg(`<path d="M4.8 9.2 8 5.4h8l3.2 3.8v8.4H4.8z" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="9" cy="11.6" r="1.3" fill="currentColor"/><circle cx="15" cy="11.6" r="1.3" fill="currentColor"/><path d="M9.4 15.2h5.2M6.4 5.4 5 3M17.6 5.4 19 3" ${stroke}/>`);
const ENTRY_POINT_ICON = svg(`<path d="M12 3.4v10.8M8.4 10.6 12 14.2l3.6-3.6" ${stroke}/><path d="M4.4 17.2h15.2M4.4 20.2h15.2" ${stroke}/><circle cx="12" cy="3.4" r="1.6" fill="currentColor" fill-opacity=".4" stroke="currentColor" stroke-width="1.2"/>`);
const SPAWN_ICON = svg(`<path d="M12 4.2v9.2M8.6 10.4 12 13.8l3.4-3.4" ${stroke}/><circle cx="12" cy="15.6" r="2.6" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.4"/><path d="M5.4 20.4h13.2" ${stroke}/>`);
const SOUND_ICON = svg(`<path d="M4.2 9.4h3.2L12 5.6v12.8L7.4 14.6H4.2z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M15.4 8.2a5.2 5.2 0 0 1 0 7.6M18.2 5.6a8.8 8.8 0 0 1 0 12.8" ${stroke}/>`);
const ANIMATION_ICON = svg(`<circle cx="6" cy="17.4" r="2.4" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="1.3"/><circle cx="17.4" cy="6.4" r="2.4" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="1.3"/><path d="m8.2 16.2 7-7.8M11.4 12.4h3.2V8.4" ${stroke}/>`);
const POINT_LIGHT_ICON = svg(`<circle cx="12" cy="12" r="3.6" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="1.4"/><path d="M12 3v2.4M12 18.6V21M3.6 12h2.4M18 12h2.4M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" ${stroke}/>`);
const SPOT_LIGHT_ICON = svg(`<path d="M8.4 3.6h7.2l2.6 4.2H5.8z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10.6 8.4h2.8L6.6 20.4l-1.8-1z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`);

export { PART_MATERIALS };

const SERVICE_DEFS = [
  {
    id: 'workspace',
    name: 'Workspace',
    icon: WORKSPACE_ICON,
    hint: 'Holds every part in the world. Settings apply to the live scene and play mode.',
    props: [
      { key: 'gravity', label: 'Gravity', type: 'number', min: 0, max: 200, step: 0.1, value: 9.81 },
      { key: 'fieldOfView', label: 'FieldOfView', type: 'number', min: 30, max: 110, step: 1, value: 70 },
    ],
  },
  {
    id: 'lighting',
    name: 'Lighting',
    icon: LIGHTING_ICON,
    hint: 'Sun, sky, fog, shadows and exposure for the whole world.',
    props: [
      { key: 'technology', label: 'Technology', type: 'select', options: ['Voxel', 'ShadowMap', 'Future'], value: 'Future' },
      { key: 'brightness', label: 'Brightness', type: 'number', min: 0, max: 8, step: 0.1, value: 3.2 },
      { key: 'clockTime', label: 'ClockTime', type: 'number', min: 0, max: 24, step: 0.25, value: 13.5 },
      { key: 'geographicLatitude', label: 'Latitude', type: 'number', min: -90, max: 90, step: 1, value: 20 },
      { key: 'exposure', label: 'Exposure', type: 'number', min: 0.2, max: 3, step: 0.05, value: 1.15 },
      { key: 'shadowSoftness', label: 'ShadowSoftness', type: 'number', min: 0, max: 10, step: 0.5, value: 2 },
      { key: 'globalShadows', label: 'GlobalShadows', type: 'boolean', value: true },
      { key: 'ambient', label: 'Ambient', type: 'color', value: '#d9edff' },
      { key: 'outdoorAmbient', label: 'OutdoorAmbient', type: 'color', value: '#52604c' },
      { key: 'sunColor', label: 'ColorShift_Top', type: 'color', value: '#fff2d8' },
      { key: 'colorShiftBottom', label: 'ColorShift_Bottom', type: 'color', value: '#ffffff' },
      { key: 'shadowColor', label: 'ShadowColor', type: 'color', value: '#2a3440' },
      { key: 'environmentDiffuseScale', label: 'EnvDiffuseScale', type: 'number', min: 0, max: 2, step: 0.05, value: 1 },
      { key: 'environmentSpecularScale', label: 'EnvSpecularScale', type: 'number', min: 0, max: 2, step: 0.05, value: 1 },
      { key: 'skyColor', label: 'SkyColor', type: 'color', value: '#9bb9c8' },
      { key: 'fogColor', label: 'FogColor', type: 'color', value: '#9bb9c8' },
      { key: 'fogStart', label: 'FogStart', type: 'number', min: 0, max: 300, step: 1, value: 24 },
      { key: 'fogEnd', label: 'FogEnd', type: 'number', min: 1, max: 500, step: 1, value: 90 },
    ],
  },
  {
    id: 'material',
    name: 'MaterialService',
    icon: MATERIAL_ICON,
    hint: 'Built-in materials can be tinted here. Custom MaterialVariants with texture maps live in the Material Manager.',
    props: [
      { key: 'use2022Materials', label: 'Use2022Materials', type: 'boolean', value: true },
      ...Object.keys(PART_MATERIALS).map((name) => ({ key: `colors.${name}`, label: name, type: 'color', value: '#ffffff' })),
    ],
  },
];

const SERVICE_STORAGE_KEY = 'browser-game-services';
const PANEL_STORAGE_KEY = 'browser-game-panel-sizes';

function readPanelSizes() {
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_STORAGE_KEY) ?? 'null');
    return saved && typeof saved === 'object' ? saved : {};
  } catch (error) {
    return {};
  }
}

function defaultServiceSettings() {
  const settings = {};
  for (const service of SERVICE_DEFS) {
    settings[service.id] = {};
    for (const prop of service.props) settings[service.id][prop.key] = prop.value;
  }
  return settings;
}

function readServiceSettings() {
  const settings = defaultServiceSettings();
  try {
    const saved = JSON.parse(localStorage.getItem(SERVICE_STORAGE_KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      for (const service of SERVICE_DEFS) {
        if (!saved[service.id]) continue;
        for (const prop of service.props) {
          if (saved[service.id][prop.key] !== undefined) settings[service.id][prop.key] = saved[service.id][prop.key];
        }
      }
    }
  } catch (error) {
    console.warn('[Editor] Could not read service settings.', error);
  }
  return settings;
}

/** Shared with applyAppearance so every part follows MaterialService. */
let materialServiceSettings = defaultServiceSettings().material;

/** Set by the Game before the world loads, and by the editor on creation. */
let materialRegistry = null;

export function setMaterialRegistry(registry) {
  materialRegistry = registry ?? null;
}

export function getMaterialRegistry() {
  return materialRegistry;
}

export function setMaterialServiceSettings(settings) {
  materialServiceSettings = settings ?? defaultServiceSettings().material;
}

const TOOL_ICONS = {
  select: svg(`<path d="M6.4 3.4 19 11.6l-5.7 1.6-2.1 5.4z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`),
  translate: svg(`<path d="M12 3.4v17.2M3.4 12h17.2" ${stroke}/><path d="m9.4 6.4 2.6-2.6 2.6 2.6M9.4 17.6l2.6 2.6 2.6-2.6M6.4 9.4 3.8 12l2.6 2.6M17.6 9.4 20.2 12l-2.6 2.6" ${stroke}/>`),
  scale: svg(`<rect x="3.4" y="3.4" width="6.2" height="6.2" rx="1" ${stroke}/><path d="M14 20.6h6.6V14M20.6 3.4h0M20.6 3.4 13.6 10.4M15.4 3.4h5.2v5.2" ${stroke}/>`),
  rotate: svg(`<path d="M19.8 12a7.8 7.8 0 1 1-2.6-5.8" ${stroke}/><path d="M20.2 3.8v4.8h-4.8" ${stroke}/>`),
};

const ACTION_ICONS = {
  menu: svg(`<path d="M4 7h16M4 12h16M4 17h16" ${stroke}/>`),
  play: svg(`<path d="M8 5.4 18.4 12 8 18.6z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`),
  undo: svg(`<path d="M9.4 14.4 4.6 9.6l4.8-4.8" ${stroke}/><path d="M4.6 9.6h8.6a6 6 0 0 1 0 12h-3" ${stroke}/>`),
  redo: svg(`<path d="m14.6 14.4 4.8-4.8-4.8-4.8" ${stroke}/><path d="M19.4 9.6h-8.6a6 6 0 0 0 0 12h3" ${stroke}/>`),
  clone: svg(`<rect x="3.4" y="3.4" width="11.6" height="11.6" rx="1.4" ${stroke}/><path d="M8.8 18.4v.4a1.8 1.8 0 0 0 1.8 1.8h8.2a1.8 1.8 0 0 0 1.8-1.8v-8.2a1.8 1.8 0 0 0-1.8-1.8h-.4" ${stroke}/>`),
  delete: svg(`<path d="M4.6 6.6h14.8M9.4 6.6V4.4h5.2v2.2M6.8 6.6l.8 12.1a1.7 1.7 0 0 0 1.7 1.6h5.4a1.7 1.7 0 0 0 1.7-1.6l.8-12.1M10.2 10.4v6M13.8 10.4v6" ${stroke}/>`),
  save: svg(`<path d="M5 4.6h11l3.4 3.4v11.4H5z" ${stroke}/><path d="M8.4 4.6v5h7.2v-5M8.4 19.4v-5.6h7.2v5.6" ${stroke}/>`),
  group: svg(`<rect x="3.2" y="3.2" width="17.6" height="17.6" rx="2" ${stroke} stroke-dasharray="2.6 2.2"/><rect x="6.4" y="6.4" width="5" height="5" rx="1" fill="currentColor" fill-opacity=".4" stroke="currentColor" stroke-width="1.2"/><rect x="12.6" y="12.6" width="5" height="5" rx="1" fill="currentColor" fill-opacity=".4" stroke="currentColor" stroke-width="1.2"/>`),
  ungroup: svg(`<rect x="3.4" y="3.4" width="7.4" height="7.4" rx="1.4" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.3"/><rect x="13.2" y="13.2" width="7.4" height="7.4" rx="1.4" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.3"/><path d="m11.6 11.6 1.2 1.2M12.8 12.8 11.6 11.6" ${stroke}/>`),
  selectAll: svg(`<rect x="3.2" y="3.2" width="17.6" height="17.6" rx="2" ${stroke} stroke-dasharray="2.6 2.2"/><path d="m7.4 12.2 3.2 3.2 6-6.6" ${stroke}/>`),
  children: svg(`<path d="M12 3.2 18.6 9.6 12 16 5.4 9.6z" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 18.4v2.2M12 17.6v3M16 18.4v2.2" ${stroke}/>`),
  invert: svg(`<rect x="3.2" y="5.6" width="8" height="12.8" fill="currentColor" fill-opacity=".5" stroke="currentColor" stroke-width="1.3"/><rect x="12.8" y="5.6" width="8" height="12.8" ${stroke}/>`),
  rename: svg(`<path d="M4.4 19.6h15.2" ${stroke}/><path d="M6.6 16 15.4 7.2l2.4 2.4L8.9 18.5l-3.1.7z" ${stroke}/>`),
  zoom: svg(`<circle cx="11" cy="11" r="6.4" ${stroke}/><path d="m15.8 15.8 4 4M11 8.4v5.2M8.4 11h5.2" ${stroke}/>`),
  import: svg(`<path d="M12 3.6v10.4M8.4 10.4 12 14l3.6-3.6" ${stroke}/><path d="M4.6 15.6v3.2a1.6 1.6 0 0 0 1.6 1.6h11.6a1.6 1.6 0 0 0 1.6-1.6v-3.2" ${stroke}/>`),
  folder: svg(`<path d="M3.4 6.6h6.2l1.8 2.2h9.2v9.4H3.4z" ${stroke}/><path d="M3.4 6.6V5.2h5.4l1.4 1.4" ${stroke} stroke-opacity=".5"/>`),
  insert: svg(`<path d="M12 4.6v14.8M4.6 12h14.8" ${stroke}/>`),
  copy: svg(`<rect x="3.6" y="3.6" width="11" height="11" ${stroke}/><path d="M9.4 9.4h11v11h-11z" ${stroke}/>`),
  paste: svg(`<path d="M8.6 5.2H5.4v15.2h13.2V5.2h-3.2" ${stroke}/><rect x="8.6" y="3" width="6.8" height="4" ${stroke}/>`),
  assets: svg(`<rect x="3.4" y="3.4" width="7.4" height="7.4" rx="1.2" ${stroke}/><rect x="13.2" y="3.4" width="7.4" height="7.4" rx="1.2" ${stroke}/><rect x="3.4" y="13.2" width="7.4" height="7.4" rx="1.2" ${stroke}/><rect x="13.2" y="13.2" width="7.4" height="7.4" rx="1.2" ${stroke}/>`),
};

export const RIBBON_TABS = [
  ['home', 'HOME'],
  ['model', 'MODEL'],
  ['assets', 'ASSETS'],
];

export function readSavedLayout(fallback) {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : fallback;
  } catch (error) {
    console.warn('[Editor] Could not read saved layout. Using project layout.', error);
    return fallback;
  }
}

function geometryFromTriangles(triangles) {
  const positions = [];
  for (const [a, b, c] of triangles) positions.push(...a, ...b, ...c);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** 1×1×1 right wedge: vertical back face, slope descending toward +Z. */
function wedgeGeometry() {
  const A = [-0.5, -0.5, -0.5];
  const B = [0.5, -0.5, -0.5];
  const C = [0.5, -0.5, 0.5];
  const D = [-0.5, -0.5, 0.5];
  const E = [-0.5, 0.5, -0.5];
  const F = [0.5, 0.5, -0.5];
  return geometryFromTriangles([
    [A, B, C], [A, C, D],
    [A, F, B], [A, E, F],
    [E, C, F], [E, D, C],
    [A, D, E],
    [B, F, C],
  ]);
}

/** 1×1×1 corner wedge: square base, apex above one corner. */
function cornerWedgeGeometry() {
  const A = [-0.5, -0.5, -0.5];
  const B = [0.5, -0.5, -0.5];
  const C = [0.5, -0.5, 0.5];
  const D = [-0.5, -0.5, 0.5];
  const T = [-0.5, 0.5, -0.5];
  return geometryFromTriangles([
    [A, B, C], [A, C, D],
    [A, T, B], [B, T, C], [C, T, D], [D, T, A],
  ]);
}

export function createPrimitiveObject(type) {
  const root = new THREE.Group();
  root.name = type;
  let geometry;

  if (type === 'sphere') geometry = new THREE.SphereGeometry(0.5, 24, 16);
  else if (type === 'cylinder') geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  else if (type === 'cone') geometry = new THREE.ConeGeometry(0.5, 1, 24);
  else if (type === 'wedge') geometry = wedgeGeometry();
  else if (type === 'cornerWedge') geometry = cornerWedgeGeometry();
  else if (type === 'plane') geometry = new THREE.BoxGeometry(1, 0.08, 1);
  else geometry = new THREE.BoxGeometry(1, 1, 1);

  const material = new THREE.MeshStandardMaterial({
    color: DEFAULT_COLORS[type] ?? DEFAULT_COLORS.cube,
    roughness: 0.78,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  return root;
}

/**
 * Appearance variants are shared: every mesh that ends up with the same source
 * material, tint, MaterialVariant and opacity renders with ONE material object
 * (the 98 brick parts of a map are one material, not 98 copies). Fewer
 * materials means fewer GPU state changes and lets identical meshes batch.
 * A variant never mutates after creation; editing a placement just selects a
 * different variant for its meshes.
 */
const appearanceVariants = new Map();
/** Shared variant -> the imported / default material it was derived from. */
const appearanceOrigin = new WeakMap();
const renderIds = new WeakMap();
let nextRenderId = 1;

function renderIdOf(render) {
  if (!render) return 0;
  let id = renderIds.get(render);
  if (!id) {
    id = nextRenderId;
    nextRenderId += 1;
    renderIds.set(render, id);
  }
  return id;
}

function appearanceVariant(current, key, configure) {
  const origin = appearanceOrigin.get(current) ?? current;
  const variantKey = `${origin.uuid}|${key}`;
  let variant = appearanceVariants.get(variantKey);
  if (!variant) {
    variant = origin.clone();
    configure(variant);
    appearanceOrigin.set(variant, origin);
    appearanceVariants.set(variantKey, variant);
  }
  return variant;
}

/**
 * Smart wrap: rebuilds UVs from each face's size so a stretched part keeps a
 * constant texel density. Roblox does this with StudsPerTile U/V; here the same
 * numbers drive per-face UV scaling (a 4×1×6 brick block still reads as brick).
 */
export function applyTextureWrap(root, placement, render = null) {
  if (!root || !placement?.primitiveType) return;
  const tileU = Math.max(0.05, render?.studsPerTileU ?? 3);
  const tileV = Math.max(0.05, render?.studsPerTileV ?? 3);
  const useTiling = Boolean(render?.map);
  const scale = placement.scale ?? [1, 1, 1];
  const round = placement.primitiveType === 'sphere' || placement.primitiveType === 'cylinder' || placement.primitiveType === 'cone';

  root.traverse((object) => {
    if (!object.isMesh || !object.geometry || object.userData.decalOverlay) return;
    // Clones (duplicate, paste, another placement of the same asset) share the
    // source geometry. Give each mesh its own copy before touching UVs, or
    // scaling one part rescales every other part built from that geometry.
    if (object.userData.wrapGeometry !== object.geometry) {
      const clone = object.geometry.clone();
      clone.userData = {};
      const sourceBase = object.geometry.userData.baseUv;
      if (sourceBase) clone.userData.baseUv = Float32Array.from(sourceBase);
      object.geometry = clone;
      object.userData.wrapGeometry = clone;
    }
    const uv = object.geometry.attributes.uv;
    if (!uv) return;
    if (!object.geometry.userData.baseUv) {
      object.geometry.userData.baseUv = Float32Array.from(uv.array);
    }
    const base = object.geometry.userData.baseUv;
    const normal = object.geometry.attributes.normal;
    for (let index = 0; index < uv.count; index += 1) {
      let uScale = 1;
      let vScale = 1;
      if (useTiling) {
        if (round) {
          // Round shapes already wrap around their own UV seam; scale uniformly.
          const width = (Math.abs(scale[0]) + Math.abs(scale[2])) / 2;
          uScale = width / tileU;
          vScale = Math.abs(scale[1]) / tileV;
        } else {
          let axis = 'y';
          if (normal) {
            const nx = Math.abs(normal.getX(index));
            const ny = Math.abs(normal.getY(index));
            const nz = Math.abs(normal.getZ(index));
            axis = nx >= ny && nx >= nz ? 'x' : (ny >= nz ? 'y' : 'z');
          }
          if (axis === 'x') { uScale = Math.abs(scale[2]) / tileU; vScale = Math.abs(scale[1]) / tileV; }
          else if (axis === 'y') { uScale = Math.abs(scale[0]) / tileU; vScale = Math.abs(scale[2]) / tileV; }
          else { uScale = Math.abs(scale[0]) / tileU; vScale = Math.abs(scale[1]) / tileV; }
        }
      }
      uv.setXY(index, base[index * 2] * uScale, base[index * 2 + 1] * vScale);
    }
    uv.needsUpdate = true;
  });
}

/** Applies Color3-style tint, material maps and transparency to every mesh under the placement root. */
export function applyAppearance(root, placement) {
  if (!root) return;
  const fallback = placement.primitiveType ? DEFAULT_COLORS[placement.primitiveType] : DEFAULT_COLORS.gltf;
  // Imported meshes keep their own PBR look until a Material is assigned to them.
  const materialId = placement.material ?? (placement.primitiveType ? 'Plastic' : null);
  const render = materialId ? materialRegistry?.renderFor(materialId) ?? null : null;
  const use2022 = materialServiceSettings.use2022Materials !== false;
  // MaterialService colours only tint built-in materials; variants own their maps.
  const tintKey = render && !render.custom ? render.baseMaterial : null;
  const tint = tintKey ? (materialServiceSettings[`colors.${tintKey}`] ?? '#ffffff') : '#ffffff';
  const color = new THREE.Color(placement.color || fallback).multiply(new THREE.Color(tint));
  if (render?.baseColor) color.multiply(new THREE.Color(render.baseColor));
  const opacity = 1 - THREE.MathUtils.clamp(placement.transparency ?? 0, 0, 1);
  const surfaceOpacity = opacity * (render?.opacity ?? 1);
  // Decals keep their alpha channel even when the transparency slider is at 0.
  const decal = placement.assetKind === 'decal';

  if (placement.isTrigger || placement.isLight || placement.isEntryPoint || placement.isSpawn || placement.isSoundEmitter) return;

  const variantKey = [color.getHexString(), renderIdOf(render), surfaceOpacity, decal ? 1 : 0, use2022 ? 1 : 0].join('|');
  root.traverse((object) => {
    if (!object.isMesh) return;
    if (object.userData.decalOverlay) return;
    const apply = (entry) => {
      entry.color.copy(color);
      if (render) {
        entry.roughness = render.roughnessMap ? 1 : (use2022 ? render.roughness2022 : render.roughness);
        entry.metalness = render.metalnessMap ? 1 : (use2022 ? render.metalness2022 : render.metalness);
        entry.map = render.map ?? null;
        entry.normalMap = render.normalMap ?? null;
        entry.roughnessMap = render.roughnessMap ?? null;
        entry.metalnessMap = render.metalnessMap ?? null;
        if (entry.normalScale) entry.normalScale.set(1, 1);
        if (entry.emissive) {
          entry.emissive.copy(render.emissive ? color : new THREE.Color(0x000000));
          entry.emissiveIntensity = render.emissive ?? 1;
        }
      }
      entry.opacity = surfaceOpacity;
      entry.transparent = surfaceOpacity < 1 || decal || Boolean(render?.emissive);
      entry.depthWrite = !decal && surfaceOpacity > 0.98 && !render?.emissive;
      entry.needsUpdate = true;
    };
    const share = (entry) => appearanceVariant(entry, variantKey, apply);
    object.material = Array.isArray(object.material) ? object.material.map(share) : share(object.material);
  });

  applyTextureWrap(root, placement, render);
  applyDecal(root, placement, materialRegistry);
}

/** Editor-only geometry (light markers, range ghosts, trigger volumes). */
function isEditorHelper(object) {
  let node = object;
  while (node) {
    if (node.userData?.lightHelper || node.userData?.triggerVolume || node.userData?.soundEmitter) return true;
    node = node.parent;
  }
  return false;
}

function uniqueNameList(names, base) {
  const used = new Set(names);
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

export class WorldEditor {
  constructor({ scene, camera, canvas, player, placements, assetLibrary, assetFactory, renderer, sun, hemisphere, physics, collisions, materialRegistry }) {
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.player = player;
    this.placements = placements;
    this.assetLibrary = assetLibrary ?? null;
    this.assetFactory = assetFactory ?? null;
    this.renderer = renderer ?? null;
    this.sun = sun ?? null;
    this.hemisphere = hemisphere ?? null;
    this.physics = physics ?? null;
    this.collisions = collisions ?? null;
    this.materialRegistry = materialRegistry ?? null;
    /** Set by the Game: animation mixers, the audio engine and world emitters. */
    this.animations = null;
    this.sounds = null;
    this.soundSystem = null;
    this.soundClips = [];
    this.soundPreview = { placement: null, handle: null };
    this.mapImportLayout = null;
    this.materialManager = null;
    this.materialThumbnails = materialRegistry ? new MaterialThumbnails(materialRegistry) : null;
    this.enabled = false;

    /** Studio-style services shown above the world tree in the Explorer. */
    this.selectedService = null;
    this.serviceSettings = readServiceSettings();
    this.renderedService = null;
    this.shadowsEnabled = null;
    this.panelSizes = readPanelSizes();

    /** Ordered selection; the last entry is the primary (gizmo) subject. */
    this.selection = [];
    this.selected = null;
    this.hovered = null;

    this.selectToolMode = false;
    this.step = 1;
    this.rotateStep = 15;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.cameraTarget = new THREE.Vector3(0, 0, 0);
    this.cameraKeys = new Set();
    this.cameraPointerMode = null;
    this.lastPointer = new THREE.Vector2();
    this.shiftDown = false;
    this.cameraMoveSpeed = 8;
    this.cameraSpherical = new THREE.Spherical();
    this.undoStack = [];
    this.redoStack = [];
    this.clipboard = null;
    this.fieldBefore = null;
    this.dragBefore = null;
    this.dragItems = null;
    this.dragProxyStart = null;
    this.scaleDrag = null;
    this.modelScaleDrag = null;
    this.dragPlacementSet = null;
    this.explorerDropTarget = null;
    this.insertMenu = null;
    this.pointerClient = null;
    this.pointerDown = null;
    this.marquee = null;
    this.collapsed = new Set();
    /** Placement id Shift+click in the Explorer extends the range from (the last plainly selected row). */
    this.selectionAnchorId = null;
    this.contextMenu = null;
    this.ribbonTab = 'home';
    this.primitiveSerial = 0;
    this.camera.position.set(0, 5, 12);
    this.camera.lookAt(this.cameraTarget);
    this.viewportShift = 0;
    this.viewportSize = '';
    this.cameraSpherical.setFromVector3(this.camera.position.clone().sub(this.cameraTarget));

    this.helpers = [];
    this.hoverHelper = new THREE.BoxHelper(new THREE.Object3D(), HOVER_COLOR);
    this.hoverHelper.visible = false;
    this.scene.add(this.hoverHelper);

    this.proxy = new THREE.Object3D();
    this.proxy.name = 'editor-selection-proxy';
    this.scene.add(this.proxy);

    this.transformControls = new TransformControls(this.camera, this.canvas);
    this.transformControls.setMode('translate');
    this.transformControls.setSpace('world');
    this.transformControls.setSize(0.85);
    this.transformControls.setTranslationSnap(this.step);
    this.transformControls.setRotationSnap(THREE.MathUtils.degToRad(this.rotateStep));
    this.transformControls.setScaleSnap(0.1);
    this.scene.add(this.transformControls.getHelper());

    this.createInterface();

    this.onCanvasPointerDown = (event) => this.handleCanvasPointerDown(event);
    this.onCanvasLeave = () => this.setHovered(null);
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.canvas.addEventListener('pointerleave', this.onCanvasLeave);
    this.onKeyDown = (event) => this.handleKeyDown(event);
    this.onKeyUp = (event) => this.cameraKeys.delete(event.code);
    this.onMouseDown = (event) => this.handleMouseDown(event);
    this.onMouseMove = (event) => this.handleMouseMove(event);
    this.onMouseUp = (event) => this.handleMouseUp(event);
    this.onWheel = (event) => {
      if (!this.enabled) return;
      event.preventDefault();
      // Match editor zoom convention: wheel up zooms in, wheel down zooms out.
      this.cameraSpherical.radius = THREE.MathUtils.clamp(this.cameraSpherical.radius * (event.deltaY > 0 ? 1.12 : 0.89), 1, 500);
      this.updateCameraFromOrbit();
    };
    this.onContextMenu = (event) => { if (this.enabled) event.preventDefault(); };
    this.onShift = (event) => { this.shiftDown = event.shiftKey; };
    this.onGlobalPointerDown = (event) => {
      if (!this.contextMenu) return;
      if (this.contextMenu.contains(event.target) || this.insertMenu?.contains(event.target)) return;
      this.closeContextMenu();
    };
    this.onPlayKeyDown = (event) => {
      if (event.key !== 'Escape' || !this.playing) return;
      event.preventDefault();
      this.exitToEditor();
    };
    // Escape is swallowed by pointer lock, so losing the lock in play also
    // returns to the editor (the on-screen button stays as a mouse fallback).
    this.onPointerLockChange = () => {
      if (this.playing && !document.pointerLockElement) this.exitToEditor();
    };
    document.addEventListener('keydown', this.onPlayKeyDown, true);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('keydown', this.onShift);
    window.addEventListener('keyup', this.onShift);
    window.addEventListener('pointerdown', this.onGlobalPointerDown, true);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);

    // Inventory cards are dragged onto the viewport as an asset id.
    this.onCanvasDragOver = (event) => {
      if (!this.enabled) return;
      const types = [...(event.dataTransfer?.types ?? [])].map((type) => type.toLowerCase());
      if (!types.includes('application/x-asset-id')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      this.canvas.style.cursor = 'copy';
    };
    this.onCanvasDragLeave = () => { this.canvas.style.cursor = ''; };
    this.onCanvasDrop = async (event) => {
      this.canvas.style.cursor = '';
      if (!this.enabled) return;
      const assetId = event.dataTransfer?.getData('application/x-asset-id');
      if (!assetId) return;
      event.preventDefault();
      const record = this.assetRecord(assetId);
      if (!record) return;
      await this.placeAsset(record, this.dropPoint(event));
    };
    this.onWindowDragOver = (event) => {
      if (!this.enabled) return;
      if ([...(event.dataTransfer?.types ?? [])].includes('Files')) event.preventDefault();
    };
    this.onWindowDrop = (event) => {
      if (!this.enabled || event.defaultPrevented) return;
      if (!event.dataTransfer?.files?.length) return;
      event.preventDefault();
      this.assetPanel?.openWithFiles(event.dataTransfer.files);
    };
    this.canvas.addEventListener('dragover', this.onCanvasDragOver);
    this.canvas.addEventListener('dragleave', this.onCanvasDragLeave);
    this.canvas.addEventListener('drop', this.onCanvasDrop);
    window.addEventListener('dragover', this.onWindowDragOver);
    window.addEventListener('drop', this.onWindowDrop);

    this.transformControls.addEventListener('dragging-changed', (event) => {
      if (event.value) this.beginDrag();
      else this.endDrag();
    });
    this.transformControls.addEventListener('objectChange', () => this.handleTransformChange());

    // Loaded spot lights inside a part or model re-attach to their host face.
    for (const placement of this.placements) {
      if (!placement.isLight || !placement.root) continue;
      applyLightConfig(placement.root, placement.light, false);
      this.writePlacementTransform(placement);
    }
    this.applyServiceSettings();
    // Every map has a start point; older maps get one where the player used to
    // appear, and moving the cube is how the author changes it.
    this.ensureSpawn();
    this.setSpawnVisible(true);
    this.refreshExplorer();
    this.syncProperties();
    this.refreshToolbar();
  }

  /** Adds the single spawn marker if the map has none, and returns it. */
  ensureSpawn() {
    const existing = this.placements.find((placement) => placement.isSpawn);
    if (existing) return existing;
    const root = createSpawnObject();
    const placement = {
      id: this.uniqueId('spawn'),
      name: this.uniqueName('Spawn'),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isSpawn: true,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: null,
      parentId: null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    this.insertPlacement(placement);
    return placement;
  }

  /** The spawn cube is an editor-only marker; play mode starts on it, unseen. */
  setSpawnVisible(visible) {
    for (const placement of this.placements) {
      if (!placement.isSpawn || !placement.root) continue;
      placement.root.visible = visible;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Interface                                                           */
  /* ------------------------------------------------------------------ */

  createInterface() {
    const modeButtons = [
      ['select', 'SELECT', 'Select tool (1)'],
      ['translate', 'MOVE', 'Move tool (2)'],
      ['scale', 'SCALE', 'Scale tool (3)'],
      ['rotate', 'ROTATE', 'Rotate tool (4)'],
    ].map(([mode, label, title]) => `
      <button class="ribbon-btn${mode === 'translate' ? ' active' : ''}" data-mode="${mode}" title="${title}">
        ${TOOL_ICONS[mode]}<span>${label}</span>
      </button>`).join('');

    const partButtons = Object.keys(PRIMITIVE_LABELS).map((type) => `
      <button class="ribbon-btn part" data-shape="${type}" title="Insert ${PRIMITIVE_LABELS[type]}">
        ${PART_ICONS[type]}<span>${RIBBON_LABELS[type]}</span>
      </button>`).join('');

    const modelButtons = [
      ['group', 'GROUP', 'Group selection into a Model (Ctrl+G)', ACTION_ICONS.group],
      ['ungroup', 'UNGROUP', 'Ungroup selected Models (Ctrl+U)', ACTION_ICONS.ungroup],
      ['select-all', 'ALL', 'Select all objects (Ctrl+A)', ACTION_ICONS.selectAll],
      ['select-children', 'CHILDREN', 'Select the children of the selected Model', ACTION_ICONS.children],
      ['invert', 'INVERT', 'Invert the current selection', ACTION_ICONS.invert],
      ['rename', 'RENAME', 'Rename selection (F2)', ACTION_ICONS.rename],
      ['zoom', 'ZOOM TO', 'Fly the camera to the selection (F)', ACTION_ICONS.zoom],
    ].map(([command, label, title, icon]) => `
      <button class="ribbon-btn" data-command="${command}" title="${title}">${icon}<span>${label}</span></button>`).join('');

    const tabs = RIBBON_TABS.map(([id, label]) => `
      <button class="ribbon-tab${id === this.ribbonTab ? ' active' : ''}" data-tab="${id}">${label}</button>`).join('');

    this.root = document.createElement('div');
    this.root.id = 'world-editor';
    this.root.innerHTML = `
      <section class="world-menu">
        <div class="world-menu-backdrop" aria-hidden="true"></div>
        <div class="world-menu-content">
          <div class="world-menu-brand"><span class="brand-mark">W</span><span>WORLD<br>BUILDER</span></div>
          <div class="world-menu-copy">
            <span class="editor-eyebrow">WELCOME</span>
            <h1>What do you<br><em>want to make?</em></h1>
            <p>Pick up where you left off, or start with an empty world.</p>
          </div>
          <nav class="world-menu-actions" aria-label="Main menu">
            <button data-action="play" class="menu-play"><span class="menu-number">01</span><span><strong>PLAY</strong><small>Step into your world</small></span><b>↗</b></button>
            <button data-action="edit" class="menu-edit"><span class="menu-number">02</span><span><strong>EDIT MAP</strong><small>Make changes to your world</small></span><b>↗</b></button>
            <button data-action="new-map" class="menu-create"><span class="menu-number">03</span><span><strong>CREATE MAP</strong><small>Start fresh</small></span><b>↗</b></button>
          </nav>
          <div class="world-menu-footer"><span>THREE.JS&nbsp; / &nbsp;RAPIER</span><span>WORLD BUILDER&nbsp; · &nbsp;BROWSER EDITION</span></div>
        </div>
        <div class="world-loading" aria-live="polite">
          <div class="loading-mark">W</div>
          <span class="editor-eyebrow">JUST A MOMENT</span>
          <h2 class="loading-title">Getting things ready</h2>
          <p class="loading-detail">Loading the world and its materials…</p>
          <div class="loading-track"><span></span></div>
          <span class="loading-caption">PLEASE WAIT</span>
        </div>
      </section>

      <div class="editor-ribbon">
        <div class="ribbon-brand">
          <button class="ribbon-icon-btn" data-action="menu" title="Back to menu">${ACTION_ICONS.menu}</button>
          <div class="ribbon-title">
            <span>WORLD BUILDER</span>
            <strong>Untitled place</strong>
          </div>
          <button class="ribbon-icon-btn play" data-action="play" title="Play map">${ACTION_ICONS.play}</button>
        </div>

        <div class="ribbon-body">
          <div class="ribbon-tabs">${tabs}</div>
          <div class="ribbon-panels">
            <div class="ribbon-panel active" data-panel="home">
              <div class="ribbon-group">
                <span class="ribbon-label">Tool</span>
                <div class="ribbon-buttons">${modeButtons}</div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Insert Part</span>
                <div class="ribbon-buttons ribbon-parts">${partButtons}<button class="ribbon-btn part trigger" data-action="add-trigger" title="Open the Trigger editor (use CREATE TRIGGER inside it to add one)">${TRIGGER_ICON}<span>TRIGGER</span></button><button class="ribbon-btn part checkpoint" data-action="add-checkpoint" title="Insert the next numbered patrol checkpoint">${CHECKPOINT_ICON}<span>CHECKPOINT</span></button><button class="ribbon-btn part trigger teleport" data-action="add-teleport" title="Open the Trigger editor (use CREATE TELEPORT inside it to add a green volume + red entry point)">${TELEPORT_ICON}<span>TELEPORT</span></button><button class="ribbon-btn part" data-action="add-text" title="Insert 3D letters from typed text">${TEXT_ICON}<span>TEXT</span></button></div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Logic</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-action="open-triggers" title="Configure trigger actions">${TRIGGER_SETTINGS_ICON}<span>TRIGGERS</span></button>
                  <button class="ribbon-btn" data-action="toggle-monster" title="Turn the selected model into a patrolling monster">${MONSTER_ICON}<span>MONSTER</span></button>
                  <button class="ribbon-btn" data-action="add-sound" title="Insert a sound emitter">${SOUND_ICON}<span>SOUND</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Light</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn light" data-action="add-light" data-light-type="point" title="Insert a PointLight">${POINT_LIGHT_ICON}<span>POINT</span></button>
                  <button class="ribbon-btn light" data-action="add-light" data-light-type="spot" title="Insert a SpotLight">${SPOT_LIGHT_ICON}<span>SPOT</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Snap</span>
                <div class="snap-rows">
                  <div class="snap-row">
                    <span>MOVE</span>
                    <button class="snap-btn" data-step="0.1">.1</button>
                    <button class="snap-btn" data-step="0.5">.5</button>
                    <button class="snap-btn active" data-step="1">1</button>
                    <button class="snap-btn" data-step="5">5</button>
                  </div>
                  <div class="snap-row">
                    <span>CUSTOM</span>
                    <input class="snap-custom" type="number" min="0.01" max="1" step="0.01"
                           inputmode="decimal" placeholder="0.01–1"
                           title="Type a custom move step (0.01–1)">
                  </div>
                  <div class="snap-row">
                    <span>ROT</span>
                    <button class="snap-btn" data-rotstep="0">OFF</button>
                    <button class="snap-btn active" data-rotstep="15">15°</button>
                    <button class="snap-btn" data-rotstep="45">45°</button>
                    <button class="snap-btn" data-rotstep="90">90°</button>
                  </div>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Edit</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-action="undo" title="Undo (Ctrl+Z)">${ACTION_ICONS.undo}<span>UNDO</span></button>
                  <button class="ribbon-btn" data-action="redo" title="Redo (Ctrl+Y)">${ACTION_ICONS.redo}<span>REDO</span></button>
                  <button class="ribbon-btn" data-action="clone" title="Duplicate (Ctrl+D)">${ACTION_ICONS.clone}<span>CLONE</span></button>
                  <button class="ribbon-btn danger" data-action="delete" title="Delete (Del)">${ACTION_ICONS.delete}<span>DELETE</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Assets</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-action="import-files" title="Import meshes, OBJ or images">${ACTION_ICONS.import}<span>IMPORT</span></button>
                  <button class="ribbon-btn" data-action="import-map" title="Load a saved map-layout.json (replaces the whole map)">${ACTION_ICONS.paste}<span>IMPORT MAP</span></button>
                  <button class="ribbon-btn" data-action="toggle-assets" title="Show or hide the asset inventory">${ACTION_ICONS.assets}<span>ASSETS</span></button>
                </div>
              </div>
            </div>

            <div class="ribbon-panel" data-panel="model">
              <div class="ribbon-group">
                <span class="ribbon-label">Model</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-command="group" title="Group selection into a Model (Ctrl+G)">${ACTION_ICONS.group}<span>GROUP</span></button>
                  <button class="ribbon-btn" data-command="ungroup" title="Ungroup selected Models (Ctrl+U)">${ACTION_ICONS.ungroup}<span>UNGROUP</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Select</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-command="select-all" title="Select all objects (Ctrl+A)">${ACTION_ICONS.selectAll}<span>ALL</span></button>
                  <button class="ribbon-btn" data-command="select-children" title="Select children of the selected Model">${ACTION_ICONS.children}<span>CHILDREN</span></button>
                  <button class="ribbon-btn" data-command="invert" title="Invert the current selection">${ACTION_ICONS.invert}<span>INVERT</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Object</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-command="rename" title="Rename (F2)">${ACTION_ICONS.rename}<span>RENAME</span></button>
                  <button class="ribbon-btn" data-command="zoom" title="Zoom to selection (F)">${ACTION_ICONS.zoom}<span>ZOOM TO</span></button>
                  <button class="ribbon-btn" data-action="clone" title="Duplicate (Ctrl+D)">${ACTION_ICONS.clone}<span>CLONE</span></button>
                  <button class="ribbon-btn danger" data-action="delete" title="Delete (Del)">${ACTION_ICONS.delete}<span>DELETE</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Texture</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-action="open-textures" title="Apply a surface image (Texture / Decal)">${ACTION_ICONS.assets}<span>TEXTURE</span></button>
                </div>
              </div>

              <div class="ribbon-group ribbon-material-group">
                <span class="ribbon-label">Material</span>
                <div class="material-strip"></div>
              </div>
            </div>

            <div class="ribbon-panel" data-panel="assets">
              <div class="ribbon-group">
                <span class="ribbon-label">Import</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-action="import-files" title="Import .glb, .gltf, .obj or images">${ACTION_ICONS.import}<span>FILES</span></button>
                  <button class="ribbon-btn" data-action="import-folder" title="Import a folder of exported meshes">${ACTION_ICONS.folder}<span>FOLDER</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">Inventory</span>
                <div class="ribbon-buttons">
                  <button class="ribbon-btn" data-action="toggle-assets" title="Show or hide the asset inventory">${ACTION_ICONS.assets}<span>INVENTORY</span></button>
                </div>
              </div>

              <div class="ribbon-group">
                <span class="ribbon-label">How it works</span>
                <p class="ribbon-hint">Drop a model or image anywhere to import it.<br>Drag a card onto the world to place it.</p>
              </div>
            </div>
          </div>
        </div>

        <button class="ribbon-save editor-save" data-action="save" title="Save layout (Ctrl+S)">
          ${ACTION_ICONS.save}<span>SAVE</span>
        </button>
      </div>

      <aside class="editor-sidebar">
        <div class="panel-resizer sidebar-edge" data-resizer="sidebar" title="Drag to resize the sidebar"></div>
        <section class="panel explorer-panel">
          <header class="panel-header"><span>EXPLORER</span><span class="explorer-count">0</span></header>
          <div class="panel-toolbar">
            <input class="explorer-search" type="text" placeholder="Filter parts…" spellcheck="false">
          </div>
          <div class="explorer-list"></div>
        </section>

        <div class="panel-resizer panels-edge" data-resizer="panels" title="Drag to resize the Explorer / Properties split"></div>

        <section class="panel properties-panel">
          <header class="panel-header"><span>PROPERTIES</span><span class="panel-subject">Nothing selected</span></header>
          <div class="properties-body">
            <div class="props-object">
            <div class="prop-line">
              <span class="prop-key">Name</span>
              <input class="prop-name prop-input" type="text" spellcheck="false" placeholder="Part">
            </div>
            <div class="prop-line interactable-line">
              <span class="prop-key">Interactable</span>
              <select class="prop-interactable service-select">
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
            <div class="prop-line carryable-line">
              <span class="prop-key">Pick up</span>
              <select class="prop-carryable service-select">
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
            <div class="prop-line carry-turn-line">
              <span class="prop-key">Hold turn</span>
              <input class="prop-carry-turn prop-input" type="number" step="15" min="-180" max="180" placeholder="0" title="Degrees to turn the held prop about the view">
            </div>
            <div class="prop-line key-line">
              <span class="prop-key">Key</span>
              <input class="prop-key-id prop-input" type="text" spellcheck="false" placeholder="Key name">
            </div>
            <div class="prop-line door-line">
              <span class="prop-key">Door</span>
              <select class="prop-door service-select">
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
            <div class="prop-line door-line">
              <span class="prop-key">Unlock key</span>
              <input class="prop-door-key prop-input" type="text" spellcheck="false" placeholder="None">
            </div>
            <div class="prop-line door-line">
              <span class="prop-key">Hinge</span>
              <select class="prop-door-hinge service-select">
                <option value="left">Left</option>
                <option value="right">Right</option>
              </select>
            </div>
            <div class="prop-line door-line">
              <span class="prop-key">Swing</span>
              <select class="prop-door-swing service-select">
                <option value="away">Away</option>
                <option value="toward">Toward</option>
              </select>
            </div>
            <div class="prop-line checkpoint-line">
              <span class="prop-key">Order</span>
              <input class="prop-checkpoint-index prop-input" type="number" min="1" max="999" step="1">
            </div>
            <div class="prop-line checkpoint-owner-line">
              <span class="prop-key">Belongs to</span>
              <select class="prop-checkpoint-owner service-select" title="Which monster walks this checkpoint. Shared = every monster without its own checkpoints."></select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Monster</span>
              <select class="prop-monster service-select">
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Walk clip</span>
              <select class="prop-monster-walk service-select"></select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Chase clip</span>
              <select class="prop-monster-chase service-select"></select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Idle clip</span>
              <select class="prop-monster-idle service-select"></select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Attack clip</span>
              <select class="prop-monster-attack service-select"></select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Walk speed</span>
              <input class="prop-monster-speed prop-input" type="number" min="0.2" max="12" step="0.1">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Chase speed</span>
              <input class="prop-monster-run prop-input" type="number" min="0.2" max="16" step="0.1">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">View distance</span>
              <input class="prop-monster-view prop-input" type="number" min="2" max="200" step="1">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Field of view</span>
              <input class="prop-monster-fov prop-input" type="number" min="20" max="320" step="5">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Wall buffer</span>
              <input class="prop-monster-buffer prop-input" type="number" min="0.2" max="2.5" step="0.05">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Facing °</span>
              <input class="prop-monster-facing prop-input" type="number" min="-180" max="180" step="5">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Show view</span>
              <select class="prop-monster-preview service-select">
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Anim ×</span>
              <input class="prop-monster-clipspeed prop-input" type="number" min="0.25" max="3" step="0.05" title="Multiplier on the walk/run clip cadence (feet matching)">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Route mode</span>
              <select class="prop-monster-routemode service-select">
                <option value="loop">Loop</option>
                <option value="pingpong">Ping-pong</option>
              </select>
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Wait (s)</span>
              <input class="prop-monster-wait prop-input" type="number" min="0" max="60" step="0.5" title="Seconds spent standing at each checkpoint">
            </div>
            <div class="prop-line monster-line">
              <span class="prop-key">Route</span>
              <span class="prop-monster-route-info" style="font-size:11px;color:#cbc8c1"></span>
            </div>
            <div class="prop-line monster-line monster-route-buttons">
              <button type="button" class="material-btn" data-action="select-monster-route" title="Select all checkpoints of this monster's route">SELECT ROUTE</button>
              <button type="button" class="material-btn" data-action="add-monster-checkpoint" title="Append the next numbered checkpoint to this monster's own route">ADD CHECKPOINT</button>
            </div>
            <div class="prop-line animation-line">
              <span class="prop-key">Animation</span>
              <select class="prop-animation service-select"></select>
            </div>
            <div class="prop-line animation-line">
              <span class="prop-key">Autoplay</span>
              <select class="prop-animation-autoplay service-select">
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
            <div class="prop-line animation-line">
              <span class="prop-key">Loop</span>
              <select class="prop-animation-loop service-select">
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
            <div class="prop-line animation-line">
              <span class="prop-key">Preview</span>
              <button type="button" class="material-btn prop-animation-preview" data-action="preview-animation">PLAY</button>
            </div>

            <details class="prop-group" open>
              <summary>Transform</summary>
              <div class="prop-line">
                <span class="prop-key">Position</span>
                <div class="prop-grid" data-prop="position">
                  <label><span>X</span><input type="number" step="0.1"></label>
                  <label><span>Y</span><input type="number" step="0.1"></label>
                  <label><span>Z</span><input type="number" step="0.1"></label>
                </div>
              </div>
              <div class="prop-line">
                <span class="prop-key">Rotation</span>
                <div class="prop-grid" data-prop="rotation">
                  <label><span>X</span><input type="number" step="15"></label>
                  <label><span>Y</span><input type="number" step="15"></label>
                  <label><span>Z</span><input type="number" step="15"></label>
                </div>
              </div>
              <div class="prop-line">
                <span class="prop-key">Size</span>
                <div class="prop-grid" data-prop="scale">
                  <label><span>X</span><input type="number" step="0.1"></label>
                  <label><span>Y</span><input type="number" step="0.1"></label>
                  <label><span>Z</span><input type="number" step="0.1"></label>
                </div>
              </div>
            </details>

            <details class="prop-group prop-appearance">
              <summary>Appearance</summary>
              <div class="prop-line">
                <span class="prop-key">Color</span>
                <div class="color-row">
                  <input class="prop-color" type="color" value="#b8c5ce">
                  <span class="prop-color-value">#b8c5ce</span>
                </div>
              </div>
              <div class="editor-swatches"></div>
              <div class="prop-line material-line">
                <span class="prop-key">Material</span>
                <div class="material-picker">
                  <button class="material-picker-button" type="button" title="Choose a material">
                    <img class="material-picker-thumb" alt="">
                    <span class="material-picker-name">Plastic</span>
                    <span class="material-picker-caret">▾</span>
                  </button>
                </div>
              </div>
              <div class="prop-line">
                <span class="prop-key">Opacity</span>
                <input class="prop-transparency" type="range" min="0" max="100" step="1" value="0">
                <span class="prop-transparency-value">0%</span>
              </div>
            </details>
            </div>

            <div class="props-service" hidden></div>
            <div class="props-trigger" hidden></div>
            <div class="props-light" hidden></div>
            <div class="props-sound" hidden></div>

            <details class="prop-group">
              <summary>Shortcuts</summary>
              <p class="editor-footnote">
                1 select · 2 move · 3 scale · 4 rotate · F focus<br>
                Shift/Ctrl+click add to selection · Alt+click select Model<br>
                Drag empty space to box select · Ctrl+G group · Ctrl+U ungroup<br>
                Ctrl+Shift+F folder · Drag rows in Explorer to re-parent<br>
                Ctrl+A select all · F2 rename · Del delete · Ctrl+D duplicate<br>
                Ctrl+C/V copy &amp; paste · Ctrl+Z undo · Ctrl+Y redo · Ctrl+S save
              </p>
            </details>
          </div>
        </section>
      </aside>

      <div class="material-picker-menu" hidden>
        <div class="material-picker-search">
          <input type="text" placeholder="Search materials…" spellcheck="false">
        </div>
        <div class="material-picker-grid"></div>
        <button class="material-picker-manage" type="button" data-action="material-manager">MANAGE MATERIALS</button>
      </div>

      <div class="editor-marquee" hidden></div>

      <div class="map-import-dialog" hidden>
        <div class="map-import-card" role="dialog" aria-label="Import map">
          <header class="panel-header"><span>IMPORT MAP</span><button class="map-import-close" type="button" title="Cancel">✕</button></header>
          <div class="map-import-body">
            <p class="map-import-summary">Choose the map-layout.json you saved from this editor.</p>
            <p class="map-import-warning">Importing deletes your entire current map, including every part, model, trigger, sound and light. This cannot be undone.</p>
          </div>
          <footer class="map-import-footer">
            <button type="button" class="map-import-cancel">CANCEL</button>
            <button type="button" class="map-import-confirm">DELETE MAP &amp; IMPORT</button>
          </footer>
        </div>
      </div>

      <div class="text-insert-dialog" hidden>
        <div class="map-import-card text-insert-card" role="dialog" aria-label="Insert 3D text">
          <header class="panel-header">
            <span>3D TEXT</span>
            <button class="text-insert-close" type="button" title="Close">✕</button>
          </header>
          <div class="map-import-body">
            <label class="text-insert-field">
              <span>TEXT</span>
              <textarea class="text-insert-input" rows="3" spellcheck="false" placeholder="Type your text here…"></textarea>
            </label>
            <label class="text-insert-field">
              <span>SIZE</span>
              <input class="text-insert-size" type="number" min="0.2" max="20" step="0.1" value="1">
            </label>
            <p class="text-insert-hint">Each line becomes its own line of letters. After inserting, move, rotate, scale or recolour it like any other object.</p>
          </div>
          <footer class="map-import-footer">
            <button type="button" class="text-insert-cancel">CANCEL</button>
            <button type="button" class="text-insert-confirm">INSERT TEXT</button>
          </footer>
        </div>
      </div>
    `;
    this.root.classList.add('menu-open');
    document.body.appendChild(this.root);

    if (this.assetLibrary && this.assetFactory) {
      this.assetPanel = new AssetPanel({
        library: this.assetLibrary,
        factory: this.assetFactory,
        importer: new AssetImporter({ library: this.assetLibrary, factory: this.assetFactory }),
        onPlace: (record) => this.placeAsset(record),
        onAssetsReplaced: (id) => this.reloadAssetPlacements(id),
        onAssetDeleted: (id) => this.removeAssetPlacements(id),
        countUses: (id) => this.placements.filter((item) => item.assetId === id).length,
      });
      this.assetPanel.mount(this.root);
      const dockResizer = document.createElement('div');
      dockResizer.className = 'panel-resizer dock-edge';
      dockResizer.dataset.resizer = 'dock';
      dockResizer.title = 'Drag to resize the asset dock';
      this.assetPanel.element.appendChild(dockResizer);
    }

    this.explorerList = this.root.querySelector('.explorer-list');
    this.explorerCount = this.root.querySelector('.explorer-count');
    this.explorerSearch = this.root.querySelector('.explorer-search');
    this.selectedLabel = this.root.querySelector('.panel-subject');
    this.nameInput = this.root.querySelector('.prop-name');
    this.interactableLine = this.root.querySelector('.interactable-line');
    this.interactableSelect = this.root.querySelector('.prop-interactable');
    this.carryableLine = this.root.querySelector('.carryable-line');
    this.carryableSelect = this.root.querySelector('.prop-carryable');
    this.carryTurnLine = this.root.querySelector('.carry-turn-line');
    this.carryTurnInput = this.root.querySelector('.prop-carry-turn');
    this.keyLine = this.root.querySelector('.key-line');
    this.keyInput = this.root.querySelector('.prop-key-id');
    this.doorLines = [...this.root.querySelectorAll('.door-line')];
    this.doorSelect = this.root.querySelector('.prop-door');
    this.doorKeyInput = this.root.querySelector('.prop-door-key');
    this.doorHingeSelect = this.root.querySelector('.prop-door-hinge');
    this.doorSwingSelect = this.root.querySelector('.prop-door-swing');
    this.checkpointLine = this.root.querySelector('.checkpoint-line');
    this.checkpointInput = this.root.querySelector('.prop-checkpoint-index');
    this.monsterLines = [...this.root.querySelectorAll('.monster-line')];
    this.monsterSelect = this.root.querySelector('.prop-monster');
    this.monsterWalkSelect = this.root.querySelector('.prop-monster-walk');
    this.monsterChaseSelect = this.root.querySelector('.prop-monster-chase');
    this.monsterSpeedInput = this.root.querySelector('.prop-monster-speed');
    this.monsterRunInput = this.root.querySelector('.prop-monster-run');
    this.monsterViewInput = this.root.querySelector('.prop-monster-view');
    this.monsterFovInput = this.root.querySelector('.prop-monster-fov');
    this.monsterBufferInput = this.root.querySelector('.prop-monster-buffer');
    this.monsterFacingInput = this.root.querySelector('.prop-monster-facing');
    this.monsterPreviewSelect = this.root.querySelector('.prop-monster-preview');
    this.checkpointOwnerLine = this.root.querySelector('.checkpoint-owner-line');
    this.checkpointOwnerSelect = this.root.querySelector('.prop-checkpoint-owner');
    this.monsterIdleSelect = this.root.querySelector('.prop-monster-idle');
    this.monsterAttackSelect = this.root.querySelector('.prop-monster-attack');
    this.monsterRouteModeSelect = this.root.querySelector('.prop-monster-routemode');
    this.monsterWaitInput = this.root.querySelector('.prop-monster-wait');
    this.monsterClipSpeedInput = this.root.querySelector('.prop-monster-clipspeed');
    this.monsterRouteInfo = this.root.querySelector('.prop-monster-route-info');
    this.monsterRouteButtons = [...this.root.querySelectorAll('.monster-route-buttons button')];
    this.animationLines = [...this.root.querySelectorAll('.animation-line')];
    this.animationSelect = this.root.querySelector('.prop-animation');
    this.animationAutoplay = this.root.querySelector('.prop-animation-autoplay');
    this.animationLoop = this.root.querySelector('.prop-animation-loop');
    this.animationPreview = this.root.querySelector('.prop-animation-preview');
    this.colorInput = this.root.querySelector('.prop-color');
    this.colorValue = this.root.querySelector('.prop-color-value');
    this.propsObject = this.root.querySelector('.props-object');
    this.serviceBody = this.root.querySelector('.props-service');
    this.materialPickerButton = this.root.querySelector('.material-picker-button');
    this.materialPickerThumb = this.root.querySelector('.material-picker-thumb');
    this.materialPickerName = this.root.querySelector('.material-picker-name');
    this.materialPickerMenu = this.root.querySelector('.material-picker-menu');
    this.materialPickerGrid = this.root.querySelector('.material-picker-grid');
    this.materialPickerSearch = this.root.querySelector('.material-picker-search input');
    this.activeMaterialId = null;
    this.transparencyInput = this.root.querySelector('.prop-transparency');
    this.transparencyValue = this.root.querySelector('.prop-transparency-value');
    this.initTextureUi();
    this.initTriggerUi();
    this.initLightUi();
    this.initSoundUi();
    this.initAnimationUi();
    this.initMapImportUi();
    this.initTextUi();
    this.initCustomStep();
    this.undoButton = this.root.querySelector('[data-action="undo"]');
    this.redoButton = this.root.querySelector('[data-action="redo"]');
    this.marqueeElement = this.root.querySelector('.editor-marquee');
    this.propInputs = {};
    for (const group of ['position', 'rotation', 'scale']) {
      this.propInputs[group] = [...this.root.querySelectorAll(`[data-prop="${group}"] input`)];
    }

    const swatches = this.root.querySelector('.editor-swatches');
    for (const color of BRICK_COLORS) {
      const swatch = document.createElement('button');
      swatch.dataset.color = color;
      swatch.style.background = color;
      swatch.title = color;
      swatches.appendChild(swatch);
    }

    this.playExitButton = document.createElement('button');
    this.playExitButton.type = 'button';
    this.playExitButton.className = 'play-back-btn';
    this.playExitButton.innerHTML = 'BACK TO EDIT <span>ESC</span>';
    this.playExitButton.title = 'Return to the editor (Escape)';
    this.playExitButton.addEventListener('click', () => this.exitToEditor());
    this.root.appendChild(this.playExitButton);

    this.root.addEventListener('click', (event) => this.handleButtonClick(event));

    this.explorerList.addEventListener('click', (event) => this.handleExplorerClick(event));
    this.explorerList.addEventListener('dblclick', (event) => {
      const name = event.target.closest('.explorer-name');
      if (!name) return;
      this.beginRename(name, event.target.closest('.explorer-row'));
    });
    this.explorerList.addEventListener('contextmenu', (event) => {
      const row = event.target.closest('.explorer-row');
      event.preventDefault();
      if (row?.dataset.service) this.selectService(row.dataset.service);
      const placement = row && !row.dataset.service ? this.placementById(row.dataset.placementId) : null;
      this.openExplorerMenu(placement, event.clientX, event.clientY);
    });
    this.explorerList.addEventListener('dragstart', (event) => this.handleExplorerDragStart(event));
    this.explorerList.addEventListener('dragover', (event) => this.handleExplorerDragOver(event));
    this.explorerList.addEventListener('dragleave', (event) => this.handleExplorerDragLeave(event));
    this.explorerList.addEventListener('drop', (event) => this.handleExplorerDrop(event));
    this.explorerList.addEventListener('dragend', () => {
      this.dragPlacementSet = null;
      this.clearExplorerDrop();
    });
    this.explorerSearch.addEventListener('input', () => this.refreshExplorer());

    this.nameInput.addEventListener('focus', () => this.beginFieldEdit());
    this.nameInput.addEventListener('change', () => this.commitName());
    this.nameInput.addEventListener('blur', () => this.commitName());

    this.interactableSelect?.addEventListener('change', () => {
      const placement = this.selected;
      if (!placement || placement.isTrigger || placement.isLight || placement.isEntryPoint) return;
      this.beginFieldEdit();
      placement.interactable = this.interactableSelect.value === 'yes';
      // Interactable is saved per object, so play mode sees the same answer.
      this.endFieldEdit();
      this.persist();
      this.refreshExplorer();
    });

    this.carryableSelect?.addEventListener('change', () => {
      const placement = this.selected;
      if (!placement || placement.isTrigger || placement.isLight || placement.isEntryPoint
        || placement.isSoundEmitter || placement.isFolder) return;
      this.beginFieldEdit();
      // A carryable prop can be picked up with E in play; everything nested in
      // it (a projector's spotlight) comes along and stays as authored.
      placement.carryable = this.carryableSelect.value === 'yes';
      this.endFieldEdit();
      this.persist();
      this.refreshExplorer();
    });

    // How far the prop is turned in your hands, relative to the view.
    this.carryTurnInput?.addEventListener('change', () => {
      const placement = this.selected;
      if (!placement || placement.isTrigger || placement.isLight || placement.isEntryPoint
        || placement.isSoundEmitter || placement.isFolder) return;
      this.beginFieldEdit();
      placement.carryTurn = normalizeCarryTurn(this.carryTurnInput.value);
      this.endFieldEdit();
      this.persist();
    });

    /** Commits one play-mode behaviour field as a single undo step. */
    const commitBehavior = (apply) => {
      const placement = this.selected;
      if (!placement) return;
      this.beginFieldEdit();
      apply(placement);
      this.endFieldEdit();
      this.persist();
      this.refreshExplorer();
    };

    this.keyInput?.addEventListener('change', () => {
      const name = this.keyInput.value.trim();
      commitBehavior((placement) => { placement.keyId = name || null; });
    });

    this.doorSelect?.addEventListener('change', () => {
      const isDoor = this.doorSelect.value === 'yes';
      commitBehavior((placement) => { placement.door = isDoor; });
      this.syncProperties();
    });

    this.doorKeyInput?.addEventListener('change', () => {
      const name = this.doorKeyInput.value.trim();
      commitBehavior((placement) => { placement.doorKey = name || null; });
    });

    this.doorHingeSelect?.addEventListener('change', () => {
      const side = this.doorHingeSelect.value === 'right' ? 'right' : 'left';
      commitBehavior((placement) => { placement.doorHinge = side; });
    });

    this.doorSwingSelect?.addEventListener('change', () => {
      const side = this.doorSwingSelect.value === 'toward' ? 'toward' : 'away';
      commitBehavior((placement) => { placement.doorSwing = side; });
    });

    this.checkpointInput?.addEventListener('change', () => {
      commitBehavior((placement) => {
        placement.checkpointIndex = normalizeCheckpointIndex(this.checkpointInput.value, 1);
        setCheckpointNumber(placement.root, placement.checkpointIndex);
      });
    });

    this.checkpointOwnerSelect?.addEventListener('change', () => {
      commitBehavior((placement) => { placement.routeMonsterId = this.checkpointOwnerSelect.value || null; });
      this.syncProperties();
    });

    /** Applies a monster config patch and keeps the static collider set in sync. */
    const commitMonster = (patch) => {
      const placement = this.selected;
      if (!placement) return;
      const clips = this.animations?.clipsFor?.(placement) ?? [];
      const wasEnabled = Boolean(placement.monster?.enabled);
      commitBehavior((item) => {
        item.monster = normalizeMonster({ ...(item.monster ?? MONSTER_DEFAULTS), ...patch }, clips);
      });
      // A monster owns a kinematic capsule during play; its authored pose must
      // stop contributing a static collider the moment that is switched on.
      if (wasEnabled !== Boolean(placement.monster?.enabled)) this.syncMonsterColliders(placement);
      this.syncProperties();
    };

    this.monsterSelect?.addEventListener('change', () => {
      commitMonster({ enabled: this.monsterSelect.value === 'yes' });
    });

    this.monsterWalkSelect?.addEventListener('change', () => {
      commitMonster({ walkClip: this.monsterWalkSelect.value || null });
    });

    this.monsterChaseSelect?.addEventListener('change', () => {
      commitMonster({ chaseClip: this.monsterChaseSelect.value || null });
    });

    this.monsterPreviewSelect?.addEventListener('change', () => {
      commitMonster({ preview: this.monsterPreviewSelect.value === 'yes' });
    });

    this.monsterIdleSelect?.addEventListener('change', () => {
      commitMonster({ idleClip: this.monsterIdleSelect.value || null });
    });

    this.monsterAttackSelect?.addEventListener('change', () => {
      commitMonster({ attackClip: this.monsterAttackSelect.value || null });
    });

    this.monsterRouteModeSelect?.addEventListener('change', () => {
      commitMonster({ routeMode: this.monsterRouteModeSelect.value });
    });

    const numberFields = [
      [this.monsterSpeedInput, 'speed'],
      [this.monsterRunInput, 'chaseSpeed'],
      [this.monsterViewInput, 'viewDistance'],
      [this.monsterFovInput, 'fov'],
      [this.monsterBufferInput, 'buffer'],
      [this.monsterFacingInput, 'faceOffset'],
      [this.monsterWaitInput, 'waitTime'],
      [this.monsterClipSpeedInput, 'clipSpeed'],
    ];
    for (const [input, key] of numberFields) {
      input?.addEventListener('change', () => commitMonster({ [key]: Number(input.value) }));
    }

    this.propInputs.position.concat(this.propInputs.rotation, this.propInputs.scale)
      .forEach((input) => {
        const group = input.closest('[data-prop]').dataset.prop;
        const axis = this.propInputs[group].indexOf(input);
        const read = () => {
          const raw = input.value.trim();
          if (raw === '' || raw === '-' || raw === '.') return null;
          const value = Number(raw);
          return Number.isFinite(value) ? value : null;
        };
        const apply = () => {
          const value = read();
          if (value === null || !this.selection.length) return;
          this.applyPropertyInput(group, axis, value);
          this.updateHelpers();
        };
        // Every keystroke previews the transform; focus-to-blur is one undo step.
        input.addEventListener('focus', () => this.beginFieldEdit());
        input.addEventListener('input', () => {
          this.beginFieldEdit();
          apply();
        });
        input.addEventListener('change', () => {
          apply();
          if (!this.selection.length) this.syncProperties();
          this.endFieldEdit();
        });
        input.addEventListener('blur', () => this.endFieldEdit());
      });

    this.colorInput.addEventListener('focus', () => this.beginFieldEdit());
    this.colorInput.addEventListener('input', () => {
      this.beginFieldEdit();
      this.applyColor(this.colorInput.value);
    });
    this.colorInput.addEventListener('change', () => this.endFieldEdit());

    this.transparencyInput.addEventListener('focus', () => this.beginFieldEdit());
    this.transparencyInput.addEventListener('input', () => {
      this.beginFieldEdit();
      this.applyTransparency(Number(this.transparencyInput.value) / 100);
    });
    this.transparencyInput.addEventListener('change', () => this.endFieldEdit());

    this.initMaterialPicker();
    this.refreshMaterialStrip();

    this.materialRegistry?.onChange((detail) => {
      if (detail.type === 'textures') {
        this.refreshTexturePicker();
        this.reapplyDecals();
        return;
      }
      if (detail.type === 'texture') {
        this.reapplyMaterials(detail.id);
        return;
      }
      this.handleMaterialLibraryChange(detail.id);
    });

    this.initPanelResizers();
    this.applyPanelSizes();
  }

  /* ------------------------------------------------------------------ */
  /* Materials                                                          */
  /* ------------------------------------------------------------------ */

  initMaterialPicker() {
    if (!this.materialPickerButton) return;
    this.materialPickerButton.addEventListener('click', () => {
      if (this.materialPickerMenu.hidden) this.openMaterialPicker();
      else this.closeMaterialPicker();
    });
    this.materialPickerSearch?.addEventListener('input', () => {
      this.renderMaterialPicker(this.materialPickerSearch.value);
    });
    document.addEventListener('pointerdown', (event) => {
      if (!this.materialPickerMenu || this.materialPickerMenu.hidden) return;
      if (this.materialPickerMenu.contains(event.target)) return;
      if (this.materialPickerButton.contains(event.target)) return;
      this.closeMaterialPicker();
    }, true);
  }

  paintMaterialThumb(img, id, size = 40) {
    if (!img || !this.materialThumbnails) return;
    img.dataset.materialId = id;
    this.materialThumbnails.thumbnail(id, size).then((url) => {
      if (img.dataset.materialId === id) img.src = url;
    }).catch(() => {});
  }

  openMaterialPicker() {
    if (!this.materialPickerMenu) return;
    this.materialPickerMenu.hidden = false;
    if (this.materialPickerSearch) this.materialPickerSearch.value = '';
    this.renderMaterialPicker('');
    const buttonRect = this.materialPickerButton.getBoundingClientRect();
    const menuRect = this.materialPickerMenu.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, buttonRect.right - menuRect.width));
    const top = Math.max(8, Math.min(window.innerHeight - menuRect.height - 8, buttonRect.bottom + 4));
    this.materialPickerMenu.style.left = `${left}px`;
    this.materialPickerMenu.style.top = `${top}px`;
    this.materialPickerSearch?.focus();
  }

  closeMaterialPicker() {
    if (this.materialPickerMenu) this.materialPickerMenu.hidden = true;
  }

  renderMaterialPicker(filter = '') {
    if (!this.materialPickerGrid || !this.materialRegistry) return;
    const needle = filter.trim().toLowerCase();
    const materials = this.materialRegistry.list().filter((material) => material.name.toLowerCase().includes(needle));
    const options = materials.map((material) => {
      const key = material.builtIn ? material.name : material.id;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'material-picker-option';
      button.dataset.materialId = key;
      button.title = material.name;
      button.innerHTML = '<img alt=""><span></span>';
      button.querySelector('span').textContent = material.name;
      button.classList.toggle('active', key === this.activeMaterialId);
      this.paintMaterialThumb(button.querySelector('img'), key, 44);
      return button;
    });
    if (!options.length) {
      const empty = document.createElement('p');
      empty.className = 'material-picker-empty';
      empty.textContent = 'No materials match.';
      this.materialPickerGrid.replaceChildren(empty);
      return;
    }
    this.materialPickerGrid.replaceChildren(...options);
  }

  syncMaterialPicker(placement) {
    if (!this.materialPickerButton) return;
    const disabled = !placement || Boolean(placement.isFolder);
    this.materialPickerButton.disabled = disabled;

    let id = null;
    let label = disabled ? '—' : 'Imported';
    if (placement && !placement.isFolder) {
      if (placement.isModel) {
        const materials = [...new Set(this.descendants(placement)
          .filter((child) => !child.isFolder && !child.isModel && child.material)
          .map((child) => child.material))];
        if (materials.length === 1) id = materials[0];
        else if (materials.length > 1) { id = '__mixed'; label = 'Mixed'; }
      } else {
        id = placement.material ?? (placement.primitiveType ? 'Plastic' : null);
      }
      if (id && id !== '__mixed') {
        const entry = this.materialRegistry?.get(id);
        label = entry?.name ?? (String(id).startsWith('mat-') ? 'Missing material' : String(id));
      }
    }

    this.activeMaterialId = id;
    if (this.materialPickerName) this.materialPickerName.textContent = label;
    if (this.materialPickerThumb) {
      if (id && id !== '__mixed') this.paintMaterialThumb(this.materialPickerThumb, id, 28);
      else this.materialPickerThumb.removeAttribute('src');
    }
    this.materialPickerGrid?.querySelectorAll('.material-picker-option').forEach((option) => {
      option.classList.toggle('active', option.dataset.materialId === id);
    });
  }

  refreshMaterialStrip() {
    const strip = this.root?.querySelector('.material-strip');
    if (!strip || !this.materialRegistry) return;
    const materials = this.materialRegistry.list();
    const buttons = materials.map((material) => {
      const key = material.builtIn ? material.name : material.id;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'material-strip-btn';
      button.dataset.materialId = key;
      button.title = material.name;
      button.innerHTML = '<img alt=""><span></span>';
      button.querySelector('span').textContent = material.name;
      this.paintMaterialThumb(button.querySelector('img'), key, 34);
      return button;
    });
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.className = 'material-strip-btn material-strip-manage';
    manage.dataset.action = 'material-manager';
    manage.title = 'Open the Material Manager';
    manage.innerHTML = `${MATERIAL_ICON}<span>MANAGE</span>`;
    strip.replaceChildren(...buttons, manage);
  }

  openMaterialManager() {
    if (!this.materialRegistry || !this.materialThumbnails) return;
    if (!this.materialManager) {
      this.materialManager = new MaterialManager({
        registry: this.materialRegistry,
        thumbnails: this.materialThumbnails,
      });
      this.materialManager.mount(this.root);
    }
    const id = this.activeMaterialId && this.activeMaterialId !== '__mixed' ? this.activeMaterialId : null;
    this.materialManager.open(id);
  }

  handleMaterialLibraryChange(id = null) {
    if (id) this.materialThumbnails?.invalidate(id);
    else this.materialThumbnails?.invalidateAll?.();
    this.renderMaterialPicker(this.materialPickerSearch?.value ?? '');
    this.refreshMaterialStrip();
    this.reapplyMaterials();
    this.syncProperties();
  }

  reapplyMaterials(materialId = null) {
    for (const placement of this.placements) {
      if (placement.isFolder || placement.isModel) continue;
      if (materialId && placement.material !== materialId) continue;
      applyAppearance(placement.root, placement);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Panel sizing                                                       */
  /* ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ */
  /* Lights (Roblox PointLight / SpotLight)                            */
  /* ------------------------------------------------------------------ */

  initLightUi() {
    this.propsLight = this.root.querySelector('.props-light');
    if (!this.propsLight) return;
    this.propsLight.innerHTML = `
      <span class="editor-eyebrow">LIGHT</span>
      <p class="service-hint">Roblox light properties. Insert a light with a part or Model selected to put it inside; a nested SpotLight sits on the chosen Face and shines out of it.</p>
      <div class="prop-line service-line">
        <span class="prop-key">Attached to</span>
        <span class="prop-light-attachment">Workspace</span>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Color</span>
        <div class="color-row">
          <input class="prop-light-color" type="color" value="#ffffff">
          <span class="prop-light-color-value">#ffffff</span>
        </div>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Brightness</span>
        <input class="prop-light-brightness prop-input" type="number" min="0" max="20" step="0.1" value="1">
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Range</span>
        <input class="prop-light-range prop-input" type="number" min="0.1" max="300" step="0.5" value="8">
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Shadows</span>
        <input class="prop-light-shadows service-check" type="checkbox">
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Enabled</span>
        <input class="prop-light-enabled service-check" type="checkbox" checked>
      </div>
      <div class="prop-line service-line light-spot-only">
        <span class="prop-key">Angle</span>
        <input class="prop-light-angle prop-input" type="number" min="0" max="180" step="1" value="90">
      </div>
      <div class="prop-line service-line light-spot-only">
        <span class="prop-key">Face</span>
        <select class="prop-light-face service-select"></select>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Flicker</span>
        <select class="prop-light-flicker service-select"></select>
      </div>
    `;

    this.lightColorInput = this.propsLight.querySelector('.prop-light-color');
    this.lightColorValue = this.propsLight.querySelector('.prop-light-color-value');
    this.lightBrightnessInput = this.propsLight.querySelector('.prop-light-brightness');
    this.lightRangeInput = this.propsLight.querySelector('.prop-light-range');
    this.lightShadowsInput = this.propsLight.querySelector('.prop-light-shadows');
    this.lightEnabledInput = this.propsLight.querySelector('.prop-light-enabled');
    this.lightAngleInput = this.propsLight.querySelector('.prop-light-angle');
    this.lightFaceSelect = this.propsLight.querySelector('.prop-light-face');
    this.lightFlickerSelect = this.propsLight.querySelector('.prop-light-flicker');
    this.lightSpotLines = [...this.propsLight.querySelectorAll('.light-spot-only')];
    this.lightAttachment = this.propsLight.querySelector('.prop-light-attachment');

    for (const face of LIGHT_FACES) {
      const option = document.createElement('option');
      option.value = face;
      option.textContent = face;
      this.lightFaceSelect.appendChild(option);
    }
    for (const flicker of LIGHT_FLICKERS) {
      const option = document.createElement('option');
      option.value = flicker;
      option.textContent = flicker;
      this.lightFlickerSelect.appendChild(option);
    }

    this.lightColorInput.addEventListener('focus', () => this.beginFieldEdit());
    this.lightColorInput.addEventListener('input', () => {
      this.lightColorValue.textContent = this.lightColorInput.value;
      this.setLightValue({ color: this.lightColorInput.value });
    });
    this.lightColorInput.addEventListener('change', () => this.endFieldEdit());

    const commitField = (input, apply) => {
      input.addEventListener('change', () => {
        this.beginFieldEdit();
        apply(input);
        this.endFieldEdit();
      });
    };

    /**
     * Numeric fields preview on every keystroke (`input`), so brightness 1 -> 10
     * relights the scene as you type. The edit is only recorded as one undo step
     * when the field is committed (Enter/blur), never per keystroke.
     */
    const liveNumberField = (input, apply) => {
      const read = () => {
        const raw = input.value.trim();
        if (raw === '' || raw === '-' || raw === '.') return null;
        const value = Number(raw);
        return Number.isFinite(value) ? value : null;
      };
      input.addEventListener('focus', () => this.beginFieldEdit());
      input.addEventListener('input', () => {
        const value = read();
        if (value === null) return;
        this.beginFieldEdit();
        apply(value);
      });
      const commit = () => {
        const value = read();
        if (value !== null) apply(value);
        this.endFieldEdit();
      };
      input.addEventListener('change', commit);
      input.addEventListener('blur', commit);
    };

    liveNumberField(this.lightBrightnessInput, (value) => this.setLightValue({ brightness: value }));
    liveNumberField(this.lightRangeInput, (value) => this.setLightValue({ range: value }));
    liveNumberField(this.lightAngleInput, (value) => this.setLightValue({ angle: value }));
    commitField(this.lightShadowsInput, (input) => this.setLightValue({ shadows: input.checked }));
    commitField(this.lightEnabledInput, (input) => this.setLightValue({ enabled: input.checked }));
    commitField(this.lightFaceSelect, (input) => this.setLightValue({ face: input.value }));
    commitField(this.lightFlickerSelect, (input) => this.setLightValue({ flicker: input.value }));
  }

  syncLightRows(placement) {
    const isLight = Boolean(placement?.isLight);
    if (this.propsLight) this.propsLight.hidden = !isLight;
    if (!isLight) return;
    if (this.lightAttachment) {
      this.lightAttachment.textContent = placement.parent ? this.displayName(placement.parent) : 'Workspace';
    }
    const config = normalizeLight(placement.light, placement.lightType);
    const set = (input, value) => {
      if (!input || document.activeElement === input) return;
      if (input.type === 'checkbox') input.checked = Boolean(value);
      else input.value = String(value);
    };
    set(this.lightColorInput, config.color);
    if (this.lightColorValue) this.lightColorValue.textContent = config.color;
    set(this.lightBrightnessInput, config.brightness);
    set(this.lightRangeInput, config.range);
    set(this.lightShadowsInput, config.shadows);
    set(this.lightEnabledInput, config.enabled);
    set(this.lightAngleInput, config.angle);
    if (this.lightFaceSelect && document.activeElement !== this.lightFaceSelect) {
      this.lightFaceSelect.value = config.face;
    }
    if (this.lightFlickerSelect && document.activeElement !== this.lightFlickerSelect) {
      this.lightFlickerSelect.value = config.flicker;
    }
    const spot = config.type === 'spot';
    for (const line of this.lightSpotLines ?? []) line.hidden = !spot;
  }

  setLightValue(patch) {
    const placement = this.selected;
    if (!placement?.isLight) return;
    placement.light = normalizeLight({ ...placement.light, ...patch }, placement.lightType);
    applyLightConfig(placement.root, placement.light, this.enabled);
    // A nested spot snaps onto its face, so keep the saved transform in step.
    this.writePlacementTransform(placement);
    this.updateHelpers();
    this.persist();
    this.refreshExplorer();
    this.syncLightRows(placement);
  }

  addLight(type) {
    const lightType = type === 'spot' ? 'spot' : 'point';
    const config = createLightConfig(lightType);
    const root = createLightObject(config, { editing: true });
    // Inserting while a part or Model is selected puts the light inside it.
    const parent = this.insertionParent(true);
    const reference = this.selected;
    const position = parent
      ? [0, 0, 0]
      : reference
        ? [reference.position[0] + 1.5, reference.position[1] + 1.5, reference.position[2]]
        : [this.camera.position.x, Math.max(2, this.camera.position.y - 2), this.camera.position.z - 4];
    const placement = {
      id: this.uniqueId(`light-${++this.primitiveSerial}`),
      name: this.uniqueName(LIGHT_LABELS[lightType]),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isLight: true,
      lightType,
      light: config,
      position: [...position],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: parent ?? null,
      parentId: parent ? parent.id : null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    this.insertPlacement(placement);
    if (parent) {
      // Point lights sit in the middle of the host; spot lights mount on its face.
      const bounds = parentLocalBounds(root);
      if (bounds && lightType === 'point') root.position.copy(bounds.getCenter(new THREE.Vector3()));
      applyLightConfig(root, placement.light, true);
      this.writePlacementTransform(placement);
      this.collapsed.delete(parent.id);
    }
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  setLightHelpersVisible(visible) {
    for (const placement of this.placements) {
      if (placement.isLight && placement.root) setLightHelperVisible(placement.root, visible);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Triggers                                                           */
  /* ------------------------------------------------------------------ */

  initTriggerUi() {
    this.propsTrigger = this.root.querySelector('.props-trigger');
    this.appearanceGroup = this.root.querySelector('.prop-appearance');
    if (!this.propsTrigger) return;
    this.propsTrigger.innerHTML = `
      <span class="editor-eyebrow">TRIGGER</span>
      <p class="service-hint">During play this volume runs an action when the player walks inside.</p>
      <div class="prop-line service-line">
        <span class="prop-key">Mode</span>
        <select class="prop-trigger-mode"></select>
      </div>
      <div class="prop-line trigger-summary-line">
        <span class="prop-key">Action</span>
        <span class="prop-trigger-summary">—</span>
      </div>
      <button type="button" class="material-service-open" data-action="open-triggers">EDIT TRIGGER</button>
    `;
    this.triggerModeSelect = this.propsTrigger.querySelector('.prop-trigger-mode');
    this.triggerSummary = this.propsTrigger.querySelector('.prop-trigger-summary');
    for (const mode of TRIGGER_MODES) {
      const option = document.createElement('option');
      option.value = mode.id;
      option.textContent = mode.label;
      this.triggerModeSelect.appendChild(option);
    }
    this.triggerModeSelect.addEventListener('change', () => {
      const placement = this.selected;
      if (!placement?.isTrigger) return;
      const mode = this.triggerModeSelect.value;
      placement.trigger = normalizeTrigger({ ...normalizeTrigger(placement.trigger), mode });
      applyTriggerAppearance(placement.root, mode);
      if (mode === 'teleport' && !placement.trigger.teleport.entryId) {
        placement.trigger.teleport.entryId = this.addEntryPointNear(placement).id;
      }
      this.persist();
      this.refreshExplorer();
      this.syncProperties();
    });
  }

  syncTriggerRows(placement) {
    const isTrigger = Boolean(placement?.isTrigger);
    if (this.propsTrigger) this.propsTrigger.hidden = !isTrigger;
    if (!isTrigger) return;
    const trigger = normalizeTrigger(placement.trigger);
    if (this.triggerModeSelect) this.triggerModeSelect.value = trigger.mode;
    if (this.triggerSummary) this.triggerSummary.textContent = describeTrigger(trigger, this.placements);
  }

  /** Static colliders follow the monster switch, including everything nested. */
  syncMonsterColliders(placement) {
    if (!placement) return;
    for (const item of [placement, ...(this.descendants?.(placement) ?? [])]) {
      if (item.monster?.enabled) this.collisions?.unregister(item);
      else this.collisions?.register(item);
    }
  }

  supportsMonster(placement) {
    return Boolean(placement)
      && !placement.isTrigger
      && !placement.isLight
      && !placement.isEntryPoint
      && !placement.isSpawn
      && !placement.isCheckpoint
      && !placement.isSoundEmitter
      && !placement.isText
      && !placement.isFolder;
  }

  /** "Belongs to" dropdown: every monster by name + route size, or the shared pool. */
  syncCheckpointOwner(placement) {
    const isCheckpoint = Boolean(placement?.isCheckpoint);
    if (this.checkpointOwnerLine) this.checkpointOwnerLine.hidden = !isCheckpoint;
    const select = this.checkpointOwnerSelect;
    if (!select || !isCheckpoint) return;
    const routes = resolveRoutes(this.placements);
    const ownerId = placement.routeMonsterId ?? '';
    const options = [['', `Shared route (${routes.shared.length})`]];
    for (const monster of this.placements.filter(isMonsterPlacement)) {
      const count = routes.dedicated.get(monster.id)?.length ?? 0;
      options.push([monster.id, `${monsterLabel(monster, this.placements)} (route: ${count})`]);
    }
    if (ownerId && !options.some(([value]) => value === ownerId)) options.push([ownerId, `${ownerId} (not a monster)`]);
    const signature = options.map((option) => option.join('=')).join('|');
    if (select.dataset.signature !== signature && document.activeElement !== select) {
      select.dataset.signature = signature;
      select.replaceChildren(...options.map(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
      }));
    }
    select.disabled = this.selection.length > 1;
    if (document.activeElement !== select) select.value = ownerId;
  }

  /** Route size line + button state of the selected monster. */
  syncMonsterRoute(placement) {
    if (!this.monsterRouteInfo) return;
    const routes = resolveRoutes(this.placements);
    const count = routes.routeFor(placement.id).length;
    const kind = routes.kindFor(placement.id);
    this.monsterRouteInfo.textContent = kind === 'none'
      ? 'no checkpoints'
      : `${count} checkpoint${count === 1 ? '' : 's'} (${kind === 'dedicated' ? 'own' : 'shared'})`;
    const usable = Boolean(placement.monster?.enabled) && this.selection.length === 1;
    for (const button of this.monsterRouteButtons) button.disabled = !usable;
  }

  /** Selects every checkpoint on the selected monster's route. */
  selectMonsterRoute() {
    const monster = this.selected;
    if (!isMonsterPlacement(monster)) return;
    const route = resolveRoutes(this.placements).routeFor(monster.id);
    if (route.length) this.setSelection(route, route[0]);
  }

  /** Appends the next numbered checkpoint to the selected monster's own route. */
  addMonsterCheckpoint() {
    const monster = this.selected;
    if (!isMonsterPlacement(monster)) return;
    const own = resolveRoutes(this.placements).dedicated.get(monster.id) ?? [];
    const next = own.reduce((max, item) => Math.max(max, normalizeCheckpointIndex(item.checkpointIndex, 0)), 0) + 1;
    let position = null;
    if (!own.length) {
      monster.root.updateWorldMatrix(true, false);
      position = monster.root.getWorldPosition(new THREE.Vector3()).toArray();
    }
    this.addCheckpoint({ ownerId: monster.id, index: next, position });
  }

  syncCheckpointRows(placement) {
    const isCheckpoint = Boolean(placement?.isCheckpoint);
    if (this.checkpointLine) this.checkpointLine.hidden = !isCheckpoint;
    this.syncCheckpointOwner(placement);
    if (!this.checkpointInput) return;
    this.checkpointInput.disabled = !placement || this.selection.length > 1;
    if (document.activeElement !== this.checkpointInput) {
      this.checkpointInput.value = String(normalizeCheckpointIndex(placement?.checkpointIndex, 1));
    }
  }

  /**
   * Monster rows: the clips come from the model's own animation pipeline, so a
   * walk cycle imported like any other GLB is enough to make it patrol.
   */
  syncMonsterRows(placement) {
    const supports = this.supportsMonster(placement);
    for (const line of this.monsterLines ?? []) line.hidden = !supports;
    if (!supports) return;
    const clips = this.animations?.clipsFor?.(placement) ?? [];
    const config = placement.monster
      ? normalizeMonster(placement.monster, clips)
      : { ...MONSTER_DEFAULTS };
    if (placement.monster) placement.monster = config;
    const disabled = this.selection.length !== 1;

    if (this.monsterSelect) {
      this.monsterSelect.disabled = disabled;
      if (document.activeElement !== this.monsterSelect) {
        this.monsterSelect.value = placement.monster?.enabled ? 'yes' : 'no';
      }
    }
    this.syncMonsterRoute(placement);
    for (const select of [this.monsterWalkSelect, this.monsterChaseSelect, this.monsterIdleSelect, this.monsterAttackSelect]) {
      if (!select) continue;
      const options = [['', 'Auto'], ...clips.map((clip) => [clip.name, clip.name])];
      select.replaceChildren(...options.map(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
      }));
      select.disabled = disabled;
    }
    if (this.monsterWalkSelect && document.activeElement !== this.monsterWalkSelect) {
      this.monsterWalkSelect.value = config.walkClip ?? '';
    }
    if (this.monsterChaseSelect && document.activeElement !== this.monsterChaseSelect) {
      this.monsterChaseSelect.value = config.chaseClip ?? '';
    }
    if (this.monsterIdleSelect && document.activeElement !== this.monsterIdleSelect) {
      this.monsterIdleSelect.value = config.idleClip ?? '';
    }
    if (this.monsterAttackSelect && document.activeElement !== this.monsterAttackSelect) {
      this.monsterAttackSelect.value = config.attackClip ?? '';
    }
    if (this.monsterRouteModeSelect) {
      this.monsterRouteModeSelect.disabled = disabled;
      if (document.activeElement !== this.monsterRouteModeSelect) this.monsterRouteModeSelect.value = config.routeMode;
    }
    const fields = [
      [this.monsterSpeedInput, config.speed],
      [this.monsterRunInput, config.chaseSpeed],
      [this.monsterViewInput, config.viewDistance],
      [this.monsterFovInput, config.fov],
      [this.monsterBufferInput, config.buffer],
      [this.monsterFacingInput, config.faceOffset],
      [this.monsterWaitInput, config.waitTime],
      [this.monsterClipSpeedInput, config.clipSpeed],
    ];
    for (const [input, value] of fields) {
      if (!input) continue;
      input.disabled = disabled;
      if (document.activeElement !== input) input.value = String(Math.round(value * 100) / 100);
    }
    if (this.monsterPreviewSelect) {
      this.monsterPreviewSelect.disabled = disabled;
      if (document.activeElement !== this.monsterPreviewSelect) {
        this.monsterPreviewSelect.value = config.preview ? 'yes' : 'no';
      }
    }
  }

  /**
   * The next numbered checkpoint marker, dropped in front of the camera.
   * `ownerId` attaches it to a monster's own route (with that route's next
   * `index`); `position` overrides where it lands.
   */
  addCheckpoint({ ownerId = null, index = null, position: at = null } = {}) {
    const next = index ?? this.placements
      .filter((item) => item.isCheckpoint)
      .reduce((max, item) => Math.max(max, normalizeCheckpointIndex(item.checkpointIndex, 0)), 0) + 1;
    const root = createCheckpointObject(next);
    const reference = this.selected;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const position = at ?? (reference && !ownerId
      ? [reference.position[0] + 2, 0, reference.position[2]]
      : [this.camera.position.x + forward.x * 6, 0, this.camera.position.z + forward.z * 6]);
    const placement = {
      id: this.uniqueId(`checkpoint-${++this.primitiveSerial}`),
      name: this.uniqueName('Checkpoint'),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isCheckpoint: true,
      checkpointIndex: next,
      routeMonsterId: ownerId,
      position,
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: null,
      parentId: null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(position);
    this.insertPlacement(placement);
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  /** Ribbon shortcut: make the selected model (or stop it being) a monster. */
  toggleMonsterRole() {
    const placement = this.selected;
    if (!this.supportsMonster(placement) || this.selection.length !== 1) return;
    const clips = this.animations?.clipsFor?.(placement) ?? [];
    const enabled = !placement.monster?.enabled;
    const before = this.snapshot(placement);
    placement.monster = normalizeMonster({ ...(placement.monster ?? MONSTER_DEFAULTS), enabled }, clips);
    this.syncMonsterColliders(placement);
    this.commitState(placement, before);
    this.syncProperties();
    this.refreshExplorer();
  }

  /** Checkpoints are level-authoring markers: hidden while playing. */
  setCheckpointsVisible(visible) {
    for (const placement of this.placements) {
      if (!placement.isCheckpoint || !placement.root) continue;
      placement.root.visible = visible;
      // Hidden markers must not be picked up by sound occlusion rays either,
      // so their raycast is parked while they are out of the editor.
      placement.root.traverse((child) => {
        if (!child.userData?.checkpointMarker && !child.userData?.checkpointNumber) return;
        if (!child.userData.checkpointRaycast) child.userData.checkpointRaycast = child.raycast;
        child.raycast = visible ? child.userData.checkpointRaycast : () => {};
      });
    }
  }

  /**
   * A trigger volume. Pass `teleport` to insert the teleport flavour, which also
   * drops a red entry point in the world and links the two.
   */
  addTrigger(mode = 'sound') {
    const triggerMode = TRIGGER_MODES.some((entry) => entry.id === mode) ? mode : 'sound';
    const parent = this.insertionParent(true);
    const reference = this.selected;
    const position = parent
      ? [0, 0, 0]
      : reference
        ? [reference.position[0] + 2, reference.position[1], reference.position[2]]
        : [this.camera.position.x, 1.5, this.camera.position.z - 5];
    const root = createTriggerObject(triggerMode);
    const config = createTriggerConfig();
    config.mode = triggerMode;
    const placement = {
      id: this.uniqueId(`trigger-${++this.primitiveSerial}`),
      name: this.uniqueName(triggerMode === 'teleport' ? 'Teleport Trigger' : 'Trigger'),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isTrigger: true,
      trigger: config,
      position: [...position],
      rotation: [0, 0, 0],
      scale: parent ? [1, 1, 1] : [6, 3, 6],
      color: null,
      transparency: 0,
      parent: parent ?? null,
      parentId: parent ? parent.id : null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    root.scale.fromArray(placement.scale);
    this.insertPlacement(placement);
    if (parent) {
      // A trigger inserted into a part or model covers exactly that host.
      const bounds = parentLocalBounds(root);
      if (bounds) {
        root.position.copy(bounds.getCenter(new THREE.Vector3()));
        const size = bounds.getSize(new THREE.Vector3());
        root.scale.set(Math.max(size.x, 0.1), Math.max(size.y, 0.1), Math.max(size.z, 0.1));
        this.writePlacementTransform(placement);
      }
      this.collapsed.delete(parent.id);
    }
    let entryPoint = null;
    if (triggerMode === 'teleport') {
      entryPoint = this.addEntryPointNear(placement);
      placement.trigger.teleport.entryId = entryPoint.id;
    }
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.openTriggerPanel();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        if (entryPoint) this.removePlacement(entryPoint);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        if (entryPoint) this.insertPlacement(entryPoint);
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  /** Drops a red entry point a few studs beside a teleport volume. */
  addEntryPointNear(triggerPlacement, offset = 5) {
    const origin = new THREE.Vector3();
    triggerPlacement?.root?.getWorldPosition(origin);
    return this.addEntryPoint([origin.x + offset, 1.1, origin.z]);
  }

  /** The landing marker for teleport triggers: a selectable, draggable red box. */
  addEntryPoint(position = [0, 1.1, 0]) {
    const root = createEntryPointObject();
    const placement = {
      id: this.uniqueId(`entry-${++this.primitiveSerial}`),
      name: this.uniqueName('Entry Point'),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isEntryPoint: true,
      position: [...position],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: null,
      parentId: null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    this.insertPlacement(placement);
    this.refreshExplorer();
    return placement;
  }

  openTriggerPanel() {
    if (!this.triggerPanel) {
      this.triggerPanel = new TriggerPanel({ editor: this });
      this.triggerPanel.mount(this.root);
    }
    this.triggerPanel.open(this.selected?.isTrigger ? this.selected.id : null);
  }

  setTriggersVisible(visible) {
    for (const placement of this.placements) {
      if (!placement.root) continue;
      // Entry points are editor-only markers; play mode hides them completely.
      if (placement.isEntryPoint) {
        placement.root.visible = visible;
        continue;
      }
      if (!placement.isTrigger) continue;
      // The root stays visible because the TriggerSystem tests its world box.
      // In play only the coloured outline remains, so the zone is still findable
      // without the translucent fill covering the view.
      placement.root.userData.triggerVolumeVisible = visible;
      for (const child of placement.root.children) {
        if (child.isLineSegments) {
          child.visible = true;
          if (child.material) child.material.opacity = visible ? 0.9 : 0.35;
        } else {
          child.visible = visible;
        }
      }
    }
  }

  /** Sound emitters are editor markers; play mode hides them completely. */
  setSoundEmittersVisible(visible) {
    for (const placement of this.placements) {
      if (!placement.isSoundEmitter || !placement.root) continue;
      placement.root.visible = visible;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sound emitters                                                     */
  /* ------------------------------------------------------------------ */

  initSoundUi() {
    this.propsSound = this.root.querySelector('.props-sound');
    if (!this.propsSound) return;
    this.propsSound.innerHTML = `
      <span class="editor-eyebrow">SOUND</span>
      <p class="service-hint">Plays a clip from this point in the world. During play the engine pans it in 3D and casts rays at nearby walls for occlusion and reverb.</p>
      <div class="prop-line service-line">
        <span class="prop-key">Clip</span>
        <select class="prop-sound-clip service-select"></select>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Volume</span>
        <input class="prop-sound-volume" type="range" min="0" max="100" step="1" value="80">
        <span class="prop-sound-volume-value">80%</span>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Pitch</span>
        <input class="prop-sound-pitch" type="range" min="50" max="200" step="5" value="100">
        <span class="prop-sound-pitch-value">100%</span>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Range</span>
        <input class="prop-sound-range prop-input" type="number" min="1" max="200" step="1" value="30">
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Loop</span>
        <input class="prop-sound-loop service-check" type="checkbox" checked>
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Autoplay</span>
        <input class="prop-sound-autoplay service-check" type="checkbox">
      </div>
      <div class="prop-line service-line">
        <span class="prop-key">Walls</span>
        <input class="prop-sound-occlude service-check" type="checkbox" checked>
      </div>
      <div class="trigger-inline">
        <button type="button" class="material-btn sound-preview-btn">PREVIEW</button>
        <button type="button" class="material-btn sound-import-btn">IMPORT AUDIO</button>
      </div>
    `;
    this.soundClipSelect = this.propsSound.querySelector('.prop-sound-clip');
    this.soundVolumeInput = this.propsSound.querySelector('.prop-sound-volume');
    this.soundVolumeValue = this.propsSound.querySelector('.prop-sound-volume-value');
    this.soundPitchInput = this.propsSound.querySelector('.prop-sound-pitch');
    this.soundPitchValue = this.propsSound.querySelector('.prop-sound-pitch-value');
    this.soundRangeInput = this.propsSound.querySelector('.prop-sound-range');
    this.soundLoopInput = this.propsSound.querySelector('.prop-sound-loop');
    this.soundAutoplayInput = this.propsSound.querySelector('.prop-sound-autoplay');
    this.soundOccludeInput = this.propsSound.querySelector('.prop-sound-occlude');
    this.soundPreviewButton = this.propsSound.querySelector('.sound-preview-btn');
    this.soundImportButton = this.propsSound.querySelector('.sound-import-btn');

    this.soundFileInput = document.createElement('input');
    this.soundFileInput.type = 'file';
    this.soundFileInput.accept = 'audio/*';
    this.soundFileInput.hidden = true;
    this.root.appendChild(this.soundFileInput);
    this.soundFileInput.addEventListener('change', () => this.importSoundFile());
    this.soundImportButton.addEventListener('click', () => this.soundFileInput.click());
    this.soundPreviewButton.addEventListener('click', () => this.toggleSoundPreview());

    this.soundClipSelect.addEventListener('change', () => {
      const placement = this.selected;
      if (!placement?.isSoundEmitter) return;
      const config = normalizeSoundEmitter(placement.sound);
      config.clip = this.soundClipSelect.value;
      config.name = BUILTIN_SOUNDS.find((item) => item.id === config.clip)?.label
        ?? this.soundClips.find((clip) => clip.id === config.clip)?.name
        ?? 'Sound';
      placement.sound = config;
      this.afterSoundChange(placement);
    });
    this.soundVolumeInput.addEventListener('input', () => {
      const placement = this.selected;
      if (!placement?.isSoundEmitter) return;
      const config = normalizeSoundEmitter(placement.sound);
      config.volume = Number(this.soundVolumeInput.value) / 100;
      placement.sound = config;
      this.soundVolumeValue.textContent = `${this.soundVolumeInput.value}%`;
      this.afterSoundChange(placement, true);
    });
    this.soundPitchInput.addEventListener('input', () => {
      const placement = this.selected;
      if (!placement?.isSoundEmitter) return;
      const config = normalizeSoundEmitter(placement.sound);
      config.pitch = Number(this.soundPitchInput.value) / 100;
      placement.sound = config;
      this.soundPitchValue.textContent = `${this.soundPitchInput.value}%`;
      this.afterSoundChange(placement, true);
    });
    this.soundRangeInput.addEventListener('change', () => {
      const placement = this.selected;
      if (!placement?.isSoundEmitter) return;
      const config = normalizeSoundEmitter(placement.sound);
      config.range = Number(this.soundRangeInput.value) || 30;
      placement.sound = normalizeSoundEmitter(config);
      this.soundRangeInput.value = String(placement.sound.range);
      this.afterSoundChange(placement);
    });
    for (const [input, key] of [
      [this.soundLoopInput, 'loop'],
      [this.soundAutoplayInput, 'autoplay'],
      [this.soundOccludeInput, 'occlude'],
    ]) {
      input.addEventListener('change', () => {
        const placement = this.selected;
        if (!placement?.isSoundEmitter) return;
        placement.sound = normalizeSoundEmitter({ ...placement.sound, [key]: input.checked });
        this.afterSoundChange(placement, true);
      });
    }

    listAudioClips().then((clips) => {
      this.soundClips = clips;
      this.syncSoundRows(this.selected);
    });
  }

  afterSoundChange(placement, restartPreview = false) {
    this.persist();
    this.refreshExplorer();
    if (restartPreview && this.soundPreview.placement === placement) {
      this.stopSoundPreview();
      this.playSoundPreview(placement);
    }
    if (this.soundSystem?.isPlaying(placement)) this.soundSystem.playEmitter(placement);
  }

  soundClipOptions() {
    return [
      ...BUILTIN_SOUNDS.map((sound) => [sound.id, `${sound.label} · built-in`]),
      ...this.soundClips.map((clip) => [clip.id, `${clip.name} · imported`]),
    ];
  }

  syncSoundRows(placement) {
    const isSound = Boolean(placement?.isSoundEmitter);
    if (this.propsSound) this.propsSound.hidden = !isSound;
    if (!isSound || !this.soundClipSelect) return;
    const config = normalizeSoundEmitter(placement.sound);
    const options = this.soundClipOptions();
    if (!options.some(([id]) => id === config.clip)) options.push([config.clip, `${config.name || 'Missing clip'} (missing)`]);
    this.soundClipSelect.replaceChildren(...options.map(([id, label]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      return option;
    }));
    if (document.activeElement !== this.soundClipSelect) this.soundClipSelect.value = config.clip;
    if (document.activeElement !== this.soundVolumeInput) this.soundVolumeInput.value = String(Math.round(config.volume * 100));
    this.soundVolumeValue.textContent = `${Math.round(config.volume * 100)}%`;
    if (document.activeElement !== this.soundPitchInput) this.soundPitchInput.value = String(Math.round(config.pitch * 100));
    this.soundPitchValue.textContent = `${Math.round(config.pitch * 100)}%`;
    if (document.activeElement !== this.soundRangeInput) this.soundRangeInput.value = String(config.range);
    this.soundLoopInput.checked = config.loop;
    this.soundAutoplayInput.checked = config.autoplay;
    this.soundOccludeInput.checked = config.occlude;
    this.soundPreviewButton.textContent = this.soundPreview.placement === placement ? 'STOP' : 'PREVIEW';
  }

  async importSoundFile() {
    const file = this.soundFileInput.files?.[0];
    this.soundFileInput.value = '';
    const placement = this.selected;
    if (!file || !placement?.isSoundEmitter) return;
    try {
      const record = await saveAudioClip({ name: file.name.replace(/\.[^.]+$/, ''), blob: file });
      this.soundClips = await listAudioClips();
      const config = normalizeSoundEmitter(placement.sound);
      config.clip = record.id;
      config.name = record.name;
      placement.sound = config;
      this.afterSoundChange(placement, true);
      this.syncProperties();
    } catch (error) {
      console.error('[Editor] Could not import the audio file.', error);
    }
  }

  playSoundPreview(placement) {
    if (!placement || !this.sounds) return;
    this.stopSoundPreview();
    const config = normalizeSoundEmitter(placement.sound);
    placement.root.updateWorldMatrix(true, false);
    const position = placement.root.getWorldPosition(new THREE.Vector3());
    const handle = this.sounds.play({
      clipId: config.clip,
      position,
      volume: config.volume,
      pitch: config.pitch,
      loop: false,
      maxDistance: config.range,
      occlude: config.occlude,
    });
    this.soundPreview = { placement, handle };
    if (this.soundPreviewButton) this.soundPreviewButton.textContent = 'STOP';
  }

  stopSoundPreview() {
    this.soundPreview.handle?.stop?.(0.1);
    this.soundPreview = { placement: null, handle: null };
    if (this.soundPreviewButton) this.soundPreviewButton.textContent = 'PREVIEW';
  }

  toggleSoundPreview() {
    const placement = this.selected;
    if (!placement?.isSoundEmitter) return;
    if (this.soundPreview.placement === placement) this.stopSoundPreview();
    else this.playSoundPreview(placement);
  }

  addSoundEmitter() {
    const parent = this.insertionParent(true);
    const reference = this.selected;
    const position = parent
      ? [0, 0, 0]
      : reference
        ? [reference.position[0] + 2, reference.position[1], reference.position[2]]
        : [this.camera.position.x, 1.5, this.camera.position.z - 5];
    const root = createSoundEmitterObject();
    const placement = {
      id: this.uniqueId(`sound-${++this.primitiveSerial}`),
      name: this.uniqueName('Sound'),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isSoundEmitter: true,
      sound: createSoundEmitterConfig(),
      position: [...position],
      rotation: [0, 0, 0],
      scale: [1.6, 1.6, 1.6],
      color: null,
      transparency: 0,
      parent: parent ?? null,
      parentId: parent ? parent.id : null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    root.scale.fromArray(placement.scale);
    this.insertPlacement(placement);
    if (parent) {
      const bounds = parentLocalBounds(root);
      if (bounds) root.position.copy(bounds.getCenter(new THREE.Vector3()));
      this.collapsed.delete(parent.id);
    }
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* Animation                                                          */
  /* ------------------------------------------------------------------ */

  animationTarget(placement = this.selected) {
    if (!placement || !this.animations) return null;
    const owner = this.animations.ownerOf(placement);
    return owner && this.animations.clipsFor(owner).length ? owner : null;
  }

  initAnimationUi() {
    this.animationSelect?.addEventListener('change', () => {
      const target = this.animationTarget();
      if (!target) return;
      this.setAnimationValue({ clip: this.animationSelect.value });
      if (this.animationPreviewing === target) {
        this.animations?.play(target, this.animationSelect.value, { restart: true });
      }
    });
    this.animationAutoplay?.addEventListener('change', () => {
      this.setAnimationValue({ autoplay: this.animationAutoplay.value === 'yes' });
    });
    this.animationLoop?.addEventListener('change', () => {
      this.setAnimationValue({ loop: this.animationLoop.value === 'yes' });
    });
  }

  syncAnimationRows(placement) {
    const target = this.animationTarget(placement);
    const clips = target ? this.animations?.clipsFor(target) ?? [] : [];
    for (const line of this.animationLines ?? []) line.hidden = !clips.length;
    if (!clips.length || !this.animationSelect) return;
    const config = normalizeAnimationConfig(target.animation, clips);
    target.animation = config;
    const options = clips.map((clip) => [clip.name, clip.name]);
    if (!options.length) return;
    this.animationSelect.replaceChildren(...options.map(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    }));
    if (document.activeElement !== this.animationSelect) this.animationSelect.value = config.clip ?? options[0][0];
    if (document.activeElement !== this.animationAutoplay) this.animationAutoplay.value = config.autoplay ? 'yes' : 'no';
    if (document.activeElement !== this.animationLoop) this.animationLoop.value = config.loop ? 'yes' : 'no';
    if (this.animationPreview) {
      this.animationPreview.textContent = this.animationPreviewing === target ? 'STOP' : 'PLAY';
      this.animationPreview.disabled = false;
    }
  }

  setAnimationValue(patch) {
    const target = this.animationTarget();
    if (!target) return;
    const clips = this.animations?.clipsFor(target) ?? [];
    target.animation = normalizeAnimationConfig({ ...target.animation, ...patch }, clips);
    this.persist();
    this.syncProperties();
    this.refreshExplorer();
  }

  toggleAnimationPreview() {
    const target = this.animationTarget();
    if (!target) return;
    if (this.animationPreviewing === target) {
      this.animations?.stop(target);
      this.animationPreviewing = null;
    } else {
      this.animations?.play(target, target.animation?.clip, { restart: true });
      this.animationPreviewing = target;
    }
    this.syncProperties();
  }

  /* ------------------------------------------------------------------ */
  /* Import map                                                         */
  /* ------------------------------------------------------------------ */

  initMapImportUi() {
    this.mapImportDialog = this.root.querySelector('.map-import-dialog');
    this.mapImportSummary = this.root.querySelector('.map-import-summary');
    this.mapImportInput = document.createElement('input');
    this.mapImportInput.type = 'file';
    this.mapImportInput.accept = '.json,application/json';
    this.mapImportInput.hidden = true;
    this.root.appendChild(this.mapImportInput);

    this.mapImportInput.addEventListener('change', async () => {
      const file = this.mapImportInput.files?.[0];
      this.mapImportInput.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data)) throw new Error('The file is not a layout array.');
        const cleaned = data.filter((item) => item && typeof item === 'object' && typeof item.id === 'string');
        if (!cleaned.length) throw new Error('The layout has no objects.');
        this.mapImportLayout = cleaned;
        this.mapImportSummary.textContent = `${file.name} contains ${cleaned.length} object${cleaned.length === 1 ? '' : 's'}. Importing replaces everything currently in this world.`;
        this.mapImportDialog.hidden = false;
      } catch (error) {
        console.error('[Editor] Could not read the map file.', error);
        this.mapImportLayout = null;
        this.mapImportSummary.textContent = 'That file is not a map-layout.json saved by this editor.';
        this.mapImportDialog.hidden = false;
      }
    });

    const close = () => {
      this.mapImportDialog.hidden = true;
      this.mapImportLayout = null;
    };
    this.root.querySelector('.map-import-close')?.addEventListener('click', close);
    this.root.querySelector('.map-import-cancel')?.addEventListener('click', close);
    this.mapImportDialog?.addEventListener('pointerdown', (event) => {
      if (event.target === this.mapImportDialog) close();
    });
    this.root.querySelector('.map-import-confirm')?.addEventListener('click', () => this.confirmMapImport());
  }

  /** Replaces the saved world with the imported file and reloads into it. */
  async confirmMapImport() {
    const layout = this.mapImportLayout;
    if (!Array.isArray(layout) || !layout.length) return;
    // Drop any queued save of the old map, or it could land after the import
    // and put the previous world back into the repo library.
    clearTimeout(this.repoSaveTimer);
    this.repoSavedJson = JSON.stringify(layout);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch (error) {
      console.warn('[Editor] Could not store the imported map.', error);
    }
    await saveRepoLayout(layout);
    window.location.reload();
  }

  /* ------------------------------------------------------------------ */
  /* Surface textures (Roblox Texture / Decal)                          */
  /* ------------------------------------------------------------------ */

  initTextureUi() {
    const appearance = this.root.querySelector('.material-line')?.closest('.prop-group');
    if (!appearance) return;

    const line = document.createElement('div');
    line.className = 'prop-line texture-line';
    line.innerHTML = `
      <span class="prop-key">Texture</span>
      <button class="texture-picker-button" type="button" title="Choose a surface image">
        <img class="texture-picker-thumb" alt="">
        <span class="texture-picker-name">None</span>
        <span class="material-picker-caret">▾</span>
      </button>
    `;
    appearance.appendChild(line);

    const faceLine = document.createElement('div');
    faceLine.className = 'prop-line texture-options';
    faceLine.hidden = true;
    faceLine.innerHTML = '<span class="prop-key">Face</span><select class="prop-texture-face"></select>';

    const studsLine = document.createElement('div');
    studsLine.className = 'prop-line texture-options';
    studsLine.hidden = true;
    studsLine.innerHTML = `
      <span class="prop-key">Studs/Tile</span>
      <div class="prop-grid texture-studs">
        <label><span>U</span><input type="number" min="0.1" step="0.25"></label>
        <label><span>V</span><input type="number" min="0.1" step="0.25"></label>
      </div>
    `;

    const opacityLine = document.createElement('div');
    opacityLine.className = 'prop-line texture-options';
    opacityLine.hidden = true;
    opacityLine.innerHTML = `
      <span class="prop-key">Decal Opacity</span>
      <input class="prop-texture-opacity" type="range" min="0" max="100" step="1" value="0">
      <span class="prop-texture-opacity-value">0%</span>
    `;
    appearance.append(faceLine, studsLine, opacityLine);

    this.texturePickerButton = line.querySelector('.texture-picker-button');
    this.texturePickerThumb = line.querySelector('.texture-picker-thumb');
    this.texturePickerName = line.querySelector('.texture-picker-name');
    this.textureFaceSelect = faceLine.querySelector('.prop-texture-face');
    this.textureStudInputs = [...studsLine.querySelectorAll('input')];
    this.textureOpacityInput = opacityLine.querySelector('.prop-texture-opacity');
    this.textureOpacityValue = opacityLine.querySelector('.prop-texture-opacity-value');
    this.textureOptionLines = [faceLine, studsLine, opacityLine];

    for (const face of TEXTURE_FACES) {
      const option = document.createElement('option');
      option.value = face;
      option.textContent = face;
      this.textureFaceSelect.appendChild(option);
    }

    const menu = document.createElement('div');
    menu.className = 'texture-picker-menu';
    menu.hidden = true;
    menu.innerHTML = `
      <div class="texture-picker-import">
        <input class="texture-picker-id" type="text" placeholder="rbxassetid://123456" spellcheck="false">
        <button class="material-btn primary texture-picker-pull" type="button">IMPORT FROM ROBLOX</button>
        <button class="material-btn texture-picker-upload" type="button">UPLOAD IMAGE</button>
      </div>
      <div class="texture-picker-status" hidden></div>
      <div class="texture-picker-grid"></div>
    `;
    this.root.appendChild(menu);
    this.texturePickerMenu = menu;
    this.texturePickerId = menu.querySelector('.texture-picker-id');
    this.texturePickerStatus = menu.querySelector('.texture-picker-status');
    this.texturePickerGrid = menu.querySelector('.texture-picker-grid');

    this.textureFileInput = document.createElement('input');
    this.textureFileInput.type = 'file';
    this.textureFileInput.accept = 'image/png,image/jpeg,image/webp,image/gif';
    this.textureFileInput.hidden = true;
    this.root.appendChild(this.textureFileInput);

    this.texturePickerButton.addEventListener('click', () => {
      if (this.texturePickerMenu.hidden) this.openTexturePicker();
      else this.closeTexturePicker();
    });
    menu.querySelector('.texture-picker-upload').addEventListener('click', () => this.textureFileInput.click());
    menu.querySelector('.texture-picker-pull').addEventListener('click', () => this.pullTextureFromRoblox());
    this.texturePickerId.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.pullTextureFromRoblox();
    });
    this.textureFileInput.addEventListener('change', () => {
      const file = this.textureFileInput.files?.[0];
      this.textureFileInput.value = '';
      if (file) this.addTextureFromFile(file);
    });

    this.textureFaceSelect.addEventListener('change', () => {
      this.beginFieldEdit();
      this.applyTextureFace(this.textureFaceSelect.value);
      this.endFieldEdit();
    });
    this.textureStudInputs.forEach((input, axis) => {
      const read = () => {
        const raw = input.value.trim();
        if (raw === '' || raw === '-' || raw === '.') return null;
        const value = Number(raw);
        return Number.isFinite(value) ? value : null;
      };
      const apply = () => {
        const value = read();
        if (value === null) return;
        this.applyTextureStuds(axis, value);
      };
      input.addEventListener('focus', () => this.beginFieldEdit());
      input.addEventListener('input', () => {
        this.beginFieldEdit();
        apply();
      });
      input.addEventListener('change', () => {
        apply();
        this.endFieldEdit();
      });
      input.addEventListener('blur', () => this.endFieldEdit());
    });
    this.textureOpacityInput.addEventListener('focus', () => this.beginFieldEdit());
    this.textureOpacityInput.addEventListener('input', () => {
      this.beginFieldEdit();
      this.applyTextureOpacity(Number(this.textureOpacityInput.value) / 100);
    });
    this.textureOpacityInput.addEventListener('change', () => this.endFieldEdit());

    document.addEventListener('pointerdown', (event) => {
      if (!this.texturePickerMenu || this.texturePickerMenu.hidden) return;
      if (this.texturePickerMenu.contains(event.target)) return;
      if (this.texturePickerButton.contains(event.target)) return;
      this.closeTexturePicker();
    }, true);
  }

  /** Parts that receive a texture, folding Models into their children. */
  textureTargets() {
    const targets = [];
    for (const placement of this.selection) {
      if (placement.isFolder) continue;
      if (placement.isModel) {
        targets.push(...this.descendants(placement).filter((child) => !child.isFolder && !child.isModel));
        continue;
      }
      targets.push(placement);
    }
    return targets;
  }

  syncTextureRows(placement) {
    if (!this.texturePickerButton) return;
    const single = placement && !placement.isFolder ? placement : null;
    const texture = single?.isModel
      ? (this.descendants(single).find((child) => child.texture)?.texture ?? null)
      : (single?.texture ?? null);
    const record = texture?.textureId ? this.materialRegistry?.getTexture(texture.textureId) : null;
    this.texturePickerButton.disabled = !placement || Boolean(placement.isFolder);
    this.texturePickerName.textContent = record?.name ?? (texture?.textureId ? 'Missing image' : 'None');
    const url = record ? this.materialRegistry.textureUrl(record.id) : null;
    if (url) this.texturePickerThumb.src = url;
    else this.texturePickerThumb.removeAttribute('src');
    for (const optionLine of this.textureOptionLines) optionLine.hidden = !texture;
    this.textureFaceSelect.disabled = !texture;
    if (texture) {
      this.textureFaceSelect.value = texture.face ?? 'Front';
      this.textureStudInputs[0].value = String(texture.studsPerTileU ?? 3);
      this.textureStudInputs[1].value = String(texture.studsPerTileV ?? 3);
      const opacity = Math.round((texture.transparency ?? 0) * 100);
      if (document.activeElement !== this.textureOpacityInput) this.textureOpacityInput.value = String(opacity);
      this.textureOpacityValue.textContent = `${opacity}%`;
    }
  }

  openTexturePicker() {
    if (!this.texturePickerMenu) return;
    this.texturePickerMenu.hidden = false;
    this.renderTexturePicker();
    const buttonRect = this.texturePickerButton.getBoundingClientRect();
    const menuRect = this.texturePickerMenu.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, buttonRect.right - menuRect.width));
    const top = Math.max(8, Math.min(window.innerHeight - menuRect.height - 8, buttonRect.bottom + 4));
    this.texturePickerMenu.style.left = `${left}px`;
    this.texturePickerMenu.style.top = `${top}px`;
  }

  closeTexturePicker() {
    if (this.texturePickerMenu) this.texturePickerMenu.hidden = true;
  }

  refreshTexturePicker() {
    if (this.texturePickerMenu && !this.texturePickerMenu.hidden) this.renderTexturePicker();
  }

  renderTexturePicker() {
    if (!this.texturePickerGrid) return;
    const textures = this.materialRegistry?.listTextures() ?? [];
    const none = document.createElement('button');
    none.type = 'button';
    none.className = 'texture-picker-option texture-picker-none';
    none.textContent = 'NONE';
    none.addEventListener('click', () => {
      this.beginFieldEdit();
      this.applyTextureId(null);
      this.endFieldEdit();
    });
    const options = textures.map((texture) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'texture-picker-option';
      button.title = texture.name;
      button.innerHTML = '<img alt=""><span></span>';
      button.querySelector('span').textContent = texture.name;
      button.querySelector('img').src = this.materialRegistry.textureUrl(texture.id) ?? '';
      button.addEventListener('click', () => {
        this.beginFieldEdit();
        this.applyTextureId(texture.id);
        this.endFieldEdit();
      });
      return button;
    });
    this.texturePickerGrid.replaceChildren(none, ...options);
  }

  setTextureStatus(text) {
    if (!this.texturePickerStatus) return;
    this.texturePickerStatus.hidden = !text;
    this.texturePickerStatus.textContent = text ?? '';
  }

  applyTextureId(textureId) {
    if (!this.selection.length) {
      this.setTextureStatus('Select a part first.');
      return;
    }
    for (const placement of this.textureTargets()) {
      if (!textureId) {
        placement.texture = null;
        disposeDecal(placement.root);
      } else {
        placement.texture = { ...defaultTexture(textureId), ...(placement.texture ?? {}), textureId };
      }
      applyAppearance(placement.root, placement);
    }
    this.closeTexturePicker();
    this.syncProperties();
    this.persist();
    this.updateHelpers();
  }

  applyTextureFace(face) {
    for (const placement of this.textureTargets()) {
      if (!placement.texture) continue;
      placement.texture.face = face;
      applyAppearance(placement.root, placement);
    }
  }

  applyTextureStuds(axis, value) {
    const studs = Math.max(0.1, Number(value) || 3);
    for (const placement of this.textureTargets()) {
      if (!placement.texture) continue;
      if (axis === 0) placement.texture.studsPerTileU = studs;
      else placement.texture.studsPerTileV = studs;
      applyAppearance(placement.root, placement);
    }
  }

  applyTextureOpacity(value) {
    const clamped = THREE.MathUtils.clamp(value, 0, 1);
    for (const placement of this.textureTargets()) {
      if (!placement.texture) continue;
      placement.texture.transparency = clamped;
      applyAppearance(placement.root, placement);
    }
    if (this.textureOpacityValue) this.textureOpacityValue.textContent = `${Math.round(clamped * 100)}%`;
  }

  async addTextureFromFile(file) {
    const record = {
      id: createTextureId(),
      name: file.name.replace(/\.[^.]+$/, '') || 'Image',
      blob: file,
      sourceId: null,
      createdAt: Date.now(),
    };
    await this.materialRegistry.saveTexture(record);
    this.applyTextureId(record.id);
    this.setTextureStatus(`Imported ${record.name}`);
  }

  async pullTextureFromRoblox() {
    const id = parseAssetId(this.texturePickerId?.value ?? '');
    if (!id) {
      this.setTextureStatus('Paste a Roblox asset id (rbxassetid://…).');
      return;
    }
    this.setTextureStatus(`Downloading asset ${id}…`);
    try {
      const image = await fetchRobloxImage(id);
      const record = {
        id: createTextureId(),
        name: `Roblox ${id}`,
        blob: image.blob,
        sourceId: String(id),
        createdAt: Date.now(),
      };
      await this.materialRegistry.saveTexture(record);
      this.texturePickerId.value = '';
      this.applyTextureId(record.id);
      this.setTextureStatus(`Imported asset ${id}`);
    } catch (error) {
      this.setTextureStatus(error.message);
    }
  }

  reapplyDecals() {
    for (const placement of this.placements) {
      if (placement.isFolder) continue;
      applyDecal(placement.root, placement, this.materialRegistry);
    }
  }

  initPanelResizers() {
    this.root.querySelectorAll('[data-resizer]').forEach((handle) => {
      handle.addEventListener('pointerdown', (event) => this.beginPanelResize(event, handle));
    });
  }

  applyPanelSizes() {
    const sidebar = this.root.querySelector('.editor-sidebar');
    if (!sidebar) return;
    if (Number.isFinite(this.panelSizes.sidebar)) sidebar.style.width = `${this.panelSizes.sidebar}px`;
    if (Number.isFinite(this.panelSizes.explorer)) {
      sidebar.style.setProperty('--explorer-height', `${this.panelSizes.explorer}%`);
    }
    if (this.assetPanel?.element && Number.isFinite(this.panelSizes.dock)) {
      this.assetPanel.element.style.width = `${this.panelSizes.dock}px`;
    }
  }

  beginPanelResize(event, handle) {
    if (event.button !== 0) return;
    event.preventDefault();
    const kind = handle.dataset.resizer;
    const sidebar = this.root.querySelector('.editor-sidebar');
    const explorer = this.root.querySelector('.explorer-panel');
    const dock = this.assetPanel?.element;
    if (!sidebar || !explorer) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const sidebarRect = sidebar.getBoundingClientRect();
    const startWidth = sidebarRect.width;
    const startDock = dock?.getBoundingClientRect().width ?? 0;
    const startExplorer = explorer.getBoundingClientRect().height;
    const column = kind !== 'panels';

    handle.classList.add('active');
    document.body.classList.add('panel-resizing', column ? 'resizing-col' : 'resizing-row');

    const move = (moveEvent) => {
      if (kind === 'sidebar') {
        const max = Math.max(260, Math.min(560, window.innerWidth - 340));
        const next = THREE.MathUtils.clamp(startWidth + (startX - moveEvent.clientX), 240, max);
        sidebar.style.width = `${Math.round(next)}px`;
        this.panelSizes.sidebar = Math.round(next);
      } else if (kind === 'dock' && dock) {
        const max = Math.max(200, Math.min(520, window.innerWidth - 340));
        const next = THREE.MathUtils.clamp(startDock + (moveEvent.clientX - startX), 180, max);
        dock.style.width = `${Math.round(next)}px`;
        this.panelSizes.dock = Math.round(next);
      } else if (kind === 'panels') {
        const total = sidebarRect.height;
        const max = Math.max(140, total - 170);
        const next = THREE.MathUtils.clamp(startExplorer + (moveEvent.clientY - startY), 110, max);
        const ratio = Math.round((next / total) * 1000) / 10;
        sidebar.style.setProperty('--explorer-height', `${ratio}%`);
        this.panelSizes.explorer = ratio;
      }
    };

    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      handle.classList.remove('active');
      document.body.classList.remove('panel-resizing', 'resizing-col', 'resizing-row');
      try {
        localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify(this.panelSizes));
      } catch (error) {
        console.warn('[Editor] Could not save panel sizes.', error);
      }
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
  }

  handleButtonClick(event) {
    const button = event.target.closest('button');
    if (!button || !this.root.contains(button)) return;

    if (button.dataset.tab) { this.setRibbonTab(button.dataset.tab); return; }
    if (button.dataset.shape) { this.addPrimitive(button.dataset.shape); return; }
    if (button.dataset.mode) { this.setMode(button.dataset.mode); return; }
    if (button.dataset.step) { this.setStep(Number(button.dataset.step)); return; }
    if (button.dataset.rotstep) { this.setRotateStep(Number(button.dataset.rotstep)); return; }
    if (button.dataset.color) {
      this.beginFieldEdit();
      this.applyColor(button.dataset.color);
      this.endFieldEdit();
      return;
    }
    if (button.dataset.command) { this.runCommand(button.dataset.command); return; }
    if (button.dataset.materialId) {
      this.beginFieldEdit();
      this.applyMaterial(button.dataset.materialId);
      this.endFieldEdit();
      this.closeMaterialPicker();
      return;
    }
    if (button.dataset.action === 'material-manager') { this.openMaterialManager(); return; }
    if (button.dataset.action === 'open-textures') { this.openTexturePicker(); return; }
    // TRIGGER / TELEPORT only open the editor; its CREATE buttons call addTrigger.
    if (button.dataset.action === 'add-trigger') { this.openTriggerPanel(); return; }
    if (button.dataset.action === 'add-checkpoint') { this.addCheckpoint(); return; }
    if (button.dataset.action === 'toggle-monster') { this.toggleMonsterRole(); return; }
    if (button.dataset.action === 'select-monster-route') { this.selectMonsterRoute(); return; }
    if (button.dataset.action === 'add-monster-checkpoint') { this.addMonsterCheckpoint(); return; }
    if (button.dataset.action === 'add-teleport') { this.openTriggerPanel(); return; }
    if (button.dataset.action === 'add-sound') { this.addSoundEmitter(); return; }
    if (button.dataset.action === 'open-triggers') { this.openTriggerPanel(); return; }
    if (button.dataset.action === 'import-map') { this.mapImportInput?.click(); return; }
    if (button.dataset.action === 'preview-animation') { this.toggleAnimationPreview(); return; }
    if (button.dataset.action === 'add-light') { this.addLight(button.dataset.lightType); return; }
    if (button.dataset.action === 'add-text') { this.openTextDialog(); return; }

    if (['play', 'edit', 'new-map'].includes(button.dataset.action)) {
      this.loadMenuDestination(button.dataset.action);
      return;
    }
    if (button.dataset.action === 'menu') this.showMenu();
    if (button.dataset.action === 'clone') this.cloneSelected();
    if (button.dataset.action === 'delete') this.deleteSelected();
    if (button.dataset.action === 'save') this.save();
    if (button.dataset.action === 'undo') this.performUndo();
    if (button.dataset.action === 'redo') this.performRedo();
    if (button.dataset.action === 'import-files') {
      this.assetPanel?.openDialog();
      this.assetPanel?.fileInput.click();
    }
    if (button.dataset.action === 'import-folder') {
      this.assetPanel?.openDialog();
      this.assetPanel?.folderInput.click();
    }
    if (button.dataset.action === 'toggle-assets') this.assetPanel?.toggle();
  }

  runCommand(command) {
    if (command === 'group') this.groupSelection();
    else if (command === 'ungroup') this.ungroupSelection();
    else if (command === 'select-all') this.selectAll();
    else if (command === 'select-children') this.selectChildren();
    else if (command === 'invert') this.invertSelection();
    else if (command === 'rename') this.renameSelected();
    else if (command === 'zoom') this.focusSelected();
    else if (command === 'copy') this.copySelected();
    else if (command === 'paste') this.pasteClipboard();
    else if (command === 'duplicate') this.cloneSelected();
    else if (command === 'delete') this.deleteSelected();
    else if (command === 'select-model') this.selectModelOfSelection();
    else if (command === 'insert-folder') this.addContainer('folder');
    else if (command === 'insert-model') this.addContainer('model');
    else if (command === 'insert-trigger' || command === 'insert-teleport') this.openTriggerPanel();
    else if (command === 'insert-sound') this.addSoundEmitter();
    else if (command === 'insert-text') this.openTextDialog();
    else if (command.startsWith('insert-light:')) this.addLight(command.slice('insert-light:'.length));
    else if (command.startsWith('insert-part:')) this.addPrimitive(command.slice('insert-part:'.length));
  }

  setRibbonTab(tab) {
    this.ribbonTab = tab;
    this.root.querySelectorAll('[data-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.tab === tab);
    });
    this.root.querySelectorAll('[data-panel]').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tab);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Lookups                                                             */
  /* ------------------------------------------------------------------ */

  placementById(id) {
    return this.placements.find((item) => item.id === id) ?? null;
  }

  displayName(placement) {
    if (!placement) return '';
    if (placement.isModel) return placement.name || 'Model';
    if (placement.isCheckpoint) return placement.name || 'Checkpoint';
    if (placement.isEntryPoint) return placement.name || 'Entry Point';
    if (placement.isSpawn) return placement.name || 'Spawn';
    if (placement.isSoundEmitter) return placement.name || 'Sound';
    if (placement.isText) return placement.name || 'Text';
    return placement.name || PRIMITIVE_LABELS[placement.primitiveType] || placement.assetId || placement.id;
  }

  uniqueName(base) {
    return uniqueNameList(this.placements.map((item) => this.displayName(item)), base);
  }

  uniqueId(base) {
    const taken = new Set(this.placements.map((item) => item.id));
    let id = base;
    while (taken.has(id)) {
      this.primitiveSerial += 1;
      id = `${base}-${this.primitiveSerial}`;
    }
    return id;
  }

  rootsOf(placement) {
    const list = [];
    let node = placement;
    while (node) {
      list.unshift(node);
      node = node.parent;
    }
    return list;
  }

  descendants(placement) {
    if (!placement?.children?.length) return [];
    return placement.children.flatMap((child) => [child, ...this.descendants(child)]);
  }

  topLevel() {
    return this.placements.filter((item) => !item.parent);
  }

  /** Models and Folders hold children in the Explorer; parts do not. */
  isContainer(placement) {
    return Boolean(placement && (placement.isModel || placement.isFolder));
  }

  /** Parts and imported assets: solids that can host lights/triggers, not other parts. */
  isPart(placement) {
    return Boolean(placement
      && !placement.isModel
      && !placement.isFolder
      && !placement.isLight
      && !placement.isTrigger
      && !placement.isEntryPoint
      && !placement.isSpawn
      && !placement.isCheckpoint
      && !placement.isSoundEmitter);
  }

  /** Anything that can own children in the Explorer (a part only owns non-parts). */
  canHoldChildren(placement) {
    return this.isContainer(placement) || this.isPart(placement);
  }

  canNestInto(holder, item) {
    if (this.isContainer(holder)) return true;
    return this.isPart(holder) && Boolean(item?.isLight || item?.isTrigger);
  }

  /** New objects go inside the selected container or part, otherwise beside the selection. */
  insertionParent(allowPart = false) {
    const placement = this.selected;
    if (!placement) return null;
    if (this.isContainer(placement)) return placement;
    if (allowPart && this.isPart(placement)) return placement;
    return placement.parent ?? null;
  }

  /* ------------------------------------------------------------------ */
  /* Explorer                                                           */
  /* ------------------------------------------------------------------ */

  refreshExplorer() {
    if (!this.explorerList) return;
    const filter = this.explorerSearch ? this.explorerSearch.value.trim().toLowerCase() : '';
    const rows = [];

    const walk = (placement, depth) => {
      if (filter) {
        const matches = this.displayName(placement).toLowerCase().includes(filter)
          || this.descendants(placement).some((child) => this.displayName(child).toLowerCase().includes(filter));
        if (!matches) return;
      }
      rows.push(this.createExplorerRow(placement, depth));
      if (this.canHoldChildren(placement) && !this.collapsed.has(placement.id)) {
        for (const child of placement.children) walk(child, depth + 1);
      }
    };

    for (const service of SERVICE_DEFS) {
      rows.push(this.createServiceRow(service));
      if (service.id !== 'workspace') continue;
      // Workspace is expanded by default and holds every top-level placement.
      if (!filter && this.collapsed.has(service.id)) continue;
      for (const placement of this.topLevel()) walk(placement, 1);
    }
    this.explorerList.replaceChildren(...rows);
    if (this.explorerCount) this.explorerCount.textContent = String(this.placements.length);
  }

  createServiceRow(service) {
    const row = document.createElement('div');
    row.className = 'explorer-row service';
    if (this.selectedService === service) row.classList.add('active', 'primary');
    row.dataset.service = service.id;

    const expand = document.createElement('span');
    expand.className = 'explorer-expand';
    if (service.id === 'workspace') {
      expand.dataset.toggle = service.id;
      expand.textContent = this.collapsed.has(service.id) ? '▸' : '▾';
    } else {
      expand.classList.add('empty');
    }

    const icon = document.createElement('span');
    icon.className = 'explorer-type service-icon';
    icon.innerHTML = service.icon;

    const name = document.createElement('span');
    name.className = 'explorer-name';
    name.textContent = service.name;

    row.append(expand, icon, name);
    return row;
  }

  createExplorerRow(placement, depth = 0) {
    const row = document.createElement('div');
    row.className = 'explorer-row';
    if (this.selection.includes(placement)) row.classList.add('active');
    if (placement === this.selected) row.classList.add('primary');
    if (placement === this.hovered) row.classList.add('hovered');
    row.dataset.placementId = placement.id;
    row.style.setProperty('--depth', String(depth));

    if (placement.isFolder) row.classList.add('folder');
    row.draggable = true;

    const expand = document.createElement('span');
    expand.className = 'explorer-expand';
    if (this.canHoldChildren(placement) && placement.children.length) {
      expand.dataset.toggle = placement.id;
      expand.textContent = this.collapsed.has(placement.id) ? '▸' : '▾';
    } else {
      expand.classList.add('empty');
    }

    const icon = document.createElement('span');
    icon.className = 'explorer-type';
    if (placement.isFolder) {
      icon.innerHTML = FOLDER_ICON;
      icon.style.color = placement.color || DEFAULT_FOLDER_COLOR;
    } else if (placement.isModel) {
      icon.innerHTML = MODEL_ICON;
    } else if (placement.isSpawn) {
      icon.innerHTML = SPAWN_ICON;
      icon.style.color = '#7dffc4';
    } else if (placement.isEntryPoint) {
      icon.innerHTML = ENTRY_POINT_ICON;
      icon.style.color = '#ff6b74';
    } else if (placement.isSoundEmitter) {
      icon.innerHTML = SOUND_ICON;
      icon.style.color = '#9ed4ff';
    } else if (placement.isTrigger) {
      icon.innerHTML = TRIGGER_ICON;
      icon.style.color = '#7ef0c4';
    } else if (placement.isText) {
      icon.innerHTML = TEXT_ICON;
      icon.style.color = '#ffd88a';
    } else if (placement.isLight) {
      icon.innerHTML = placement.lightType === 'spot' ? SPOT_LIGHT_ICON : POINT_LIGHT_ICON;
      icon.style.color = '#ffd88a';
    } else {
      icon.innerHTML = PART_ICONS[placement.primitiveType] ?? MODEL_ICON;
    }

    const name = document.createElement('span');
    name.className = 'explorer-name';
    name.textContent = this.displayName(placement);

    row.append(expand, icon, name);
    return row;
  }

  handleExplorerClick(event) {
    const toggle = event.target.closest('.explorer-expand');
    if (toggle && toggle.dataset.toggle) {
      const id = toggle.dataset.toggle;
      if (this.collapsed.has(id)) this.collapsed.delete(id);
      else this.collapsed.add(id);
      this.refreshExplorer();
      return;
    }

    const row = event.target.closest('.explorer-row');
    if (!row) {
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) this.select(null);
      return;
    }
    if (row.dataset.service) {
      this.selectService(row.dataset.service);
      return;
    }
    const placement = this.placementById(row.dataset.placementId);
    if (!placement) return;
    // Studio rules: click selects, Ctrl/Cmd toggles, Shift selects the range from the anchor,
    // Ctrl+Shift adds that range to the current selection.
    if (event.shiftKey) this.selectExplorerRange(placement, event.ctrlKey || event.metaKey);
    else if (event.ctrlKey || event.metaKey) this.toggleSelection(placement);
    else this.select(placement);
  }

  /**
   * Selects every row between the anchor and `placement` in the order the Explorer
   * currently shows them, so collapsed children and filtered-out rows are skipped.
   * The anchor stays where it was so the range can be re-aimed with another Shift+click.
   * @param {object} placement the clicked placement
   * @param {boolean} additive keep the existing selection (Ctrl+Shift)
   */
  selectExplorerRange(placement, additive = false) {
    const visibleIds = [...this.explorerList.querySelectorAll('.explorer-row[data-placement-id]')]
      .map((row) => row.dataset.placementId);
    const anchorIndex = visibleIds.indexOf(this.selectionAnchorId);
    const clickedIndex = visibleIds.indexOf(placement.id);
    if (anchorIndex < 0 || clickedIndex < 0) {
      this.select(placement);
      return;
    }
    const anchorId = this.selectionAnchorId;
    const [from, to] = anchorIndex <= clickedIndex ? [anchorIndex, clickedIndex] : [clickedIndex, anchorIndex];
    const range = visibleIds.slice(from, to + 1).map((id) => this.placementById(id)).filter(Boolean);
    this.setSelection(additive ? [...this.selection, ...range] : range, placement);
    this.selectionAnchorId = anchorId;
  }

  openExplorerMenu(placement, clientX, clientY) {
    this.closeContextMenu();
    if (placement && !this.selection.includes(placement)) this.select(placement);

    const hasSelection = this.selection.length > 0;
    const hasModel = this.selection.some((item) => item.isModel);
    const hasChildren = this.selection.some((item) => item.children.length);

    const items = [
      ['insert', 'Insert', '', true, ACTION_ICONS.insert],
      ['separator'],
      ['rename', 'Rename', 'F2', hasSelection, ACTION_ICONS.rename],
      ['duplicate', 'Duplicate', 'Ctrl+D', hasSelection, ACTION_ICONS.clone],
      ['copy', 'Copy', 'Ctrl+C', hasSelection, ACTION_ICONS.copy],
      ['paste', 'Paste Into', 'Ctrl+V', Boolean(this.clipboard), ACTION_ICONS.paste],
      ['separator'],
      ['group', 'Group', 'Ctrl+G', hasSelection, ACTION_ICONS.group],
      ['ungroup', 'Ungroup', 'Ctrl+U', hasModel, ACTION_ICONS.ungroup],
      ['select-children', 'Select Children', '', hasChildren, ACTION_ICONS.children],
      ['zoom', 'Zoom To', 'F', hasSelection, ACTION_ICONS.zoom],
      ['separator'],
      ['delete', 'Delete', 'Del', hasSelection, ACTION_ICONS.delete],
    ];

    const menu = document.createElement('div');
    menu.className = 'explorer-menu';
    menu.addEventListener('mouseover', (event) => {
      const button = event.target.closest('button');
      if (button && !button.classList.contains('has-submenu')) this.closeInsertMenu();
    });
    for (const entry of items) {
      if (entry[0] === 'separator') {
        const separator = document.createElement('div');
        separator.className = 'menu-sep';
        menu.appendChild(separator);
        continue;
      }
      const [command, label, hint, enabled, icon] = entry;
      const button = document.createElement('button');
      button.dataset.command = command;
      button.disabled = !enabled;
      button.innerHTML = `<span class="menu-icon">${icon ?? ''}</span><span class="menu-label">${label}</span><kbd>${hint}</kbd>`;
      if (command === 'insert') {
        button.classList.add('has-submenu');
        button.addEventListener('mouseenter', () => this.openInsertMenu(button));
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          if (this.insertMenu) this.closeInsertMenu();
          else this.openInsertMenu(button);
        });
      } else {
        button.addEventListener('click', () => {
          this.closeContextMenu();
          this.runCommand(command);
        });
      }
      menu.appendChild(button);
    }

    this.root.appendChild(menu);
    const width = menu.offsetWidth || 190;
    const height = menu.offsetHeight || 300;
    menu.style.left = `${Math.max(6, Math.min(clientX, window.innerWidth - width - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(clientY, window.innerHeight - height - 6))}px`;
    this.contextMenu = menu;
  }

  /** Studio-style Insert submenu: containers first, then the primitives, all with icons. */
  openInsertMenu(anchor) {
    this.closeInsertMenu();
    const entries = [
      ['insert-folder', 'Folder', 'Ctrl+Shift+F', ACTION_ICONS.folder],
      ['insert-model', 'Model', '', MODEL_ICON],
      ['insert-trigger', 'Trigger', '', TRIGGER_ICON],
      ['insert-sound', 'Sound', '', SOUND_ICON],
      ['insert-text', '3D Text', '', TEXT_ICON],
      ['insert-light:point', 'PointLight', '', POINT_LIGHT_ICON],
      ['insert-light:spot', 'SpotLight', '', SPOT_LIGHT_ICON],
      ...Object.keys(PRIMITIVE_LABELS).map((type) => [`insert-part:${type}`, PRIMITIVE_LABELS[type], '', PART_ICONS[type]]),
    ];
    const menu = document.createElement('div');
    menu.className = 'explorer-menu explorer-submenu';
    menu.addEventListener('mouseleave', (event) => {
      if (!menu.contains(event.relatedTarget)) this.closeInsertMenu();
    });
    for (const [command, label, hint, icon] of entries) {
      const button = document.createElement('button');
      button.dataset.command = command;
      button.innerHTML = `<span class="menu-icon">${icon}</span><span class="menu-label">${label}</span><kbd>${hint}</kbd>`;
      button.addEventListener('click', () => {
        this.closeContextMenu();
        this.runCommand(command);
      });
      menu.appendChild(button);
    }
    this.root.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth || 190;
    const height = menu.offsetHeight || 320;
    menu.style.left = `${Math.max(6, Math.min(rect.right - 3, window.innerWidth - width - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(rect.top - 4, window.innerHeight - height - 6))}px`;
    this.insertMenu = menu;
  }

  closeInsertMenu() {
    if (!this.insertMenu) return;
    this.insertMenu.remove();
    this.insertMenu = null;
  }

  closeContextMenu() {
    this.closeInsertMenu();
    if (!this.contextMenu) return;
    this.contextMenu.remove();
    this.contextMenu = null;
  }

  /* ------------------------------------------------------------------ */
  /* Explorer drag & drop                                               */
  /* ------------------------------------------------------------------ */

  handleExplorerDragStart(event) {
    const row = event.target.closest?.('.explorer-row');
    const dragged = row ? this.placementById(row.dataset.placementId) : null;
    if (!dragged || event.target.closest?.('[contenteditable="true"]')) {
      event.preventDefault();
      return;
    }
    this.dragPlacementSet = this.selection.includes(dragged) ? [...this.selection] : [dragged];
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-placement-id', dragged.id);
    for (const item of this.explorerList.querySelectorAll('.explorer-row')) {
      if (this.dragPlacementSet.some((placement) => placement.id === item.dataset.placementId)) item.classList.add('dragging');
    }
  }

  /** Target container under the pointer, plus whether that drop is legal. */
  explorerDropTargetFor(event) {
    const types = [...(event.dataTransfer?.types ?? [])].map((type) => type.toLowerCase());
    if (!types.includes('application/x-placement-id')) return null;
    const row = event.target.closest?.('.explorer-row');
    const isWorkspace = row?.dataset.service === 'workspace';
    const hovered = row && !row.dataset.service ? this.placementById(row.dataset.placementId) : null;
    const target = hovered && this.canHoldChildren(hovered) ? hovered : null;
    // The Workspace row and the empty area below the rows both mean "top level";
    // dropping on a plain part or another service is not a move.
    const valid = (isWorkspace || !row) ? this.canDropInto(null) : (Boolean(target) && this.canDropInto(target));
    return { target, valid, row };
  }

  canDropInto(target) {
    const items = this.dragPlacementSet?.length ? this.dragPlacementSet : (this.selected ? [this.selected] : []);
    if (!items.length) return false;
    if (!target) return items.some((item) => item.parent);
    return items.every((item) => item !== target
      && !this.descendants(item).includes(target)
      && item.parent !== target
      && this.canNestInto(target, item));
  }

  handleExplorerDragOver(event) {
    const info = this.explorerDropTargetFor(event);
    if (!info) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = info.valid ? 'move' : 'none';
    this.clearExplorerDrop();
    if (!info.valid) return;
    this.explorerDropTarget = info.target;
    if (info.target) {
      const row = [...this.explorerList.querySelectorAll('.explorer-row')]
        .find((item) => item.dataset.placementId === info.target.id);
      row?.classList.add('drop-into');
    } else if (info.row?.dataset.service === 'workspace') {
      info.row.classList.add('drop-into');
    } else if (!info.row) {
      this.explorerList.classList.add('drop-root');
    }
  }

  handleExplorerDragLeave(event) {
    if (!this.explorerList.contains(event.relatedTarget)) this.clearExplorerDrop();
  }

  clearExplorerDrop() {
    this.explorerDropTarget = null;
    if (!this.explorerList) return;
    for (const row of this.explorerList.querySelectorAll('.explorer-row')) {
      row.classList.remove('drop-into', 'dragging');
    }
    this.explorerList.classList.remove('drop-root');
  }

  handleExplorerDrop(event) {
    const info = this.explorerDropTargetFor(event);
    if (!info) return;
    event.preventDefault();
    const target = info.target;
    const items = this.dragPlacementSet?.length ? [...this.dragPlacementSet] : (this.selected ? [this.selected] : []);
    this.dragPlacementSet = null;
    this.clearExplorerDrop();
    if (!info.valid) return;

    const moves = items.filter((item) => item.parent !== target
      && item !== target
      && !this.descendants(item).includes(target));
    if (!moves.length) return;

    const before = this.captureHierarchy(moves);
    for (const item of moves) this.reparent(item, target);
    if (target) this.collapsed.delete(target.id);
    this.persist();
    this.refreshExplorer();
    this.attachGizmo();
    this.updateHelpers();
    this.syncProperties();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.restoreHierarchy(before);
        this.persist();
        this.refreshExplorer();
        this.attachGizmo();
        this.updateHelpers();
        this.syncProperties();
      },
      redo: () => {
        for (const item of moves) this.reparent(item, target);
        if (target) this.collapsed.delete(target.id);
        this.persist();
        this.refreshExplorer();
        this.attachGizmo();
        this.updateHelpers();
        this.syncProperties();
      },
    });
  }

  renameSelected() {
    const placement = this.selected;
    if (!placement) return;
    this.refreshExplorer();
    const row = [...this.explorerList.querySelectorAll('.explorer-row')]
      .find((item) => item.dataset.placementId === placement.id);
    const name = row?.querySelector('.explorer-name');
    if (name && row) {
      this.beginRename(name, row);
      return;
    }
    if (this.nameInput) {
      this.nameInput.focus();
      this.nameInput.select();
    }
  }

  beginRename(nameElement, row) {
    if (!row || nameElement.isContentEditable) return;
    const placement = this.placementById(row.dataset.placementId);
    if (!placement) return;
    if (!this.selection.includes(placement)) this.select(placement);
    const original = this.displayName(placement);
    nameElement.contentEditable = 'true';
    nameElement.textContent = original;
    nameElement.focus();
    const range = document.createRange();
    range.selectNodeContents(nameElement);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);

    const finish = (commit) => {
      nameElement.contentEditable = 'false';
      nameElement.removeEventListener('keydown', onKey);
      nameElement.removeEventListener('blur', onBlur);
      if (!commit) {
        this.refreshExplorer();
        return;
      }
      const next = nameElement.textContent.trim();
      if (!next || next === original) {
        this.refreshExplorer();
        return;
      }
      const before = this.snapshot(placement);
      placement.name = next;
      this.commitStates([{ placement, before }]);
      this.refreshExplorer();
      this.syncProperties();
    };
    const onKey = (event) => {
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      if (event.key === 'Escape') { event.preventDefault(); finish(false); }
      event.stopPropagation();
    };
    const onBlur = () => finish(true);
    nameElement.addEventListener('keydown', onKey);
    nameElement.addEventListener('blur', onBlur);
  }

  /* ------------------------------------------------------------------ */
  /* Selection                                                          */
  /* ------------------------------------------------------------------ */

  select(placement) {
    this.setSelection(placement ? [placement] : [], placement ?? null);
  }

  /** Services are selected like Studio's: their settings replace the object properties. */
  selectService(id) {
    const service = SERVICE_DEFS.find((item) => item.id === id);
    if (!service) return;
    this.selectedService = service;
    this.renderedService = null;
    this.selection = [];
    this.selected = null;
    this.transformControls.detach();
    this.updateHelpers();
    this.syncProperties();
    this.refreshExplorer();
  }

  setSelection(list, primary = null) {
    if (this.soundPreview.placement && !list.includes(this.soundPreview.placement)) this.stopSoundPreview();
    const unique = [...new Set(list.filter(Boolean))];
    this.selectedService = null;
    this.selection = unique;
    this.selected = primary && unique.includes(primary) ? primary : (unique[unique.length - 1] ?? null);
    this.selectionAnchorId = this.selected?.id ?? null;
    this.attachGizmo();
    this.updateHelpers();
    this.syncProperties();
    this.refreshExplorer();
  }

  toggleSelection(placement) {
    if (this.selection.includes(placement)) {
      this.setSelection(this.selection.filter((item) => item !== placement), this.selected === placement ? null : this.selected);
      return;
    }
    this.setSelection([...this.selection, placement], placement);
  }

  selectAll() {
    this.setSelection(this.topLevel());
  }

  selectChildren() {
    const models = this.selection.filter((item) => item.children.length);
    if (!models.length) return;
    this.setSelection(models.flatMap((model) => model.children));
  }

  invertSelection() {
    const current = new Set(this.selection);
    this.setSelection(this.topLevel().filter((item) => !current.has(item)));
  }

  selectModelOfSelection() {
    const placement = this.selected;
    if (!placement) return;
    const root = this.rootsOf(placement)[0];
    this.select(root);
  }

  attachGizmo() {
    if (!this.selected || this.selection.length === 0 || this.selectToolMode || this.selected.isFolder) {
      this.transformControls.detach();
      return;
    }
    if (this.selection.length > 1) {
      const bounds = new THREE.Box3();
      for (const placement of this.selection) bounds.expandByObject(placement.root);
      const center = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
      this.proxy.position.copy(center);
      this.proxy.quaternion.identity();
      this.proxy.scale.set(1, 1, 1);
      this.proxy.updateMatrixWorld(true);
      this.transformControls.attach(this.proxy);
      return;
    }
    this.transformControls.attach(this.selected.root);
  }

  setHovered(placement) {
    if (this.hovered === placement) return;
    this.hovered = placement;
    this.hoverHelper.visible = Boolean(placement) && this.enabled;
    if (placement) this.hoverHelper.setFromObject(placement.root);
    this.canvas.style.cursor = placement ? 'pointer' : '';
    this.refreshExplorer();
  }

  pickPlacement(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const roots = this.topLevel().map((item) => item.root).filter(Boolean);
    const hits = this.raycaster.intersectObjects(roots, true);
    if (!hits.length) return null;
    let object = hits[0].object;
    while (object && !object.userData.editorPlacement) object = object.parent;
    return object?.userData.editorPlacement ?? null;
  }

  /** Alt+click selects the outermost Model, like Studio. */
  resolveSelectionTarget(placement, alt) {
    if (!placement) return null;
    if (!alt) return placement;
    const root = this.rootsOf(placement)[0];
    return root ?? placement;
  }

  handleCanvasPointerDown(event) {
    if (!this.enabled) return;
    this.pointerClient = { x: event.clientX, y: event.clientY };
    if (event.button !== 0) return;
    if (this.transformControls.dragging || this.transformControls.axis) return;
    this.closeContextMenu();
    this.pointerDown = {
      x: event.clientX,
      y: event.clientY,
      additive: event.shiftKey || event.ctrlKey || event.metaKey,
      alt: event.altKey,
      dragging: false,
    };
  }

  handlePointerMove(event) {
    if (!this.pointerDown) return;
    const dx = event.clientX - this.pointerDown.x;
    const dy = event.clientY - this.pointerDown.y;
    if (!this.pointerDown.dragging && Math.hypot(dx, dy) < 5) return;
    this.pointerDown.dragging = true;
    const left = Math.min(this.pointerDown.x, event.clientX);
    const top = Math.min(this.pointerDown.y, event.clientY);
    const box = this.marqueeElement;
    if (!box) return;
    box.hidden = false;
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${Math.abs(dx)}px`;
    box.style.height = `${Math.abs(dy)}px`;
  }

  finishPointerInteraction(event) {
    if (!this.pointerDown) return;
    const state = this.pointerDown;
    this.pointerDown = null;
    if (this.marqueeElement) this.marqueeElement.hidden = true;

    if (state.dragging) {
      const left = Math.min(state.x, event.clientX);
      const top = Math.min(state.y, event.clientY);
      const right = Math.max(state.x, event.clientX);
      const bottom = Math.max(state.y, event.clientY);
      const inside = this.placementsInRect({ left, top, right, bottom });
      if (state.additive) this.setSelection([...new Set([...this.selection, ...inside])]);
      else this.setSelection(inside);
      return;
    }

    const hit = this.pickPlacement(event);
    const target = this.resolveSelectionTarget(hit, state.alt);
    if (!target) {
      if (!state.additive) this.select(null);
      return;
    }
    if (state.additive) this.toggleSelection(target);
    else this.select(target);
  }

  /** Screen-space box selection over every top-level object. */
  placementsInRect(rect) {
    const canvasRect = this.canvas.getBoundingClientRect();
    const corner = new THREE.Vector3();
    const box = new THREE.Box3();
    const picked = [];

    for (const placement of this.topLevel()) {
      box.setFromObject(placement.root);
      if (box.isEmpty()) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let index = 0; index < 8; index += 1) {
        corner.set(
          index & 1 ? box.max.x : box.min.x,
          index & 2 ? box.max.y : box.min.y,
          index & 4 ? box.max.z : box.min.z,
        ).project(this.camera);
        const x = canvasRect.left + ((corner.x + 1) / 2) * canvasRect.width;
        const y = canvasRect.top + ((1 - corner.y) / 2) * canvasRect.height;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      if (maxX < rect.left || minX > rect.right || maxY < rect.top || minY > rect.bottom) continue;
      picked.push(placement);
    }
    return picked;
  }

  updateHelpers() {
    while (this.helpers.length < Math.max(this.selection.length, 1)) {
      const helper = new THREE.BoxHelper(new THREE.Object3D(), SELECTION_COLOR);
      helper.visible = false;
      this.scene.add(helper);
      this.helpers.push(helper);
    }
    this.helpers.forEach((helper, index) => {
      const placement = this.selection[index];
      helper.visible = Boolean(placement) && this.enabled && !placement.isFolder;
      if (placement && !placement.isFolder) helper.setFromObject(placement.root);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Properties                                                         */
  /* ------------------------------------------------------------------ */

  beginFieldEdit() {
    if (!this.selection.length) return;
    if (!this.fieldBefore) this.fieldBefore = this.captureSelection();
  }

  endFieldEdit() {
    if (!this.fieldBefore) return;
    const before = this.fieldBefore;
    this.fieldBefore = null;
    this.commitStates(before);
  }

  commitName() {
    const placement = this.selected;
    if (!placement || !this.nameInput) return;
    if (this.selection.length > 1) { this.syncProperties(); return; }
    const next = this.nameInput.value.trim();
    if (!next || next === this.displayName(placement)) return;
    const before = this.fieldBefore ?? this.snapshot(placement);
    this.fieldBefore = null;
    placement.name = next;
    this.commitStates([{ placement, before }]);
    this.refreshExplorer();
  }

  applyColor(hex) {
    if (!this.selection.length) return;
    for (const placement of this.selection) {
      if (placement.isModel) continue;
      placement.color = hex;
      // Folder colour only tints its Explorer icon.
      if (placement.isFolder) continue;
      applyAppearance(placement.root, placement);
    }
    this.refreshExplorer();
    if (this.colorValue) this.colorValue.textContent = hex;
  }

  applyMaterial(name) {
    if (!this.selection.length || !this.materialRegistry?.get(name)) return;
    const targets = [];
    for (const placement of this.selection) {
      if (placement.isFolder) continue;
      if (placement.isModel) {
        targets.push(...this.descendants(placement).filter((child) => !child.isFolder && !child.isModel));
        continue;
      }
      targets.push(placement);
    }
    for (const placement of targets) {
      placement.material = name;
      applyAppearance(placement.root, placement);
    }
    this.reapplyMaterials(name);
    this.syncMaterialPicker(this.selected);
  }

  applyTransparency(value) {
    if (!this.selection.length) return;
    const clamped = THREE.MathUtils.clamp(value, 0, 1);
    for (const placement of this.selection) {
      if (placement.isModel || placement.isFolder) continue;
      placement.transparency = clamped;
      applyAppearance(placement.root, placement);
    }
    if (this.transparencyValue) this.transparencyValue.textContent = `${Math.round(clamped * 100)}%`;
  }

  applyPropertyInput(group, axis, value) {
    for (const placement of this.selection) {
      if (group === 'position') placement.position[axis] = value;
      else if (group === 'rotation') placement.rotation[axis] = THREE.MathUtils.degToRad(value);
      else if (group === 'scale') placement.scale[axis] = Math.max(0.05, value);

      placement.root.position.fromArray(placement.position);
      placement.root.rotation.fromArray(placement.rotation);
      placement.root.scale.fromArray(placement.scale);
      if (placement.primitiveType) {
        applyTextureWrap(placement.root, placement, this.materialRegistry?.renderFor(placement.material ?? 'Plastic') ?? null);
      }
      this.collisions?.markDirty(placement);
    }
    this.refreshNestedLights(this.selected);
    this.refreshExplorer();
  }

  syncProperties() {
    const service = this.selectedService;
    if (this.propsObject) this.propsObject.hidden = Boolean(service);
    if (this.propsTrigger) this.propsTrigger.hidden = true;
    if (this.propsLight) this.propsLight.hidden = true;
    if (this.propsSound) this.propsSound.hidden = true;
    if (this.serviceBody) this.serviceBody.hidden = !service;
    if (service) {
      if (this.selectedLabel) this.selectedLabel.textContent = service.name;
      this.renderServiceProperties(service);
      return;
    }
    this.renderedService = null;

    const placement = this.selected;
    const count = this.selection.length;
    const disabled = !placement;

    if (this.selectedLabel) {
      if (count > 1) this.selectedLabel.textContent = `${count} objects selected`;
      else this.selectedLabel.textContent = placement ? this.displayName(placement) : 'Nothing selected';
    }

    // Folders are pure containers: only their name and icon colour are editable.
    const isFolder = Boolean(placement?.isFolder);
    const set = (input, value, extraDisabled = false) => {
      if (!input) return;
      input.disabled = disabled || extraDisabled;
      if (document.activeElement === input) return;
      input.value = value;
    };
    const format = (value) => String(Math.round(value * 1000) / 1000);

    set(this.nameInput, placement ? this.displayName(placement) : '');
    if (this.nameInput) this.nameInput.disabled = disabled || count > 1;

    if (placement) {
      this.propInputs.position.forEach((input, axis) => set(input, format(placement.position[axis]), isFolder));
      this.propInputs.rotation.forEach((input, axis) => set(input, format(THREE.MathUtils.radToDeg(placement.rotation[axis])), isFolder));
      this.propInputs.scale.forEach((input, axis) => set(input, format(placement.scale[axis]), isFolder));
    } else {
      for (const group of Object.values(this.propInputs)) group.forEach((input) => set(input, ''));
    }

    const color = placement ? (placement.color || this.defaultColor(placement)) : '#b8c5ce';
    if (this.colorInput) {
      this.colorInput.disabled = disabled;
      if (document.activeElement !== this.colorInput) this.colorInput.value = color;
    }
    if (this.colorValue) this.colorValue.textContent = color;

    this.syncMaterialPicker(placement);
    this.syncTextureRows(placement);
    this.syncTriggerRows(placement);
    this.syncLightRows(placement);
    this.syncSoundRows(placement);
    this.syncAnimationRows(placement);
    this.syncCheckpointRows(placement);
    this.syncMonsterRows(placement);

    // Interactable is a per-object switch for the E prompt; helper objects and
    // containers are never interactive.
    if (this.interactableLine && this.interactableSelect) {
      const supportsInteract = Boolean(placement)
        && !placement.isTrigger
        && !placement.isLight
        && !placement.isEntryPoint
        && !placement.isSpawn
        && !placement.isCheckpoint
        && !placement.isSoundEmitter
        && !placement.isFolder;
      this.interactableLine.hidden = !supportsInteract;
      this.interactableSelect.disabled = disabled || count > 1;
      const interactable = Boolean(placement?.interactable) ? 'yes' : 'no';
      if (document.activeElement !== this.interactableSelect) this.interactableSelect.value = interactable;
    }

    const supportsCarry = Boolean(placement)
      && !placement.isTrigger
      && !placement.isLight
      && !placement.isEntryPoint
      && !placement.isSpawn
      && !placement.isCheckpoint
      && !placement.isSoundEmitter
      && !placement.isFolder;
    if (this.carryableLine && this.carryableSelect) {
      this.carryableLine.hidden = !supportsCarry;
      this.carryableSelect.disabled = disabled || count > 1;
      const carryable = Boolean(placement?.carryable) ? 'yes' : 'no';
      if (document.activeElement !== this.carryableSelect) this.carryableSelect.value = carryable;
    }
    if (this.carryTurnLine && this.carryTurnInput) {
      this.carryTurnLine.hidden = !supportsCarry || !placement?.carryable;
      this.carryTurnInput.disabled = disabled || count > 1;
      if (document.activeElement !== this.carryTurnInput) {
        this.carryTurnInput.value = String(normalizeCarryTurn(placement?.carryTurn));
      }
    }

    // Key pickups and doors are authored the same way: a key name on the object,
    // a door switch plus the side and direction it swings into.
    const supportsBehavior = Boolean(placement)
      && !placement.isTrigger
      && !placement.isLight
      && !placement.isEntryPoint
      && !placement.isSpawn
      && !placement.isCheckpoint
      && !placement.isSoundEmitter
      && !placement.isFolder;

    if (this.keyLine && this.keyInput) {
      this.keyLine.hidden = !supportsBehavior;
      this.keyInput.disabled = disabled || count > 1;
      if (document.activeElement !== this.keyInput) this.keyInput.value = placement?.keyId ?? '';
    }

    for (const line of this.doorLines) line.hidden = !supportsBehavior;
    if (this.doorSelect) {
      this.doorSelect.disabled = disabled || count > 1;
      if (document.activeElement !== this.doorSelect) this.doorSelect.value = placement?.door ? 'yes' : 'no';
    }
    const doorExtraDisabled = disabled || count > 1 || !placement?.door;
    if (this.doorKeyInput) {
      this.doorKeyInput.disabled = doorExtraDisabled;
      if (document.activeElement !== this.doorKeyInput) this.doorKeyInput.value = placement?.doorKey ?? '';
    }
    if (this.doorHingeSelect) {
      this.doorHingeSelect.disabled = doorExtraDisabled;
      if (document.activeElement !== this.doorHingeSelect) {
        this.doorHingeSelect.value = placement?.doorHinge === 'right' ? 'right' : 'left';
      }
    }
    if (this.doorSwingSelect) {
      this.doorSwingSelect.disabled = doorExtraDisabled;
      if (document.activeElement !== this.doorSwingSelect) {
        this.doorSwingSelect.value = placement?.doorSwing === 'toward' ? 'toward' : 'away';
      }
    }

    this.appearanceGroup && (this.appearanceGroup.hidden = Boolean(placement
      && (placement.isLight || placement.isTrigger || placement.isEntryPoint || placement.isSpawn
        || placement.isCheckpoint || placement.isSoundEmitter)));

    const transparency = placement ? Math.round((placement.transparency ?? 0) * 100) : 0;
    if (this.transparencyInput) {
      this.transparencyInput.disabled = disabled || isFolder;
      if (document.activeElement !== this.transparencyInput) this.transparencyInput.value = String(transparency);
    }
    if (this.transparencyValue) this.transparencyValue.textContent = `${transparency}%`;
  }

  defaultColor(placement) {
    if (placement.isSpawn) return '#2fd88a';
    if (placement.isEntryPoint) return '#ff4d57';
    if (placement.isTrigger) return '#57d6a8';
    if (placement.isLight) return '#ffd88a';
    if (placement.isFolder) return DEFAULT_FOLDER_COLOR;
    if (placement.isModel) return DEFAULT_COLORS.cube;
    return placement.primitiveType ? DEFAULT_COLORS[placement.primitiveType] : DEFAULT_COLORS.gltf;
  }

  /* ------------------------------------------------------------------ */
  /* Services                                                           */
  /* ------------------------------------------------------------------ */

  renderServiceProperties(service) {
    if (!this.serviceBody || this.renderedService === service) return;
    this.renderedService = service;
    this.serviceBody.replaceChildren();
    const hint = document.createElement('p');
    hint.className = 'service-hint';
    hint.textContent = service.hint;
    this.serviceBody.appendChild(hint);
    for (const prop of service.props) {
      this.serviceBody.appendChild(this.createServiceField(service, prop));
    }
    if (service.id === 'material') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'material-service-open';
      button.dataset.action = 'material-manager';
      button.textContent = 'OPEN MATERIAL MANAGER';
      this.serviceBody.appendChild(button);
      const note = document.createElement('p');
      note.className = 'service-hint';
      note.textContent = 'Custom variants (texture maps, BaseMaterial, StudsPerTile) are created in the Material Manager. Parts pick them from the Material property.';
      this.serviceBody.appendChild(note);
    }
  }

  createServiceField(service, prop) {
    const line = document.createElement('div');
    line.className = 'prop-line service-line';
    const key = document.createElement('span');
    key.className = 'prop-key';
    key.textContent = prop.label;
    const store = this.serviceSettings[service.id];

    if (prop.type === 'boolean') {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'service-check';
      input.checked = Boolean(store[prop.key]);
      input.addEventListener('change', () => {
        store[prop.key] = input.checked;
        this.applyServiceSettings(service.id);
        this.persistServices();
      });
      line.append(key, input);
      return line;
    }

    if (prop.type === 'select') {
      const select = document.createElement('select');
      select.className = 'prop-input service-select';
      for (const option of prop.options ?? []) {
        const entry = document.createElement('option');
        entry.value = option;
        entry.textContent = option;
        select.appendChild(entry);
      }
      select.value = store[prop.key] ?? prop.value;
      select.addEventListener('change', () => {
        store[prop.key] = select.value;
        this.applyServiceSettings(service.id);
        this.persistServices();
      });
      line.append(key, select);
      return line;
    }

    if (prop.type === 'color') {
      const row = document.createElement('div');
      row.className = 'color-row';
      const input = document.createElement('input');
      input.type = 'color';
      input.className = 'prop-color';
      input.value = store[prop.key] ?? prop.value;
      const label = document.createElement('span');
      label.className = 'prop-color-value';
      label.textContent = input.value;
      input.addEventListener('input', () => {
        store[prop.key] = input.value;
        label.textContent = input.value;
        this.applyServiceSettings(service.id);
        this.persistServices();
      });
      input.addEventListener('change', () => {
        this.persistServices();
        this.refreshExplorer();
      });
      row.append(input, label);
      line.appendChild(key);
      line.appendChild(row);
      return line;
    }

    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'prop-input service-number';
    input.min = String(prop.min ?? '');
    input.max = String(prop.max ?? '');
    input.step = String(prop.step ?? 1);
    input.value = String(store[prop.key] ?? prop.value);
    const read = () => {
      const raw = input.value.trim();
      if (raw === '' || raw === '-' || raw === '.') return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    };
    // Live preview (sun brightness, clock time, exposure...) while typing.
    const apply = () => {
      const value = read();
      if (value === null) return undefined;
      const min = prop.min ?? -Infinity;
      const max = prop.max ?? Infinity;
      store[prop.key] = THREE.MathUtils.clamp(value, min, max);
      this.applyServiceSettings(service.id);
      return store[prop.key];
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', () => {
      const next = apply();
      if (next !== undefined) input.value = String(next);
      this.persistServices();
    });
    line.append(key, input);
    return line;
  }

  applyServiceSettings(serviceId = null) {
    if (!serviceId || serviceId === 'workspace') this.applyWorkspaceSettings(this.serviceSettings.workspace);
    if (!serviceId || serviceId === 'lighting') this.applyLightingSettings(this.serviceSettings.lighting);
    if (!serviceId || serviceId === 'material') this.applyMaterialSettings(this.serviceSettings.material);
  }

  applyWorkspaceSettings(settings) {
    if (!settings) return;
    if (this.physics?.world) this.physics.world.gravity.y = -Math.max(0, Number(settings.gravity ?? 9.81));
    const fov = Number(settings.fieldOfView ?? this.camera.fov);
    if (Number.isFinite(fov)) {
      this.camera.fov = THREE.MathUtils.clamp(fov, 10, 140);
      this.camera.updateProjectionMatrix();
    }
  }

  applyLightingSettings(settings) {
    if (!settings) return;
    const hour = Number(settings.clockTime ?? 13.5);
    const latitude = THREE.MathUtils.degToRad(Number(settings.geographicLatitude ?? 20));
    const angle = ((hour - 6) / 12) * Math.PI;
    const daylight = Math.max(0, Math.sin(angle));
    const radius = 26;
    const diffuseScale = Number(settings.environmentDiffuseScale ?? 1);
    const specularScale = Number(settings.environmentSpecularScale ?? 1);
    const shadowTint = new THREE.Color(settings.shadowColor ?? '#2a3440');
    const bottomTint = new THREE.Color(settings.colorShiftBottom ?? '#ffffff');

    // Technology maps to the closest real-time shadow technique Three.js offers.
    const technology = settings.technology ?? 'Future';
    if (this.renderer) {
      const shadowType = technology === 'Voxel'
        ? THREE.BasicShadowMap
        : technology === 'ShadowMap'
          ? THREE.PCFShadowMap
          : THREE.PCFSoftShadowMap;
      if (this.renderer.shadowMap.type !== shadowType) {
        this.renderer.shadowMap.type = shadowType;
        this.renderer.shadowMap.needsUpdate = true;
        this.scene.traverse((object) => {
          if (!object.isMesh) return;
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) if (material) material.needsUpdate = true;
        });
      }
    }

    if (this.sun) {
      this.sun.position.set(
        Math.cos(angle) * radius,
        Math.max(0.4, Math.sin(angle) * radius * Math.cos(latitude)),
        Math.sin(angle) * radius * Math.sin(latitude) + 8,
      );
      this.sun.color.set(settings.sunColor ?? '#fff2d8');
      this.sun.intensity = Number(settings.brightness ?? 3.2)
        * Math.max(0.03, daylight)
        * (0.85 + 0.15 * specularScale);
      this.sun.castShadow = Boolean(settings.globalShadows);
      this.sun.shadow.radius = Number(settings.shadowSoftness ?? 2);
    }
    if (this.hemisphere) {
      // ShadowColor and ColorShift_Bottom tint the fill light, the closest
      // equivalent to Roblox's coloured shadows and horizon bounce.
      this.hemisphere.color.set(settings.ambient ?? '#d9edff').lerp(bottomTint, 0.22);
      this.hemisphere.groundColor.set(settings.outdoorAmbient ?? '#52604c').lerp(shadowTint, 0.35);
      this.hemisphere.intensity = (0.7 + 1.3 * daylight) * diffuseScale;
    }
    if (this.renderer) {
      this.renderer.toneMappingExposure = Number(settings.exposure ?? 1.15);
      const shadows = Boolean(settings.globalShadows);
      if (this.shadowsEnabled !== shadows) {
        this.shadowsEnabled = shadows;
        this.renderer.shadowMap.enabled = shadows;
        // Toggling shadow maps recompiles lit materials.
        this.scene.traverse((object) => {
          if (!object.isMesh) return;
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) if (material) material.needsUpdate = true;
        });
      }
    }
    if (this.scene.fog) {
      this.scene.fog.color.set(settings.fogColor ?? '#9bb9c8');
      this.scene.fog.near = Number(settings.fogStart ?? 24);
      this.scene.fog.far = Math.max(this.scene.fog.near + 1, Number(settings.fogEnd ?? 90));
    }
    this.scene.background = new THREE.Color(settings.skyColor ?? '#9bb9c8');
    // The scene's mood layer (horror caps in play mode) gets the last word.
    this.onLightingApplied?.(settings);
  }

  applyMaterialSettings(settings) {
    setMaterialServiceSettings(settings);
    for (const placement of this.placements) {
      if (placement.isModel || placement.isFolder) continue;
      applyAppearance(placement.root, placement);
    }
    this.updateHelpers();
  }

  persistServices() {
    try {
      localStorage.setItem(SERVICE_STORAGE_KEY, JSON.stringify(this.serviceSettings));
    } catch (error) {
      console.warn('[Editor] Could not save service settings.', error);
    }
  }

  /* ------------------------------------------------------------------ */
  /* History                                                            */
  /* ------------------------------------------------------------------ */

  captureSelection(list = this.selection) {
    return list.map((placement) => ({ placement, snapshot: this.snapshot(placement) }));
  }

  snapshot(placement) {
    return {
      name: placement.name ?? null,
      routeMonsterId: placement.isCheckpoint ? placement.routeMonsterId ?? null : null,
      isTrigger: Boolean(placement.isTrigger),
      trigger: placement.isTrigger ? normalizeTrigger(placement.trigger) : null,
      isEntryPoint: Boolean(placement.isEntryPoint),
      isSpawn: Boolean(placement.isSpawn),
      isSoundEmitter: Boolean(placement.isSoundEmitter),
      sound: placement.isSoundEmitter ? normalizeSoundEmitter(placement.sound) : null,
      isText: Boolean(placement.isText),
      text: placement.isText ? { ...normalizeTextConfig(placement.text) } : null,
      animation: placement.animation ? { ...placement.animation } : null,
      interactable: Boolean(placement.interactable),
      carryable: Boolean(placement.carryable),
      carryTurn: normalizeCarryTurn(placement.carryTurn),
      keyId: placement.keyId ?? null,
      door: Boolean(placement.door),
      doorKey: placement.doorKey ?? null,
      doorHinge: placement.doorHinge === 'right' ? 'right' : 'left',
      doorSwing: placement.doorSwing === 'toward' ? 'toward' : 'away',
      isCheckpoint: Boolean(placement.isCheckpoint),
      checkpointIndex: placement.isCheckpoint ? normalizeCheckpointIndex(placement.checkpointIndex, 1) : null,
      monster: placement.monster ? { ...normalizeMonster(placement.monster, this.animations?.clipsFor?.(placement) ?? []) } : null,
      isLight: Boolean(placement.isLight),
      lightType: placement.lightType ?? null,
      light: placement.isLight ? normalizeLight(placement.light, placement.lightType) : null,
      color: placement.color ?? null,
      material: placement.material ?? null,
      transparency: placement.transparency ?? 0,
      texture: placement.texture ? { ...placement.texture } : null,
      physics: placement.physics ?? null,
      position: [...placement.position],
      rotation: [...placement.rotation],
      scale: [...placement.scale],
    };
  }

  applySnapshot(placement, snap) {
    placement.name = snap.name;
    placement.isTrigger = Boolean(snap.isTrigger);
    placement.isSpawn = Boolean(snap.isSpawn);
    placement.trigger = snap.isTrigger ? normalizeTrigger(snap.trigger) : null;
    placement.isSoundEmitter = Boolean(snap.isSoundEmitter);
    placement.sound = snap.isSoundEmitter ? normalizeSoundEmitter(snap.sound) : null;
    placement.isText = Boolean(snap.isText);
    placement.text = snap.isText && snap.text ? { ...normalizeTextConfig(snap.text) } : null;
    if (snap.animation) placement.animation = { ...snap.animation };
    placement.interactable = Boolean(snap.interactable);
    placement.carryable = Boolean(snap.carryable);
    placement.carryTurn = normalizeCarryTurn(snap.carryTurn);
    placement.keyId = snap.keyId ?? null;
    placement.door = Boolean(snap.door);
    placement.doorKey = snap.doorKey ?? null;
    placement.doorHinge = snap.doorHinge === 'right' ? 'right' : 'left';
    placement.doorSwing = snap.doorSwing === 'toward' ? 'toward' : 'away';
    placement.isCheckpoint = Boolean(snap.isCheckpoint);
    placement.checkpointIndex = snap.isCheckpoint ? normalizeCheckpointIndex(snap.checkpointIndex, 1) : null;
    placement.routeMonsterId = snap.isCheckpoint ? snap.routeMonsterId ?? null : null;
    if (placement.isCheckpoint) setCheckpointNumber(placement.root, placement.checkpointIndex);
    const wasMonster = Boolean(placement.monster?.enabled);
    placement.monster = snap.monster
      ? normalizeMonster(snap.monster, this.animations?.clipsFor?.(placement) ?? [])
      : null;
    if (wasMonster !== Boolean(placement.monster?.enabled)) this.syncMonsterColliders(placement);
    placement.isLight = Boolean(snap.isLight);
    placement.lightType = snap.lightType ?? null;
    placement.light = snap.isLight ? normalizeLight(snap.light, snap.lightType) : null;
    if (placement.isLight) applyLightConfig(placement.root, placement.light, this.enabled);
    if (placement.isSoundEmitter) placement.root.visible = this.enabled;
    placement.color = snap.color;
    placement.material = snap.material ?? null;
    placement.transparency = snap.transparency;
    placement.texture = snap.texture ? { ...snap.texture } : null;
    placement.physics = snap.physics ?? null;
    placement.position = [...snap.position];
    placement.rotation = [...snap.rotation];
    placement.scale = [...snap.scale];
    placement.root.position.fromArray(placement.position);
    placement.root.rotation.fromArray(placement.rotation);
    placement.root.scale.fromArray(placement.scale);
    if (!placement.isFolder) applyAppearance(placement.root, placement);
    this.collisions?.markDirty(placement);
    if (this.animations && placement.animation) {
      const clips = this.animations.clipsFor(placement);
      if (clips.length) placement.animation = normalizeAnimationConfig(placement.animation, clips);
    }
  }

  commitStates(entries) {
    const items = entries
      .map((entry) => ({
        placement: entry.placement,
        before: entry.snapshot ?? entry.before,
        after: this.snapshot(entry.placement),
      }))
      .filter((entry) => entry.before && JSON.stringify(entry.before) !== JSON.stringify(entry.after));
    if (!items.length) return;
    this.pushHistory({ type: 'states', items });
    this.persist();
    this.syncProperties();
    this.refreshExplorer();
  }

  commitState(placement, before) {
    if (!placement || !before) return;
    this.commitStates([{ placement, before }]);
  }

  pushHistory(entry) {
    this.undoStack.push(entry);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
    this.refreshToolbar();
  }

  performUndo() {
    const entry = this.undoStack.pop();
    if (!entry) return;
    if (entry.type === 'states') {
      for (const item of entry.items) this.applySnapshot(item.placement, item.before);
      this.persist();
      this.updateHelpers();
      this.syncProperties();
      this.refreshExplorer();
    } else {
      entry.undo();
    }
    this.redoStack.push(entry);
    this.refreshToolbar();
  }

  performRedo() {
    const entry = this.redoStack.pop();
    if (!entry) return;
    if (entry.type === 'states') {
      for (const item of entry.items) this.applySnapshot(item.placement, item.after);
      this.persist();
      this.updateHelpers();
      this.syncProperties();
      this.refreshExplorer();
    } else {
      entry.redo();
    }
    this.undoStack.push(entry);
    this.refreshToolbar();
  }

  refreshToolbar() {
    if (this.undoButton) this.undoButton.disabled = this.undoStack.length === 0;
    if (this.redoButton) this.redoButton.disabled = this.redoStack.length === 0;
  }

  /* ------------------------------------------------------------------ */
  /* Modes                                                              */
  /* ------------------------------------------------------------------ */

  async loadMenuDestination(destination) {
    const menu = this.root.querySelector('.world-menu');
    const loading = this.root.querySelector('.world-loading');
    if (!menu || !loading) return;
    menu.classList.add('loading');
    const title = loading.querySelector('.loading-title');
    const detail = loading.querySelector('.loading-detail');
    const copy = {
      play: ['Loading world', 'Preparing the scene for play…'],
      edit: ['Opening studio', 'Preparing editor tools and material previews…'],
      'new-map': ['Creating new world', 'Setting up a fresh workspace…'],
    }[destination];
    title.textContent = copy[0];
    detail.textContent = copy[1];
    // Let the overlay paint before switching modes; keep the transition visible
    // even when the scene is already cached and ready. Timers (not rAF) so the
    // transition still completes in a backgrounded tab after a refresh.
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    await new Promise((resolve) => window.setTimeout(resolve, 520));
    menu.classList.remove('loading');
    if (destination === 'play') this.enterPlay();
    else if (destination === 'edit') this.enterEdit();
    else this.createNewMap();
  }

  showMenu() {
    this.enabled = false;
    this.playing = false;
    this.root.classList.remove('playing');
    this.closeContextMenu();
    this.setTriggersVisible(true);
    this.setCheckpointsVisible(true);
    this.setSpawnVisible(true);
    this.setLightHelpersVisible(true);
    this.root.classList.remove('editing');
    this.root.classList.add('menu-open');
    document.body.classList.remove('editing-world', 'playing');
    this.stopSoundPreview();
    this.animations?.reset();
    this.soundSystem?.reset();
    this.player.setEnabled(false);
    this.select(null);
    this.setHovered(null);
    this.updateHelpers();
  }

  enterPlay() {
    this.root.classList.remove('menu-open', 'editing');
    this.root.classList.add('playing');
    this.playing = true;
    document.body.classList.remove('editing-world');
    document.body.classList.add('playing');
    this.enabled = false;
    this.closeContextMenu();
    this.select(null);
    this.setHovered(null);
    this.updateHelpers();
    this.triggers?.reset();
    // Every edit made since the last play session is snapped into the physics
    // world before the player is allowed to move through it.
    this.collisions?.flush();
    this.collisions?.setPlaying(true);
    this.setTriggersVisible(false);
    this.setCheckpointsVisible(false);
    this.setSpawnVisible(false);
    this.setLightHelpersVisible(false);
    this.setSoundEmittersVisible(false);
    this.stopSoundPreview();
    this.animationPreviewing = null;
    // Play starts on the map's spawn marker (feet on the cube, not the cube's centre).
    const spawn = this.ensureSpawn();
    if (spawn?.root) {
      spawn.root.updateWorldMatrix(true, false);
      const point = spawn.root.getWorldPosition(new THREE.Vector3());
      this.player.teleportTo?.({ x: point.x, y: point.y + SPAWN_EYE_OFFSET, z: point.z });
    }
    this.setSpawnVisible(false);
    this.player.setEnabled(true);
    this.animations?.start();
    this.soundSystem?.start();
    const startMessage = document.querySelector('#start-message');
    if (startMessage) startMessage.classList.remove('hidden');
  }

  /** A monster caught the player: put them back on the spawn marker. */
  respawnPlayer() {
    if (!this.playing) return;
    const spawn = this.ensureSpawn();
    if (!spawn?.root) return;
    spawn.root.updateWorldMatrix(true, false);
    const point = spawn.root.getWorldPosition(new THREE.Vector3());
    this.player.teleportTo?.({ x: point.x, y: point.y + SPAWN_EYE_OFFSET, z: point.z });
    this.setSpawnVisible(false);
  }

  /** Leaves play for the editor; Escape and the play-mode button both use it. */
  exitToEditor() {
    if (!this.playing) return;
    this.playing = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.triggers?.reset();
    this.enterEdit();
    document.querySelector('#start-message')?.classList.add('hidden');
    document.body.classList.remove('playing');
  }

  enterEdit() {
    this.enabled = true;
    this.playing = false;
    this.root.classList.remove('menu-open', 'playing');
    this.root.classList.add('editing');
    document.body.classList.add('editing-world');
    document.body.classList.remove('playing');
    this.triggers?.reset();
    this.collisions?.setPlaying(false);
    this.setTriggersVisible(true);
    this.setCheckpointsVisible(true);
    this.setSpawnVisible(true);
    this.setLightHelpersVisible(true);
    this.setSoundEmittersVisible(true);
    this.animations?.reset();
    this.soundSystem?.reset();
    this.stopSoundPreview();
    this.animationPreviewing = null;
    this.player.setEnabled(false);
    this.select(null);
    this.updateHelpers();
    this.refreshExplorer();
  }

  createNewMap() {
    if (this.placements.length && !window.confirm('Clear the current map and start a new one?')) return;
    this.stopSoundPreview();
    this.animations?.reset();
    this.soundSystem?.reset();
    this.collisions?.clear();
    for (const placement of [...this.placements]) this.scene.remove(placement.root);
    this.placements.length = 0;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.clipboard = null;
    this.selection = [];
    this.selected = null;
    localStorage.removeItem(STORAGE_KEY);
    this.enterEdit();
    this.addPrimitive('cube', [0, 0.5, -4]);
    this.ensureSpawn();
    this.refreshExplorer();
  }

  /* ------------------------------------------------------------------ */
  /* Input                                                              */
  /* ------------------------------------------------------------------ */

  handleKeyDown(event) {
    if (!this.enabled || (event.target instanceof HTMLElement && (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)))) return;

    const modifier = event.ctrlKey || event.metaKey;
    if (modifier) {
      if (event.code === 'KeyZ' && !event.shiftKey) { event.preventDefault(); this.performUndo(); return; }
      if ((event.code === 'KeyY') || (event.code === 'KeyZ' && event.shiftKey)) { event.preventDefault(); this.performRedo(); return; }
      if (event.code === 'KeyC') { event.preventDefault(); this.copySelected(); return; }
      if (event.code === 'KeyV') { event.preventDefault(); this.pasteClipboard(); return; }
      if (event.code === 'KeyD') { event.preventDefault(); this.cloneSelected(); return; }
      if (event.code === 'KeyS') { event.preventDefault(); this.save(); return; }
      if (event.code === 'KeyA') { event.preventDefault(); this.selectAll(); return; }
      if (event.code === 'KeyG') { event.preventDefault(); this.groupSelection(); return; }
      if (event.code === 'KeyU') { event.preventDefault(); this.ungroupSelection(); return; }
      if (event.code === 'KeyF' && event.shiftKey) { event.preventDefault(); this.addContainer('folder'); return; }
    }

    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(event.code)) {
      this.cameraKeys.add(event.code); event.preventDefault(); return;
    }
    if (event.code === 'F2') { event.preventDefault(); this.renameSelected(); return; }
    if (event.code === 'Delete' || event.code === 'Backspace') { event.preventDefault(); this.deleteSelected(); return; }
    if (event.code === 'Escape') { this.closeContextMenu(); this.select(null); return; }
    if (event.code === 'KeyF') { this.focusSelected(); return; }
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.code === 'Digit1') this.setMode('select');
      if (event.code === 'Digit2') this.setMode('translate');
      if (event.code === 'Digit3') this.setMode('scale');
      if (event.code === 'Digit4') this.setMode('rotate');
      if (event.code === 'Comma') this.orbitCamera(-0.12, 0);
      if (event.code === 'Period') this.orbitCamera(0.12, 0);
      if (event.code === 'PageUp') this.orbitCamera(0, -0.08);
      if (event.code === 'PageDown') this.orbitCamera(0, 0.08);
    }
  }

  handleMouseDown(event) {
    if (!this.enabled) return;
    if (event.button === 2 || event.button === 1) {
      this.cameraPointerMode = event.button === 2 ? 'look' : 'pan';
      this.lastPointer.set(event.clientX, event.clientY);
      event.preventDefault();
    }
  }

  handleMouseMove(event) {
    if (!this.enabled) return;
    this.pointerClient = { x: event.clientX, y: event.clientY };

    if (this.pointerDown) this.handlePointerMove(event);

    if (this.cameraPointerMode) {
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      this.lastPointer.set(event.clientX, event.clientY);
      if (this.cameraPointerMode === 'look') this.orbitCamera(dx * 0.004, -dy * 0.004);
      else {
        const amount = this.camera.position.distanceTo(this.cameraTarget) * 0.0015;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
        const offset = right.multiplyScalar(-dx * amount).add(up.multiplyScalar(dy * amount));
        this.camera.position.add(offset);
        this.cameraTarget.add(offset);
        this.updateCameraOrbitFromPosition();
      }
      this.setHovered(null);
      return;
    }

    if (event.target === this.canvas) {
      const placement = this.pickPlacement(event);
      this.setHovered(placement);
    }
  }

  handleMouseUp(event) {
    this.cameraPointerMode = null;
    if (event.button !== 0) return;
    this.finishPointerInteraction(event);
  }

  orbitCamera(theta, phi) {
    this.cameraSpherical.theta -= theta;
    this.cameraSpherical.phi = THREE.MathUtils.clamp(this.cameraSpherical.phi + phi, 0.08, Math.PI - 0.08);
    this.updateCameraFromOrbit();
  }

  updateCameraOrbitFromPosition() {
    this.cameraSpherical.setFromVector3(this.camera.position.clone().sub(this.cameraTarget));
    this.camera.lookAt(this.cameraTarget);
    this.camera.updateMatrixWorld();
  }

  updateCameraFromOrbit() {
    this.camera.position.copy(this.cameraTarget).add(new THREE.Vector3().setFromSpherical(this.cameraSpherical));
    this.camera.lookAt(this.cameraTarget);
    this.camera.updateMatrixWorld();
  }

  focusSelected() {
    if (!this.selection.length) return;
    const bounds = new THREE.Box3();
    for (const placement of this.selection) bounds.expandByObject(placement.root);
    if (bounds.isEmpty()) return;
    this.cameraTarget.copy(bounds.getCenter(new THREE.Vector3()));
    this.cameraSpherical.radius = Math.max(bounds.getSize(new THREE.Vector3()).length() * 2.2, 3);
    this.updateCameraFromOrbit();
  }

  updateCameraMovement(delta) {
    // Keep keyboard flight available while right-dragging to look around; middle-drag stays pan-only.
    if (!this.enabled || this.cameraPointerMode === 'pan' || !this.cameraKeys.size) return;
    // W/S fly along the real view direction (pitch included), so looking up and holding W
    // climbs the same way the Studio camera does. A/D strafe on the horizontal plane and
    // Q/E stay dedicated straight down/up controls.
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    const horizontal = new THREE.Vector3(forward.x, 0, forward.z);
    if (horizontal.lengthSq() > 0) horizontal.normalize();
    const right = new THREE.Vector3().crossVectors(horizontal, new THREE.Vector3(0, 1, 0));
    const move = new THREE.Vector3();
    if (this.cameraKeys.has('KeyW')) move.add(forward);
    if (this.cameraKeys.has('KeyS')) move.sub(forward);
    if (this.cameraKeys.has('KeyD')) move.add(right);
    if (this.cameraKeys.has('KeyA')) move.sub(right);
    if (this.cameraKeys.has('KeyE')) move.y++;
    if (this.cameraKeys.has('KeyQ')) move.y--;
    if (!move.lengthSq()) return;
    // Shift is a precision/slower movement modifier, not a speed boost.
    move.normalize().multiplyScalar(delta * this.cameraMoveSpeed * (this.shiftDown ? 0.35 : 1));
    this.camera.position.add(move);
    this.cameraTarget.add(move);
    this.updateCameraOrbitFromPosition();
  }

  setMode(mode) {
    this.selectToolMode = mode === 'select';
    if (this.selectToolMode) {
      this.transformControls.detach();
    } else {
      this.transformControls.setMode(mode);
      this.transformControls.setSpace(mode === 'translate' ? 'world' : 'local');
      this.attachGizmo();
    }
    this.root.querySelectorAll('[data-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === mode);
    });
  }

  setStep(step, { custom = false } = {}) {
    const value = Number(step);
    if (!Number.isFinite(value) || value <= 0) return;
    this.step = value;
    this.transformControls.setTranslationSnap(value);
    this.root.querySelectorAll('[data-step]').forEach((button) => {
      button.classList.toggle('active', !custom && Number(button.dataset.step) === value);
    });
    this.customStepInput?.classList.toggle('active', custom);
  }

  initCustomStep() {
    this.customStepInput = this.root.querySelector('.snap-custom');
    if (!this.customStepInput) return;
    this.customStepInput.addEventListener('change', () => this.applyCustomStep());
    this.customStepInput.addEventListener('keydown', (event) => {
      // The editor's shortcut handler must not read numbers as tool switches.
      event.stopPropagation();
      if (event.key !== 'Enter') return;
      event.preventDefault();
      this.applyCustomStep();
      this.customStepInput.blur();
    });
  }

  /** Typed move increment, clamped to the 0.01–1 range the panel promises. */
  applyCustomStep() {
    const input = this.customStepInput;
    if (!input) return;
    const raw = Number(input.value);
    if (!Number.isFinite(raw) || raw <= 0) {
      // Keep the step that is still in force instead of leaving the panel
      // showing no active increment at all.
      input.value = this.customStepValue != null ? String(this.customStepValue) : '';
      return;
    }
    const step = Math.round(THREE.MathUtils.clamp(raw, 0.01, 1) * 1000) / 1000;
    this.customStepValue = step;
    input.value = String(step);
    this.setStep(step, { custom: true });
  }

  /* ------------------------------------------------------------------ */
  /* 3D text                                                            */
  /* ------------------------------------------------------------------ */

  initTextUi() {
    this.textDialog = this.root.querySelector('.text-insert-dialog');
    this.textDialogInput = this.root.querySelector('.text-insert-input');
    this.textDialogSize = this.root.querySelector('.text-insert-size');
    this.root.querySelector('.text-insert-close')?.addEventListener('click', () => this.closeTextDialog());
    this.root.querySelector('.text-insert-cancel')?.addEventListener('click', () => this.closeTextDialog());
    this.root.querySelector('.text-insert-confirm')?.addEventListener('click', () => this.confirmTextInsert());
    this.textDialogInput?.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); this.closeTextDialog(); }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        this.confirmTextInsert();
      }
    });
    this.textDialogSize?.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') this.closeTextDialog();
      if (event.key === 'Enter') { event.preventDefault(); this.confirmTextInsert(); }
    });
  }

  openTextDialog() {
    if (!this.textDialog || this.playing) return;
    this.closeContextMenu();
    this.textDialog.hidden = false;
    if (this.textDialogInput) {
      this.textDialogInput.value = '';
      this.textDialogInput.focus();
    }
  }

  closeTextDialog() {
    if (this.textDialog) this.textDialog.hidden = true;
  }

  confirmTextInsert() {
    const text = this.textDialogInput?.value ?? '';
    if (!text.trim()) {
      this.textDialogInput?.focus();
      return;
    }
    const size = THREE.MathUtils.clamp(Number(this.textDialogSize?.value) || 1, 0.2, 20);
    this.closeTextDialog();
    this.addText({ text, size });
  }

  setRotateStep(degrees) {
    this.rotateStep = degrees;
    this.transformControls.setRotationSnap(degrees ? THREE.MathUtils.degToRad(degrees) : null);
    this.root.querySelectorAll('[data-rotstep]').forEach((button) => {
      button.classList.toggle('active', Number(button.dataset.rotstep) === degrees);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Transforms                                                         */
  /* ------------------------------------------------------------------ */

  beginDrag() {
    if (!this.selection.length) return;
    this.dragBefore = this.captureSelection();
    // Single parts scale from the face opposite the handle you pull. Models scale
    // uniformly from their pivot; multi-selections and the centre handle keep the
    // default around-the-pivot behaviour.
    this.modelScaleDrag = null;
    if (this.transformControls.mode === 'scale' && this.selection.length === 1 && this.selected?.isModel) {
      this.modelScaleDrag = {
        axis: this.transformControls.axis || '',
        scale: this.selected.root.scale.clone(),
      };
    }
    this.scaleDrag = null;
    const scaleAxis = this.transformControls.axis || '';
    if (this.transformControls.mode === 'scale' && this.selection.length === 1 && !this.selected?.isModel && scaleAxis && scaleAxis !== 'XYZ') {
      const root = this.selected.root;
      root.updateMatrixWorld(true);
      this.scaleDrag = {
        axis: scaleAxis,
        scale: root.scale.clone(),
        position: root.position.clone(),
        quaternion: root.quaternion.clone(),
        box: this.localBounds(root),
        // The handle side is fixed where the drag starts, so pulling inward
        // shrinks toward the handle you grabbed instead of flipping the anchor.
        signs: this.scaleHandleSigns(root, scaleAxis),
      };
    }
    if (this.selection.length > 1) {
      this.proxy.updateMatrixWorld(true);
      this.dragProxyStart = new THREE.Matrix4().copy(this.proxy.matrixWorld).invert();
      this.selection.forEach((placement) => placement.root.updateMatrixWorld(true));
      this.dragItems = this.selection.map((placement) => ({
        placement,
        world: placement.root.matrixWorld.clone(),
      }));
    } else {
      this.dragProxyStart = null;
      this.dragItems = null;
    }
    this.player.setEnabled(false);
    // Colliders catch up once the drag ends, not on every gizmo tick.
    this.collisions?.setDeferred(true);
  }

  handleTransformChange() {
    if (!this.selection.length) return;
    if (this.selection.length > 1 && this.dragProxyStart && this.dragItems) {
      this.proxy.updateMatrixWorld(true);
      const delta = new THREE.Matrix4().multiplyMatrices(this.proxy.matrixWorld, this.dragProxyStart);
      const world = new THREE.Matrix4();
      const local = new THREE.Matrix4();
      const euler = new THREE.Euler();
      for (const item of this.dragItems) {
        world.multiplyMatrices(delta, item.world);
        const parent = item.placement.root.parent;
        if (parent) {
          parent.updateMatrixWorld(true);
          local.copy(parent.matrixWorld).invert().multiply(world);
        } else {
          local.copy(world);
        }
        local.decompose(item.placement.root.position, item.placement.root.quaternion, item.placement.root.scale);
        euler.setFromQuaternion(item.placement.root.quaternion);
        item.placement.position = item.placement.root.position.toArray();
        item.placement.rotation = [euler.x, euler.y, euler.z];
        item.placement.scale = item.placement.root.scale.toArray();
      }
    } else if (this.selected) {
      if (this.scaleDrag) this.applyAnchoredScale();
      else if (this.modelScaleDrag) this.applyUniformModelScale();
      this.writePlacementTransform(this.selected);
    }
    for (const placement of this.selection) {
      if (!placement.primitiveType) continue;
      applyTextureWrap(placement.root, placement, this.materialRegistry?.renderFor(placement.material ?? 'Plastic') ?? null);
    }
    // Nested spot lights follow their host's new size, staying on the same face.
    if (this.selected && !this.selected.isLight) this.refreshNestedLights(this.selected);
    this.updateHelpers();
    this.syncProperties();
  }

  /** Re-attaches spot lights hosted by a part/model after it moved or scaled. */
  refreshNestedLights(host) {
    for (const child of this.descendants(host)) {
      if (!child.isLight || !child.root) continue;
      const config = normalizeLight(child.light, child.lightType);
      if (config.type !== 'spot') continue;
      applyLightConfig(child.root, child.light, this.enabled);
      this.writePlacementTransform(child);
    }
  }

  /** Bounds of a part in unscaled local space, so scaling can anchor real geometry. */
  localBounds(root) {
    root.updateMatrixWorld(true);
    const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const matrix = new THREE.Matrix4();
    const local = new THREE.Box3();
    const box = new THREE.Box3();
    root.traverse((child) => {
      if (!child.isMesh || !child.geometry) return;
      if (isEditorHelper(child)) return;
      if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
      local.copy(child.geometry.boundingBox);
      matrix.multiplyMatrices(inverse, child.matrixWorld);
      local.applyMatrix4(matrix);
      box.union(local);
    });
    return box;
  }

  /**
   * Keeps the face opposite the pulled handle in place: the part grows on the
   * side you drag instead of expanding evenly around its centre.
   */
  applyAnchoredScale() {
    const drag = this.scaleDrag;
    const placement = this.selected;
    if (!drag || !placement || !drag.axis) return;
    const box = drag.box;
    if (!box || box.isEmpty()) return;

    const root = placement.root;
    const offset = new THREE.Vector3();
    for (const letter of ['x', 'y', 'z']) {
      if (!drag.axis.includes(letter.toUpperCase())) continue;
      const sign = drag.signs[letter] ?? 1;
      const anchor = sign > 0 ? box.min[letter] : box.max[letter];
      offset[letter] = (drag.scale[letter] - root.scale[letter]) * anchor;
    }

    offset.applyQuaternion(drag.quaternion);
    root.position.copy(drag.position).add(offset);
  }

  /** Any scale handle on a Model multiplies all three axes by the same factor. */
  applyUniformModelScale() {
    const drag = this.modelScaleDrag;
    const placement = this.selected;
    if (!drag || !placement) return;
    const root = placement.root;
    const axis = drag.axis || '';
    if (!axis || axis === 'XYZ') return;
    let ratio = 1;
    let strongest = 0;
    for (const letter of ['x', 'y', 'z']) {
      if (!axis.includes(letter.toUpperCase())) continue;
      const start = drag.scale[letter];
      if (Math.abs(start) < 1e-6) continue;
      const factor = root.scale[letter] / start;
      if (Math.abs(factor - 1) > strongest) {
        strongest = Math.abs(factor - 1);
        ratio = factor;
      }
    }
    if (strongest < 1e-4) return;
    root.scale.set(drag.scale.x * ratio, drag.scale.y * ratio, drag.scale.z * ratio);
  }

  /**
   * Which side of the part each grabbed handle sits on (+1 = positive axis).
   * Sampled from the pointer where the drag starts, once per drag.
   */
  scaleHandleSigns(root, axis) {
    const signs = {};
    if (!axis || !this.pointerClient) return signs;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return signs;

    root.updateMatrixWorld(true);
    const worldOrigin = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
    const start = worldOrigin.clone().project(this.camera);
    const pointer = new THREE.Vector2(
      ((this.pointerClient.x - rect.left) / rect.width) * 2 - 1,
      -((this.pointerClient.y - rect.top) / rect.height) * 2 + 1,
    );
    const toPointer = new THREE.Vector2(pointer.x - start.x, pointer.y - start.y);

    for (const [index, letter] of ['x', 'y', 'z'].entries()) {
      if (!axis.includes(letter.toUpperCase())) continue;
      // TransformControls is explicitly in WORLD space. Do not infer the
      // handle direction from the object's matrix columns: that makes the
      // negative handle get classified incorrectly as soon as the part has
      // a rotation or a transformed parent.
      const direction = new THREE.Vector3(
        letter === 'x' ? 1 : 0,
        letter === 'y' ? 1 : 0,
        letter === 'z' ? 1 : 0,
      );
      const end = worldOrigin.clone().add(direction).project(this.camera);
      const screen = new THREE.Vector2(end.x - start.x, end.y - start.y);
      if (screen.lengthSq() < 1e-9) continue;
      const side = toPointer.dot(screen);
      if (Math.abs(side) < 1e-9) continue;
      signs[letter] = side > 0 ? 1 : -1;
    }
    return signs;
  }

  writePlacementTransform(placement) {
    placement.position = placement.root.position.toArray();
    placement.rotation = placement.root.rotation.toArray().slice(0, 3);
    placement.scale = placement.root.scale.toArray();
    // Colliders follow the part: cheap body move for translate/rotate, full
    // shape rebuild when the scale changes (handled by the collision system).
    this.collisions?.markDirty(placement);
  }

  endDrag() {
    if (!this.dragBefore) return;
    const before = this.dragBefore;
    this.dragBefore = null;
    this.dragItems = null;
    this.dragProxyStart = null;
    this.scaleDrag = null;
    this.modelScaleDrag = null;
    this.collisions?.setDeferred(false);
    this.collisions?.flush();
    this.commitStates(before);
  }

  /* ------------------------------------------------------------------ */
  /* Structure                                                          */
  /* ------------------------------------------------------------------ */

  insertPlacement(placement) {
    placement.root.userData.editorPlacement = placement;
    if (placement.parent) {
      placement.parent.children.push(placement);
      placement.parent.root.add(placement.root);
    } else {
      this.scene.add(placement.root);
    }
    if (!this.placements.includes(placement)) this.placements.push(placement);
    this.collisions?.register(placement);
  }

  removePlacement(placement) {
    if (!placement) return;
    this.collisions?.unregister(placement);
    if (placement.parent) {
      const siblings = placement.parent.children;
      const index = siblings.indexOf(placement);
      if (index >= 0) siblings.splice(index, 1);
    }
    placement.root.removeFromParent();
    const index = this.placements.indexOf(placement);
    if (index >= 0) this.placements.splice(index, 1);
    this.selection = this.selection.filter((item) => item !== placement);
    if (this.selected === placement) this.selected = this.selection[this.selection.length - 1] ?? null;
    if (this.hovered === placement) this.setHovered(null);
  }

  reparent(placement, parent) {
    const target = parent ? parent.root : this.scene;
    target.updateMatrixWorld(true);
    // Object3D.attach keeps the world transform while moving the root.
    target.attach(placement.root);

    if (placement.parent) {
      const siblings = placement.parent.children;
      const index = siblings.indexOf(placement);
      if (index >= 0) siblings.splice(index, 1);
    }
    placement.parent = parent ?? null;
    placement.parentId = parent ? parent.id : null;
    if (parent && !parent.children.includes(placement)) parent.children.push(placement);
    this.collisions?.markDirty(placement);

    // A light dropped into a part or model moves inside it: points to the host
    // centre, spots onto the selected face.
    if (placement.isLight && placement.root && parent && !parent.isLight && !parent.isTrigger) {
      const bounds = parentLocalBounds(placement.root);
      if (bounds) {
        const config = normalizeLight(placement.light, placement.lightType);
        placement.root.position.copy(config.type === 'spot'
          ? faceAnchor(bounds, config.face)
          : bounds.getCenter(new THREE.Vector3()));
        applyLightConfig(placement.root, placement.light, this.enabled);
        this.writePlacementTransform(placement);
      }
    }
  }

  makeContainer(kind, position, name) {
    const root = new THREE.Group();
    const isFolder = kind === 'folder';
    const placement = {
      id: this.uniqueId(`${kind}-${++this.primitiveSerial}`),
      name: this.uniqueName(name ?? (isFolder ? 'Folder' : 'Model')),
      assetId: null,
      primitiveType: null,
      isModel: !isFolder,
      isFolder,
      position: [...position],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: null,
      parentId: null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    this.insertPlacement(placement);
    return placement;
  }

  makeModel(position, name = 'Model') {
    return this.makeContainer('model', position, name);
  }

  /** Insert → Folder / Model. Containers hold children in the Explorer and have no geometry. */
  addContainer(kind) {
    const parent = this.insertionParent();
    const isFolder = kind === 'folder';
    const placement = this.makeContainer(kind, isFolder ? [0, 0, 0] : this.defaultAssetSpawn());
    if (parent) {
      this.reparent(placement, parent);
      this.collapsed.delete(parent.id);
    }
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
    return placement;
  }

  captureHierarchy(list) {
    return list.map((placement) => ({
      placement,
      parent: placement.parent,
      position: [...placement.position],
      rotation: [...placement.rotation],
      scale: [...placement.scale],
    }));
  }

  restoreHierarchy(list) {
    for (const entry of list) {
      this.reparent(entry.placement, entry.parent);
      entry.placement.root.position.fromArray(entry.position);
      entry.placement.root.rotation.fromArray(entry.rotation);
      entry.placement.root.scale.fromArray(entry.scale);
      this.writePlacementTransform(entry.placement);
    }
  }

  groupSelection() {
    const items = this.selection.filter((item) => item);
    if (!items.length) return;
    const parent = items.every((item) => item.parent === items[0].parent) ? items[0].parent : null;

    const bounds = new THREE.Box3();
    for (const item of items) bounds.expandByObject(item.root);
    const center = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());

    const before = this.captureHierarchy(items);
    const model = this.makeModel(center.toArray());
    if (parent) this.reparent(model, parent);
    for (const item of items) this.reparent(item, model);
    for (const item of items) this.writePlacementTransform(item);

    this.setSelection([model]);
    this.persist();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.restoreHierarchy(before);
        this.removePlacement(model);
        this.persist();
        this.attachGizmo();
        this.updateHelpers();
        this.syncProperties();
        this.refreshExplorer();
      },
      redo: () => {
        this.insertPlacement(model);
        if (parent) this.reparent(model, parent);
        for (const item of items) this.reparent(item, model);
        this.setSelection([model]);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  ungroupSelection() {
    const models = this.selection.filter((item) => item.isModel);
    if (!models.length) return;

    const affected = models.flatMap((model) => [model, ...this.descendants(model)]);
    const before = this.captureHierarchy(affected);
    const parentOf = new Map(models.map((model) => [model, model.parent]));

    const dissolve = () => {
      for (const model of models) {
        const parent = parentOf.get(model);
        for (const child of [...model.children]) this.reparent(child, parent);
        this.removePlacement(model);
      }
      this.setSelection(affected.filter((item) => !models.includes(item)));
      this.persist();
      this.refreshExplorer();
    };

    dissolve();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        for (const model of models) this.insertPlacement(model);
        // restoreHierarchy reparents each entry (parents were captured before their children)
        // and puts the original local transforms back.
        this.restoreHierarchy(before);
        this.setSelection(models);
        this.persist();
        this.refreshExplorer();
      },
      redo: dissolve,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Objects                                                            */
  /* ------------------------------------------------------------------ */

  addPrimitive(type, position = null) {
    const root = createPrimitiveObject(type);
    const reference = this.selected;
    const spawnPosition = position ?? (reference
      ? [reference.position[0] + 1.5, reference.position[1], reference.position[2]]
      : [this.camera.position.x, type === 'plane' ? 0.04 : 0.5, this.camera.position.z - 4]);

    root.position.set(...spawnPosition);
    const parent = this.insertionParent();
    const placement = {
      id: this.uniqueId(`${type}-${++this.primitiveSerial}`),
      name: this.uniqueName(PRIMITIVE_LABELS[type] ?? type),
      assetId: null,
      primitiveType: type,
      isModel: false,
      position: [...spawnPosition],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: null,
      parentId: null,
      children: [],
      root,
    };
    applyAppearance(root, placement);
    this.insertPlacement(placement);
    if (parent) {
      this.reparent(placement, parent);
      this.collapsed.delete(parent.id);
    }
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  /**
   * Insert → 3D Text. The letters are extruded geometry in a Group, so the same
   * gizmo, snapping, materials, colours and persistence as a part apply.
   */
  addText(rawConfig) {
    const config = normalizeTextConfig(rawConfig);
    const root = createTextObject(config);
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const restHeight = Number.isFinite(bounds.min.y) ? -bounds.min.y + 0.02 : 0;
    const parent = this.insertionParent();
    const reference = this.selected;
    const spawn = parent
      ? [0, 0, 0]
      : reference
        ? [reference.position[0] + 1.5, reference.position[1], reference.position[2]]
        : [this.camera.position.x, restHeight, this.camera.position.z - 5];

    const placement = {
      id: this.uniqueId(`text-${++this.primitiveSerial}`),
      name: this.uniqueName(describeText(config)),
      assetId: null,
      primitiveType: null,
      isModel: false,
      isFolder: false,
      isText: true,
      text: config,
      position: [...spawn],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      parent: parent ?? null,
      parentId: parent ? parent.id : null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    applyAppearance(root, placement);
    this.insertPlacement(placement);
    if (parent) {
      this.reparent(placement, parent);
      this.collapsed.delete(parent.id);
    }
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
    return placement;
  }

  /** Deep clone that tolerates the circular editor reference and other instance materials. */
  cloneRootObject(root) {
    const savedMaterials = [];
    root.traverse((object) => {
      if (object.userData.editorPlacement) savedMaterials.push([object, 'placement', object.userData.editorPlacement]);
      if (object.isMesh && object.userData.editorMaterial) savedMaterials.push([object, 'material', object.userData.editorMaterial]);
    });
    for (const [object, key] of savedMaterials) delete object.userData[key === 'material' ? 'editorMaterial' : 'editorPlacement'];

    const clone = cloneModelRoot(root);

    for (const [object, key, value] of savedMaterials) object.userData[key === 'material' ? 'editorMaterial' : 'editorPlacement'] = value;
    return clone;
  }

  /** Serialises a placement (and its children) into a clipboard-friendly tree. */
  captureTree(placement) {
    const data = {
      name: this.displayName(placement),
      assetId: placement.assetId,
      assetKind: placement.assetKind ?? null,
      primitiveType: placement.primitiveType,
      isModel: Boolean(placement.isModel),
      isFolder: Boolean(placement.isFolder),
      ...this.snapshot(placement),
    };
    if (placement.isModel || placement.isFolder) {
      return { data, root: new THREE.Group(), children: placement.children.map((child) => this.captureTree(child)) };
    }
    if (placement.isLight || placement.isEntryPoint || placement.isSpawn || placement.isCheckpoint) {
      return { data, root: new THREE.Group(), children: [] };
    }
    return { data, root: this.cloneRootObject(placement.root), children: [] };
  }

  instantiateTree(tree, parent, offsetX) {
    const data = tree.data;
    const position = [...data.position];
    position[0] += offsetX;
    const root = data.isLight
      ? createLightObject(data.light, { editing: true })
      : data.isSpawn
        ? createSpawnObject()
        : data.isEntryPoint
        ? createEntryPointObject()
        : data.isCheckpoint
          ? createCheckpointObject(data.checkpointIndex)
          : data.isTrigger
          ? createTriggerObject(data.trigger?.mode)
          : data.isSoundEmitter
            ? createSoundEmitterObject()
            : data.isText
              ? createTextObject(data.text)
              : this.cloneRootObject(tree.root);
    if (!data.isEntryPoint && !data.isSpawn && !data.isTrigger && !data.isCheckpoint && !data.isSoundEmitter && !data.isLight) {
      root.animations = tree.root?.animations ?? null;
    }
    const placement = {
      id: this.uniqueId(`${data.primitiveType ?? (data.isModel ? 'model' : data.isFolder ? 'folder' : data.assetId) ?? 'part'}-${++this.primitiveSerial}`),
      name: this.uniqueName(data.name),
      assetId: data.assetId ?? null,
      assetKind: data.assetKind ?? null,
      primitiveType: data.primitiveType ?? null,
      isModel: Boolean(data.isModel),
      isFolder: Boolean(data.isFolder),
      isTrigger: Boolean(data.isTrigger),
      trigger: data.isTrigger ? normalizeTrigger(data.trigger) : null,
      isEntryPoint: Boolean(data.isEntryPoint),
      isSpawn: Boolean(data.isSpawn),
      isSoundEmitter: Boolean(data.isSoundEmitter),
      sound: data.isSoundEmitter ? normalizeSoundEmitter(data.sound) : null,
      isText: Boolean(data.isText),
      text: data.isText && data.text ? { ...normalizeTextConfig(data.text) } : null,
      animation: data.animation ? { ...data.animation } : null,
      interactable: Boolean(data.interactable),
      carryable: Boolean(data.carryable),
      carryTurn: normalizeCarryTurn(data.carryTurn),
      keyId: data.keyId ?? null,
      door: Boolean(data.door),
      doorKey: data.doorKey ?? null,
      doorHinge: data.doorHinge === 'right' ? 'right' : 'left',
      doorSwing: data.doorSwing === 'toward' ? 'toward' : 'away',
      isCheckpoint: Boolean(data.isCheckpoint),
      checkpointIndex: data.isCheckpoint ? normalizeCheckpointIndex(data.checkpointIndex, 1) : null,
      routeMonsterId: data.isCheckpoint && data.routeMonsterId ? String(data.routeMonsterId) : null,
      monster: data.monster ? { ...data.monster } : null,
      isLight: Boolean(data.isLight),
      lightType: data.lightType ?? null,
      light: data.isLight ? normalizeLight(data.light, data.lightType) : null,
      position,
      rotation: [...data.rotation],
      scale: [...data.scale],
      color: data.color,
      material: data.material ?? null,
      transparency: data.transparency ?? 0,
      texture: data.texture ? { ...data.texture } : null,
      physics: data.physics ?? null,
      parent: parent ?? null,
      parentId: parent ? parent.id : null,
      children: [],
      root,
    };
    root.position.fromArray(placement.position);
    root.rotation.fromArray(placement.rotation);
    root.scale.fromArray(placement.scale);
    if (placement.isModel || placement.isFolder) root.name = placement.name;
    else if (!placement.isEntryPoint && !placement.isSpawn && !placement.isCheckpoint) applyAppearance(root, placement);
    this.insertPlacement(placement);
    // The clones exist now, so clip names can be validated against their model.
    if (placement.monster) {
      placement.monster = normalizeMonster(placement.monster, this.animations?.clipsFor?.(placement) ?? []);
    }
    for (const childTree of tree.children) this.instantiateTree(childTree, placement, 0);
    return placement;
  }

  cloneSelected() {
    if (!this.selection.length) return;
    const trees = this.selection.map((placement) => this.captureTree(placement));
    // Duplicates stay in the same parent, so a light copied inside a part stays there.
    const created = trees.map((tree, index) => this.instantiateTree(tree, this.selection[index]?.parent ?? null, 0));
    this.setSelection(created);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        for (const placement of created) this.removePlacement(placement);
        this.persist();
        this.attachGizmo();
        this.updateHelpers();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        for (const placement of created) this.insertPlacement(placement);
        this.setSelection(created);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  copySelected() {
    if (!this.selection.length) return;
    this.clipboard = this.selection.map((placement) => this.captureTree(placement));
  }

  pasteClipboard() {
    if (!this.clipboard?.length) return;
    const created = this.clipboard.map((tree) => this.instantiateTree(tree, null, this.step));
    this.setSelection(created);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        for (const placement of created) this.removePlacement(placement);
        this.persist();
        this.attachGizmo();
        this.updateHelpers();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        for (const placement of created) this.insertPlacement(placement);
        this.setSelection(created);
        this.persist();
        this.refreshExplorer();
      },
    });
  }

  deleteSelected() {
    if (!this.selection.length) return;
    const removed = this.selection.flatMap((placement) => [placement, ...this.descendants(placement)]);
    const before = this.captureHierarchy(removed);
    const selectionBefore = [...this.selection];

    const erase = () => {
      for (const placement of [...removed].reverse()) this.removePlacement(placement);
      this.select(null);
      this.persist();
      this.refreshExplorer();
    };

    erase();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        // Parents were captured before their children, so re-inserting in order rebuilds the tree.
        for (const entry of before) this.insertPlacement(entry.placement);
        for (const entry of before) {
          entry.placement.root.position.fromArray(entry.position);
          entry.placement.root.rotation.fromArray(entry.rotation);
          entry.placement.root.scale.fromArray(entry.scale);
          this.writePlacementTransform(entry.placement);
        }
        this.setSelection(selectionBefore.filter((item) => this.placements.includes(item)));
        this.persist();
        this.refreshExplorer();
      },
      redo: erase,
    });
  }

  syncSelectedTransform() {
    if (this.selected) this.writePlacementTransform(this.selected);
    this.updateHelpers();
    this.syncProperties();
  }

  /* ------------------------------------------------------------------ */
  /* Assets                                                             */
  /* ------------------------------------------------------------------ */

  assetRecord(id) {
    return this.assetLibrary ? this.assetLibrary.get(id) : null;
  }

  defaultAssetSpawn() {
    const direction = this.camera.getWorldDirection(new THREE.Vector3());
    const point = this.camera.position.clone().add(direction.multiplyScalar(7));
    const snap = (value) => (this.step ? Math.round(value / this.step) * this.step : value);
    return [snap(point.x), 0, snap(point.z)];
  }

  /** Instantiates an inventory asset as a placement, with undo support. */
  async placeAsset(record, point = null) {
    if (!record || !this.enabled || !this.assetFactory) return null;
    let root;
    try {
      root = await this.assetFactory.instantiate(record);
    } catch (error) {
      console.error(`[Editor] Could not build asset "${record.name}"`, error);
      return null;
    }

    const snap = (value) => (this.step ? Math.round(value / this.step) * this.step : value);
    const spawn = point
      ? [snap(point[0]), Math.max(0, point[1]), snap(point[2])]
      : this.defaultAssetSpawn();

    const placement = {
      id: this.uniqueId(`${record.kind === 'decal' ? 'decal' : 'asset'}-${++this.primitiveSerial}`),
      name: this.uniqueName(record.name || 'Asset'),
      assetId: record.id,
      assetKind: record.kind,
      primitiveType: null,
      isModel: false,
      position: [...spawn],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: null,
      transparency: 0,
      animation: root.animations?.length
        ? normalizeAnimationConfig({ autoplay: false, loop: true }, root.animations)
        : null,
      parent: null,
      parentId: null,
      children: [],
      root,
    };
    root.name = placement.name;
    root.position.fromArray(placement.position);
    applyAppearance(root, placement);

    this.insertPlacement(placement);
    this.select(placement);
    this.persist();
    this.refreshExplorer();
    this.pushHistory({
      type: 'structure',
      undo: () => {
        this.removePlacement(placement);
        this.persist();
        this.refreshExplorer();
        this.syncProperties();
      },
      redo: () => {
        this.insertPlacement(placement);
        this.select(placement);
        this.persist();
        this.refreshExplorer();
      },
    });
    return placement;
  }

  /** World-space point under the pointer, used when dropping an inventory card. */
  dropPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.topLevel().map((item) => item.root).filter(Boolean), true);
    if (hits.length) return hits[0].point.toArray();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const point = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(plane, point)) return [point.x, 0, point.z];
    return null;
  }

  /** Rebuilds live placements after an inventory asset was overwritten. */
  async reloadAssetPlacements(assetId) {
    const record = this.assetRecord(assetId);
    const affected = this.placements.filter((item) => item.assetId === assetId);
    if (!record || !affected.length || !this.assetFactory) return;

    for (const placement of affected) {
      try {
        const root = await this.assetFactory.instantiate(record);
        const previous = placement.root;
        root.position.fromArray(placement.position);
        root.rotation.fromArray(placement.rotation);
        root.scale.fromArray(placement.scale);
        root.userData.editorPlacement = placement;
        if (previous.parent) {
          previous.parent.add(root);
          previous.removeFromParent();
        } else {
          this.scene.add(root);
        }
        placement.root = root;
        placement.assetKind = record.kind;
        applyAppearance(root, placement);
        this.collisions?.markDirty(placement);
      } catch (error) {
        console.error(`[Editor] Could not refresh "${placement.name}"`, error);
      }
    }
    this.collisions?.flush();
    this.attachGizmo();
    this.updateHelpers();
  }

  /** The inventory asset was deleted: remove the parts that referenced it. */
  removeAssetPlacements(assetId) {
    const affected = this.placements.filter((item) => item.assetId === assetId);
    if (!affected.length) return;
    const removed = affected.flatMap((item) => [item, ...this.descendants(item)]);
    for (const placement of [...removed].reverse()) this.removePlacement(placement);
    this.select(null);
    this.persist();
    this.refreshExplorer();
  }

  /* ------------------------------------------------------------------ */
  /* Persistence                                                        */
  /* ------------------------------------------------------------------ */

  getLayout() {
    return this.placements.map((placement) => ({
      id: placement.id,
      name: placement.name ?? null,
      routeMonsterId: placement.isCheckpoint ? placement.routeMonsterId ?? null : undefined,
      parentId: placement.parent ? placement.parent.id : null,
      assetId: placement.assetId ?? null,
      assetKind: placement.assetKind ?? null,
      primitiveType: placement.primitiveType ?? null,
      isTrigger: Boolean(placement.isTrigger),
      trigger: placement.isTrigger ? normalizeTrigger(placement.trigger) : null,
      isEntryPoint: Boolean(placement.isEntryPoint),
      isSpawn: Boolean(placement.isSpawn),
      isSoundEmitter: Boolean(placement.isSoundEmitter),
      sound: placement.isSoundEmitter ? normalizeSoundEmitter(placement.sound) : null,
      isText: Boolean(placement.isText),
      text: placement.isText ? { ...normalizeTextConfig(placement.text) } : null,
      animation: placement.animation ? { ...placement.animation } : null,
      interactable: Boolean(placement.interactable),
      carryable: Boolean(placement.carryable),
      carryTurn: normalizeCarryTurn(placement.carryTurn),
      keyId: placement.keyId ?? null,
      door: Boolean(placement.door),
      doorKey: placement.doorKey ?? null,
      doorHinge: placement.doorHinge === 'right' ? 'right' : 'left',
      doorSwing: placement.doorSwing === 'toward' ? 'toward' : 'away',
      isCheckpoint: Boolean(placement.isCheckpoint),
      checkpointIndex: placement.isCheckpoint ? normalizeCheckpointIndex(placement.checkpointIndex, 1) : null,
      monster: placement.monster ? { ...normalizeMonster(placement.monster, this.animations?.clipsFor?.(placement) ?? []) } : null,
      isLight: Boolean(placement.isLight),
      lightType: placement.lightType ?? null,
      light: placement.isLight ? normalizeLight(placement.light, placement.lightType) : null,
      type: placement.isSpawn ? 'spawn' : placement.isCheckpoint ? 'checkpoint' : placement.isEntryPoint ? 'entryPoint' : placement.isTrigger ? 'trigger' : placement.isSoundEmitter ? 'sound' : placement.isText ? 'text' : placement.isLight ? 'light' : placement.isModel ? 'model' : placement.isFolder ? 'folder' : placement.assetKind ? 'asset' : 'part',
      position: [...placement.position],
      rotation: [...placement.rotation],
      scale: [...placement.scale],
      color: placement.color ?? null,
      material: placement.material ?? null,
      transparency: placement.transparency ?? 0,
      texture: placement.texture ? { ...placement.texture } : null,
      physics: placement.physics === 'dynamic' ? 'dynamic' : null,
      centered: true,
    }));
  }

  persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.getLayout()));
    } catch (error) {
      console.warn('[Editor] Could not save layout to browser storage.', error);
    }
    this.persistToRepo();
  }

  /**
   * Also write the layout into public/assets/library/editor-layout.json so the
   * map travels with the repository. Debounced because transforms fire often.
   */
  persistToRepo() {
    const layout = this.getLayout();
    const json = JSON.stringify(layout);
    if (json === this.repoSavedJson) return;
    clearTimeout(this.repoSaveTimer);
    this.repoSaveTimer = setTimeout(() => {
      saveRepoLayout(layout).then((saved) => {
        if (saved) this.repoSavedJson = json;
      });
    }, 600);
  }

  save() {
    const json = JSON.stringify(this.getLayout(), null, 2);
    this.persist();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'map-layout.json';
    link.click();
    URL.revokeObjectURL(url);
    const button = this.root.querySelector('.editor-save');
    if (button) {
      button.classList.add('saved');
      const label = button.querySelector('span');
      const original = label ? label.textContent : null;
      if (label) label.textContent = 'SAVED';
      setTimeout(() => {
        if (!label) return;
        label.textContent = original;
        button.classList.remove('saved');
      }, 1400);
    }
  }

  /**
   * The Explorer/Properties sidebar and the asset dock overlay the canvas, so
   * the scene must be framed in the strip between them. A lens shift (view
   * offset) keeps the grid, selected parts and the gizmo out from under the
   * panels; picking uses the same projection, so clicks stay aligned.
   */
  updateViewportOffset() {
    if (!this.enabled) {
      if (this.viewportShift) {
        this.camera.clearViewOffset();
        this.viewportShift = 0;
      }
      return;
    }
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const dock = this.assetPanel?.element;
    const dockWidth = dock && dock.offsetParent ? dock.offsetWidth : 0;
    const sidebar = this.root.querySelector('.editor-sidebar');
    const sidebarWidth = sidebar && sidebar.offsetParent ? sidebar.offsetWidth : 0;
    const shift = Math.round((sidebarWidth - dockWidth) / 2);
    const size = `${width}x${height}`;
    // Re-apply when the window resizes too: the offset is stored in pixels of
    // the old viewport, so only checking the shift leaves the framing wrong.
    if (shift === this.viewportShift && size === this.viewportSize) return;
    this.viewportShift = shift;
    this.viewportSize = size;
    if (!shift) {
      this.camera.clearViewOffset();
      return;
    }
    this.camera.setViewOffset(width, height, shift, 0, width, height);
  }

  update(delta = 1 / 60) {
    this.updateViewportOffset();
    this.updateCameraMovement(delta);
    if (!this.enabled) return;
    this.helpers.forEach((helper, index) => {
      const placement = this.selection[index];
      if (placement) helper.setFromObject(placement.root);
    });
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.canvas.removeEventListener('pointerleave', this.onCanvasLeave);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('keydown', this.onShift);
    window.removeEventListener('keyup', this.onShift);
    window.removeEventListener('pointerdown', this.onGlobalPointerDown, true);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('dragover', this.onCanvasDragOver);
    this.canvas.removeEventListener('dragleave', this.onCanvasDragLeave);
    this.canvas.removeEventListener('drop', this.onCanvasDrop);
    window.removeEventListener('dragover', this.onWindowDragOver);
    window.removeEventListener('drop', this.onWindowDrop);
    this.root.remove();
    this.scene.remove(this.hoverHelper);
    for (const helper of this.helpers) this.scene.remove(helper);
    this.scene.remove(this.proxy);
    this.scene.remove(this.transformControls.getHelper());
    this.transformControls.dispose();
  }
}
