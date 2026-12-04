import * as THREE from 'three';
import { PREVIEW_TEXTURE_SIZE, decodeImage, prepareTexture } from '../assets/texturePipeline.js';
import {
  deleteRepoMaterial,
  deleteRepoTexture,
  loadRepoMaterials,
  loadRepoTextures,
  saveRepoMaterial,
  saveRepoTexture,
} from '../assets/repoLibrary.js';

/**
 * MATERIALSERVICE
 *
 * A Roblox-Studio-style material system on top of Three.js:
 *  - every built-in Roblox material is available as a MaterialVariant with a
 *    procedurally generated colour + normal map (so it reads as brick, wood,
 *    grass … without shipping copyrighted textures),
 *  - custom MaterialVariants pick a BaseMaterial and can override any of the
 *    Colour / Normal / Roughness / Metalness maps,
 *  - variants store StudsPerTile U/V, which drive per-face UV scaling so a
 *    stretched part keeps a constant texel density ("smart wrap").
 *
 * Custom variants live in IndexedDB; parts reference them by id. They are also
 * mirrored into `public/assets/library/` by the dev server so they follow the
 * git repository to other computers.
 */

const DB_NAME = 'browser-game-material-library';
const DB_VERSION = 2;
const STORE = 'materials';
const TEXTURE_STORE = 'textures';
const TEXTURE_SIZE = 256;

/* ------------------------------------------------------------------ */
/* Built-in material list                                             */
/* ------------------------------------------------------------------ */

/** Names match Roblox's Enum.Material so imported layouts keep working. */
export const BUILTIN_MATERIALS = [
  { name: 'Plastic', pattern: 'plastic', roughness: 0.72, roughness2022: 0.62, metalness: 0.02, metalness2022: 0.03 },
  { name: 'SmoothPlastic', pattern: 'smoothplastic', roughness: 0.36, roughness2022: 0.3, metalness: 0.05, metalness2022: 0.06 },
  { name: 'Neon', pattern: null, roughness: 0.4, roughness2022: 0.35, metalness: 0, emissive: 1.1 },
  { name: 'Glass', pattern: null, roughness: 0.08, roughness2022: 0.06, metalness: 0.1, opacity: 0.45 },
  { name: 'ForceField', pattern: null, roughness: 0.2, roughness2022: 0.15, metalness: 0.2, opacity: 0.35, emissive: 0.9, color: '#4f8dff' },
  { name: 'Metal', pattern: 'metal', roughness: 0.3, roughness2022: 0.34, metalness: 0.92, metalness2022: 0.86 },
  { name: 'Foil', pattern: 'foil', roughness: 0.18, roughness2022: 0.22, metalness: 0.76, metalness2022: 0.7 },
  { name: 'DiamondPlate', pattern: 'diamondplate', roughness: 0.28, roughness2022: 0.32, metalness: 0.88, metalness2022: 0.82 },
  { name: 'CorrodedMetal', pattern: 'corrodedmetal', roughness: 0.66, roughness2022: 0.6, metalness: 0.6, metalness2022: 0.55 },
  { name: 'Wood', pattern: 'wood', roughness: 0.84, roughness2022: 0.8, metalness: 0 },
  { name: 'WoodPlanks', pattern: 'woodplanks', roughness: 0.82, roughness2022: 0.78, metalness: 0 },
  { name: 'Concrete', pattern: 'concrete', roughness: 0.95, roughness2022: 0.9, metalness: 0 },
  { name: 'Brick', pattern: 'brick', roughness: 0.9, roughness2022: 0.86, metalness: 0 },
  { name: 'Cobblestone', pattern: 'cobblestone', roughness: 0.92, roughness2022: 0.88, metalness: 0 },
  { name: 'Pebble', pattern: 'pebble', roughness: 0.9, roughness2022: 0.86, metalness: 0 },
  { name: 'Granite', pattern: 'granite', roughness: 0.55, roughness2022: 0.5, metalness: 0.02 },
  { name: 'Marble', pattern: 'marble', roughness: 0.24, roughness2022: 0.2, metalness: 0.02 },
  { name: 'Slate', pattern: 'slate', roughness: 0.7, roughness2022: 0.66, metalness: 0.04 },
  { name: 'Grass', pattern: 'grass', roughness: 0.9, roughness2022: 0.86, metalness: 0 },
  { name: 'LeafyGrass', pattern: 'leafygrass', roughness: 0.88, roughness2022: 0.84, metalness: 0 },
  { name: 'Sand', pattern: 'sand', roughness: 0.95, roughness2022: 0.92, metalness: 0 },
  { name: 'Fabric', pattern: 'fabric', roughness: 0.94, roughness2022: 0.9, metalness: 0 },
  { name: 'Snow', pattern: 'snow', roughness: 0.6, roughness2022: 0.55, metalness: 0.02 },
  { name: 'Ice', pattern: 'ice', roughness: 0.12, roughness2022: 0.1, metalness: 0.08 },
  { name: 'Asphalt', pattern: 'asphalt', roughness: 0.96, roughness2022: 0.92, metalness: 0 },
  { name: 'Basalt', pattern: 'basalt', roughness: 0.86, roughness2022: 0.82, metalness: 0.03 },
  { name: 'Rock', pattern: 'rock', roughness: 0.9, roughness2022: 0.86, metalness: 0 },
  { name: 'CrackedLava', pattern: 'crackedlava', roughness: 0.5, roughness2022: 0.45, metalness: 0.05, emissive: 0.32 },
  { name: 'Glacier', pattern: 'ice', roughness: 0.2, roughness2022: 0.18, metalness: 0.05 },
  { name: 'Limestone', pattern: 'limestone', roughness: 0.9, roughness2022: 0.86, metalness: 0 },
  { name: 'Pavement', pattern: 'pavement', roughness: 0.94, roughness2022: 0.9, metalness: 0 },
  { name: 'Cardboard', pattern: 'cardboard', roughness: 0.92, roughness2022: 0.88, metalness: 0 },
  { name: 'Carpet', pattern: 'carpet', roughness: 0.98, roughness2022: 0.94, metalness: 0 },
  { name: 'CeramicTiles', pattern: 'ceramictiles', roughness: 0.32, roughness2022: 0.28, metalness: 0.06 },
  { name: 'Salt', pattern: 'snow', roughness: 0.86, roughness2022: 0.82, metalness: 0 },
  { name: 'Mud', pattern: 'mud', roughness: 0.94, roughness2022: 0.9, metalness: 0 },
  { name: 'Ground', pattern: 'ground', roughness: 0.95, roughness2022: 0.9, metalness: 0 },
];

/** Kept for older code/tints: name → roughness/metalness presets. */
export const PART_MATERIALS = Object.fromEntries(BUILTIN_MATERIALS.map((material) => [
  material.name,
  {
    roughness: material.roughness,
    roughness2022: material.roughness2022,
    metalness: material.metalness,
    metalness2022: material.metalness2022,
    emissive: material.emissive,
    opacity: material.opacity,
  },
]));

const BUILTIN_MAP = new Map(BUILTIN_MATERIALS.map((material) => [material.name, material]));

export function isBuiltinMaterial(name) {
  return BUILTIN_MAP.has(name);
}

export function builtinMaterial(name) {
  return BUILTIN_MAP.get(name) ?? null;
}

export function createMaterialVariantId() {
  return `mat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createTextureId() {
  return `tex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/* ------------------------------------------------------------------ */
/* Procedural texture painting                                        */
/* ------------------------------------------------------------------ */

function makeCanvas(size = TEXTURE_SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ctx2d(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true });
}

function grain(ctx, size, random, strength = 24) {
  const image = ctx.getImageData(0, 0, size, size);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const delta = (random() - 0.5) * strength;
    data[i] = Math.max(0, Math.min(255, data[i] + delta));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + delta));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + delta));
  }
  ctx.putImageData(image, 0, 0);
}

function fill(ctx, color) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

function speckle(ctx, size, random, count, colors, minRadius = 0.6, maxRadius = 2.4, alpha = 0.55) {
  for (let i = 0; i < count; i += 1) {
    ctx.globalAlpha = alpha * (0.35 + random() * 0.65);
    ctx.fillStyle = colors[Math.floor(random() * colors.length)];
    ctx.beginPath();
    ctx.arc(random() * size, random() * size, minRadius + random() * (maxRadius - minRadius), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function blotches(ctx, size, random, count, colors, minRadius, maxRadius, alpha = 0.5) {
  for (let i = 0; i < count; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = minRadius + random() * (maxRadius - minRadius);
    const gradient = ctx.createRadialGradient(x, y, radius * 0.15, x, y, radius);
    const color = colors[Math.floor(random() * colors.length)];
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  ctx.globalAlpha = 1;
}

function line(ctx, x1, y1, x2, y2, color, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function pair(size, color, heightColor = '#8c8c8c') {
  const colorCanvas = makeCanvas(size);
  const heightCanvas = makeCanvas(size);
  fill(ctx2d(colorCanvas), color);
  fill(ctx2d(heightCanvas), heightColor);
  return { colorCanvas, heightCanvas };
}

function paintPattern(kind, size = TEXTURE_SIZE) {
  const random = rng(kind.length * 7919 + kind.charCodeAt(0) * 131);
  switch (kind) {
    case 'plastic': {
      const { colorCanvas, heightCanvas } = pair(size, '#e8e8e8');
      grain(ctx2d(colorCanvas), size, random, 7);
      grain(ctx2d(heightCanvas), size, random, 10);
      return { colorCanvas, heightCanvas };
    }
    case 'smoothplastic': {
      const { colorCanvas, heightCanvas } = pair(size, '#efefef', '#808080');
      grain(ctx2d(colorCanvas), size, random, 3);
      return { colorCanvas, heightCanvas };
    }
    case 'wood': {
      const { colorCanvas, heightCanvas } = pair(size, '#c79a5e');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 90; i += 1) {
        const y = random() * size;
        const wobble = 4 + random() * 10;
        c.strokeStyle = `rgba(${90 + random() * 50},${60 + random() * 30},${25 + random() * 20},${0.1 + random() * 0.25})`;
        c.lineWidth = 0.6 + random() * 2.4;
        c.beginPath();
        for (let x = 0; x <= size; x += 8) {
          const yy = y + Math.sin((x / size) * Math.PI * 2 + i) * wobble;
          if (x === 0) c.moveTo(x, yy);
          else c.lineTo(x, yy);
        }
        c.stroke();
        h.strokeStyle = `rgba(${random() > 0.5 ? 150 : 90},${random() > 0.5 ? 150 : 90},${random() > 0.5 ? 150 : 90},.5)`;
        h.lineWidth = 0.8 + random() * 2;
        h.beginPath();
        for (let x = 0; x <= size; x += 8) {
          const yy = y + Math.sin((x / size) * Math.PI * 2 + i) * wobble;
          if (x === 0) h.moveTo(x, yy);
          else h.lineTo(x, yy);
        }
        h.stroke();
      }
      for (let i = 0; i < 3; i += 1) {
        const x = random() * size;
        const y = random() * size;
        c.strokeStyle = 'rgba(78,50,22,.55)';
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(x, y, 5 + random() * 7, 3 + random() * 5, random() * Math.PI, 0, Math.PI * 2);
        c.stroke();
      }
      return { colorCanvas, heightCanvas };
    }
    case 'woodplanks': {
      const { colorCanvas, heightCanvas } = pair(size, '#b98d54');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      const plankHeight = size / 4;
      for (let row = 0; row < 4; row += 1) {
        const y = row * plankHeight;
        c.fillStyle = row % 2 ? '#c49757' : '#b98a4f';
        c.fillRect(0, y, size, plankHeight);
        c.fillStyle = 'rgba(60,38,16,.5)';
        c.fillRect(0, y, size, 3);
        line(c, 0, y + 2, size, y + 2, 'rgba(40,24,10,.8)', 2);
        line(h, 0, y + 2, size, y + 2, '#202020', 5);
        for (let i = 0; i < 12; i += 1) {
          const gy = y + 6 + random() * (plankHeight - 10);
          c.strokeStyle = `rgba(${80 + random() * 40},${52 + random() * 20},${20 + random() * 16},.18)`;
          c.lineWidth = 0.8 + random();
          c.beginPath();
          for (let x = 0; x <= size; x += 10) {
            const yy = gy + Math.sin((x / size) * 8 + i) * 2;
            if (x === 0) c.moveTo(x, yy);
            else c.lineTo(x, yy);
          }
          c.stroke();
        }
      }
      return { colorCanvas, heightCanvas };
    }
    case 'brick': {
      const { colorCanvas, heightCanvas } = pair(size, '#c9c1b0', '#3d3d3d');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      const rows = 8;
      const brickHeight = size / rows;
      for (let row = 0; row < rows; row += 1) {
        const offset = row % 2 ? size / 8 : 0;
        for (let col = -1; col < 4; col += 1) {
          const x = col * (size / 3) + offset;
          const y = row * brickHeight;
          const tone = 120 + Math.floor(random() * 55);
          c.fillStyle = `rgb(${tone + 45},${Math.max(20, tone - 20)},${Math.max(18, tone - 40)})`;
          c.fillRect(x + 3, y + 3, size / 3 - 6, brickHeight - 6);
          h.fillStyle = '#c8c8c8';
          h.fillRect(x + 3, y + 3, size / 3 - 6, brickHeight - 6);
          h.fillStyle = '#404040';
          h.fillRect(x, y, 3, brickHeight);
          h.fillRect(x, y, size / 3, 3);
        }
      }
      grain(c, size, random, 16);
      return { colorCanvas, heightCanvas };
    }
    case 'cobblestone': {
      const { colorCanvas, heightCanvas } = pair(size, '#5d5a55', '#383838');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 60; i += 1) {
        const x = random() * size;
        const y = random() * size;
        const radius = 10 + random() * 20;
        const tone = 120 + Math.floor(random() * 60);
        c.fillStyle = `rgb(${tone},${tone - 4},${tone - 10})`;
        c.beginPath();
        c.ellipse(x, y, radius, radius * (0.7 + random() * 0.4), random() * Math.PI, 0, Math.PI * 2);
        c.fill();
        h.fillStyle = '#d0d0d0';
        h.beginPath();
        h.ellipse(x, y, radius * 0.9, radius * 0.7, random() * Math.PI, 0, Math.PI * 2);
        h.fill();
      }
      grain(c, size, random, 14);
      return { colorCanvas, heightCanvas };
    }
    case 'pebble': {
      const { colorCanvas, heightCanvas } = pair(size, '#8d877c', '#454545');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 150; i += 1) {
        const x = random() * size;
        const y = random() * size;
        const radius = 4 + random() * 10;
        const tone = 110 + Math.floor(random() * 80);
        c.fillStyle = `rgb(${tone},${tone - 6},${tone - 12})`;
        c.beginPath();
        c.ellipse(x, y, radius, radius * 0.75, random() * Math.PI, 0, Math.PI * 2);
        c.fill();
        h.fillStyle = '#c8c8c8';
        h.beginPath();
        h.ellipse(x, y, radius * 0.8, radius * 0.6, random() * Math.PI, 0, Math.PI * 2);
        h.fill();
      }
      grain(c, size, random, 18);
      return { colorCanvas, heightCanvas };
    }
    case 'concrete': {
      const { colorCanvas, heightCanvas } = pair(size, '#b6b3ac');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 20);
      speckle(c, size, random, 900, ['#8f8c85', '#d2cfc8', '#a5a29b'], 0.5, 1.6, 0.45);
      for (let i = 0; i < 5; i += 1) {
        c.strokeStyle = 'rgba(92,90,85,.35)';
        c.lineWidth = 0.8;
        c.beginPath();
        let x = random() * size;
        let y = random() * size;
        c.moveTo(x, y);
        for (let step = 0; step < 6; step += 1) {
          x += (random() - 0.5) * 40;
          y += (random() - 0.5) * 40;
          c.lineTo(x, y);
        }
        c.stroke();
      }
      grain(ctx2d(heightCanvas), size, random, 30);
      return { colorCanvas, heightCanvas };
    }
    case 'granite': {
      const { colorCanvas, heightCanvas } = pair(size, '#c5beb5');
      const c = ctx2d(colorCanvas);
      speckle(c, size, random, 2400, ['#8c857c', '#e3ddd4', '#6d6862', '#a89d92'], 0.4, 1.5, 0.7);
      grain(c, size, random, 10);
      grain(ctx2d(heightCanvas), size, random, 26);
      return { colorCanvas, heightCanvas };
    }
    case 'marble': {
      const { colorCanvas, heightCanvas } = pair(size, '#e9e5df', '#8a8a8a');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 9; i += 1) {
        const startX = random() * size;
        const startY = random() * size;
        c.strokeStyle = `rgba(${70 + random() * 40},${72 + random() * 40},${76 + random() * 40},${0.25 + random() * 0.35})`;
        c.lineWidth = 0.6 + random() * 2.2;
        h.strokeStyle = '#5e5e5e';
        h.lineWidth = 1 + random() * 2;
        c.beginPath();
        h.beginPath();
        c.moveTo(startX, startY);
        h.moveTo(startX, startY);
        let x = startX;
        let y = startY;
        for (let step = 0; step < 8; step += 1) {
          x += (random() - 0.5) * 90;
          y += (random() - 0.35) * 70;
          c.lineTo(x, y);
          h.lineTo(x, y);
        }
        c.stroke();
        h.stroke();
      }
      blotches(c, size, random, 6, ['#d8d2ca'], 30, 70, 0.4);
      return { colorCanvas, heightCanvas };
    }
    case 'slate': {
      const { colorCanvas, heightCanvas } = pair(size, '#6f7679');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 14; i += 1) {
        const y = random() * size;
        const thickness = 8 + random() * 20;
        const tone = 95 + Math.floor(random() * 40);
        c.fillStyle = `rgba(${tone},${tone + 6},${tone + 8},.7)`;
        c.fillRect(0, y, size, thickness);
        h.fillStyle = '#d0d0d0';
        h.fillRect(0, y, size, thickness * 0.7);
        h.fillStyle = '#303030';
        h.fillRect(0, y + thickness - 1, size, 2);
      }
      grain(c, size, random, 18);
      return { colorCanvas, heightCanvas };
    }
    case 'grass': {
      const { colorCanvas, heightCanvas } = pair(size, '#6f9a4f', '#5a5a5a');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      grain(c, size, random, 26);
      for (let i = 0; i < 2600; i += 1) {
        const x = random() * size;
        const y = random() * size;
        const tone = 80 + Math.floor(random() * 70);
        c.strokeStyle = `rgba(${Math.max(20, tone - 25)},${tone + 30},${Math.max(20, tone - 35)},${0.25 + random() * 0.4})`;
        c.lineWidth = 0.7;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (random() - 0.5) * 4, y - 2 - random() * 5);
        c.stroke();
        h.strokeStyle = random() > 0.5 ? '#e0e0e0' : '#505050';
        h.beginPath();
        h.moveTo(x, y);
        h.lineTo(x + (random() - 0.5) * 4, y - 2 - random() * 4);
        h.stroke();
      }
      return { colorCanvas, heightCanvas };
    }
    case 'leafygrass': {
      const { colorCanvas, heightCanvas } = paintPattern('grass', size);
      const c = ctx2d(colorCanvas);
      blotches(c, size, random, 24, ['#3f6a34', '#8db15e', '#557a3a'], 12, 34, 0.6);
      grain(c, size, random, 12);
      return { colorCanvas, heightCanvas };
    }
    case 'sand': {
      const { colorCanvas, heightCanvas } = pair(size, '#dfca95');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 22);
      speckle(c, size, random, 1800, ['#c9b07b', '#f0e0b5', '#b49a68'], 0.4, 1.1, 0.5);
      for (let i = 0; i < 14; i += 1) {
        c.strokeStyle = 'rgba(180,155,110,.35)';
        c.lineWidth = 1.2;
        c.beginPath();
        for (let x = 0; x <= size; x += 10) {
          const y = random() * size + Math.sin(x / 30 + i) * 4;
          if (x === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      grain(ctx2d(heightCanvas), size, random, 24);
      return { colorCanvas, heightCanvas };
    }
    case 'fabric': {
      const { colorCanvas, heightCanvas } = pair(size, '#bfb6a4', '#7a7a7a');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < size; i += 4) {
        c.fillStyle = 'rgba(255,255,255,.09)';
        c.fillRect(i, 0, 1, size);
        c.fillStyle = 'rgba(0,0,0,.09)';
        c.fillRect(0, i, size, 1);
        h.fillStyle = '#b0b0b0';
        h.fillRect(i, 0, 1, size);
        h.fillStyle = '#606060';
        h.fillRect(0, i, size, 1);
      }
      grain(c, size, random, 20);
      return { colorCanvas, heightCanvas };
    }
    case 'snow': {
      const { colorCanvas, heightCanvas } = pair(size, '#f1f4f5', '#9a9a9a');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 8);
      speckle(c, size, random, 500, ['#ffffff', '#dbe4e8'], 0.8, 2.4, 0.4);
      grain(ctx2d(heightCanvas), size, random, 30);
      return { colorCanvas, heightCanvas };
    }
    case 'ice': {
      const { colorCanvas, heightCanvas } = pair(size, '#cfe6ef');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      blotches(c, size, random, 10, ['#b7d9e8', '#e8f6fb'], 30, 80, 0.5);
      for (let i = 0; i < 16; i += 1) {
        c.strokeStyle = 'rgba(255,255,255,.5)';
        c.lineWidth = 0.7 + random();
        h.strokeStyle = '#dadada';
        h.lineWidth = 1 + random() * 2;
        c.beginPath();
        h.beginPath();
        let x = random() * size;
        let y = random() * size;
        c.moveTo(x, y);
        h.moveTo(x, y);
        for (let step = 0; step < 5; step += 1) {
          x += (random() - 0.5) * 70;
          y += (random() - 0.5) * 70;
          c.lineTo(x, y);
          h.lineTo(x, y);
        }
        c.stroke();
        h.stroke();
      }
      grain(c, size, random, 6);
      return { colorCanvas, heightCanvas };
    }
    case 'metal': {
      const { colorCanvas, heightCanvas } = pair(size, '#c6cacc', '#8e8e8e');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 1400; i += 1) {
        const y = random() * size;
        const tone = 150 + Math.floor(random() * 90);
        c.strokeStyle = `rgba(${tone},${tone},${tone},${0.08 + random() * 0.2})`;
        c.lineWidth = 0.5 + random();
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(size, y + (random() - 0.5) * 1.5);
        c.stroke();
        h.strokeStyle = random() > 0.5 ? '#c0c0c0' : '#606060';
        h.beginPath();
        h.moveTo(0, y);
        h.lineTo(size, y);
        h.stroke();
      }
      return { colorCanvas, heightCanvas };
    }
    case 'foil': {
      const { colorCanvas, heightCanvas } = pair(size, '#d5dade', '#909090');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i < 900; i += 1) {
        const x = random() * size;
        const y = random() * size;
        const length = 4 + random() * 26;
        const angle = random() * Math.PI;
        const tone = 170 + Math.floor(random() * 70);
        c.strokeStyle = `rgba(${tone},${tone + 4},${tone + 8},.35)`;
        c.lineWidth = 0.6 + random() * 1.4;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
        c.stroke();
        h.strokeStyle = random() > 0.5 ? '#e8e8e8' : '#4a4a4a';
        h.beginPath();
        h.moveTo(x, y);
        h.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
        h.stroke();
      }
      return { colorCanvas, heightCanvas };
    }
    case 'diamondplate': {
      const { colorCanvas, heightCanvas } = pair(size, '#b4b9bd', '#4a4a4a');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      const step = size / 4;
      for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 4; col += 1) {
          const offset = row % 2 ? step / 2 : 0;
          const x = col * step + offset + step / 2;
          const y = row * step + step / 2;
          for (const [ctx, shade] of [[c, 1], [h, 0]]) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = shade
              ? `rgba(${190 + random() * 30},${194 + random() * 30},${198 + random() * 30},.9)`
              : '#e0e0e0';
            ctx.fillRect(-step * 0.28, -step * 0.12, step * 0.56, step * 0.24);
            ctx.restore();
          }
        }
      }
      ctx2d(heightCanvas).fillStyle = '#505050';
      grain(c, size, random, 8);
      return { colorCanvas, heightCanvas };
    }
    case 'corrodedmetal': {
      const { colorCanvas, heightCanvas } = pair(size, '#a9a49b');
      const c = ctx2d(colorCanvas);
      blotches(c, size, random, 40, ['#9a5b32', '#7d4526', '#b4763f', '#6f7373'], 10, 46, 0.7);
      speckle(c, size, random, 700, ['#5e3a22', '#c58a52'], 0.6, 2, 0.5);
      grain(c, size, random, 20);
      grain(ctx2d(heightCanvas), size, random, 26);
      return { colorCanvas, heightCanvas };
    }
    case 'asphalt': {
      const { colorCanvas, heightCanvas } = pair(size, '#4a4d4f');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 18);
      speckle(c, size, random, 2600, ['#6d7072', '#333537', '#8a8d8f'], 0.4, 1.4, 0.6);
      grain(ctx2d(heightCanvas), size, random, 32);
      return { colorCanvas, heightCanvas };
    }
    case 'basalt': {
      const { colorCanvas, heightCanvas } = pair(size, '#4c4a48');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 24);
      blotches(c, size, random, 18, ['#3b3a38', '#605d5a'], 20, 60, 0.5);
      grain(ctx2d(heightCanvas), size, random, 30);
      return { colorCanvas, heightCanvas };
    }
    case 'rock': {
      const { colorCanvas, heightCanvas } = pair(size, '#8b857b');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      blotches(c, size, random, 34, ['#6f6a61', '#a49d92', '#5c5850'], 14, 48, 0.65);
      grain(c, size, random, 22);
      blotches(h, size, random, 34, ['#e0e0e0', '#3a3a3a'], 14, 48, 0.5);
      return { colorCanvas, heightCanvas };
    }
    case 'crackedlava': {
      const { colorCanvas, heightCanvas } = pair(size, '#2d2624', '#a0a0a0');
      const c = ctx2d(colorCanvas);
      for (let i = 0; i < 22; i += 1) {
        c.strokeStyle = `rgba(${220 + random() * 35},${70 + random() * 60},${20 + random() * 30},.85)`;
        c.lineWidth = 1 + random() * 3;
        c.beginPath();
        let x = random() * size;
        let y = random() * size;
        c.moveTo(x, y);
        for (let step = 0; step < 6; step += 1) {
          x += (random() - 0.5) * 70;
          y += (random() - 0.5) * 70;
          c.lineTo(x, y);
        }
        c.stroke();
      }
      grain(c, size, random, 26);
      return { colorCanvas, heightCanvas };
    }
    case 'limestone': {
      const { colorCanvas, heightCanvas } = pair(size, '#d3c9b4');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 16);
      speckle(c, size, random, 1100, ['#b3a68e', '#e8dfcc'], 0.6, 2.2, 0.5);
      grain(ctx2d(heightCanvas), size, random, 20);
      return { colorCanvas, heightCanvas };
    }
    case 'pavement': {
      const { colorCanvas, heightCanvas } = pair(size, '#9b9a95', '#4a4a4a');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      for (let i = 0; i <= 2; i += 1) {
        const at = (i * size) / 2;
        c.fillStyle = 'rgba(60,60,58,.65)';
        c.fillRect(at, 0, 3, size);
        c.fillRect(0, at, size, 3);
        h.fillStyle = '#303030';
        h.fillRect(at, 0, 4, size);
        h.fillRect(0, at, size, 4);
      }
      grain(c, size, random, 18);
      speckle(c, size, random, 800, ['#7d7c77', '#b6b4ae'], 0.4, 1.4, 0.5);
      return { colorCanvas, heightCanvas };
    }
    case 'cardboard': {
      const { colorCanvas, heightCanvas } = pair(size, '#c3a173');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 16);
      for (let i = 0; i < 500; i += 1) {
        const y = random() * size;
        c.strokeStyle = `rgba(${120 + random() * 40},${90 + random() * 30},${50 + random() * 20},.18)`;
        c.lineWidth = 0.6;
        c.beginPath();
        c.moveTo(random() * size, y);
        c.lineTo(random() * size, y + (random() - 0.5) * 5);
        c.stroke();
      }
      grain(ctx2d(heightCanvas), size, random, 22);
      return { colorCanvas, heightCanvas };
    }
    case 'carpet': {
      const { colorCanvas, heightCanvas } = pair(size, '#97a08a');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 26);
      for (let i = 0; i < 3000; i += 1) {
        const x = random() * size;
        const y = random() * size;
        c.strokeStyle = random() > 0.5 ? 'rgba(230,230,220,.2)' : 'rgba(40,50,40,.18)';
        c.lineWidth = 0.7;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (random() - 0.5) * 3, y + (random() - 0.5) * 3);
        c.stroke();
      }
      grain(ctx2d(heightCanvas), size, random, 36);
      return { colorCanvas, heightCanvas };
    }
    case 'ceramictiles': {
      const { colorCanvas, heightCanvas } = pair(size, '#e4e1da', '#3a3a3a');
      const c = ctx2d(colorCanvas);
      const h = ctx2d(heightCanvas);
      const step = size / 2;
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 2; col += 1) {
          const x = col * step;
          const y = row * step;
          c.fillStyle = '#eeece7';
          c.fillRect(x + 4, y + 4, step - 8, step - 8);
          h.fillStyle = '#d8d8d8';
          h.fillRect(x + 4, y + 4, step - 8, step - 8);
        }
      }
      grain(c, size, random, 6);
      return { colorCanvas, heightCanvas };
    }
    case 'mud': {
      const { colorCanvas, heightCanvas } = pair(size, '#6c5a45');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 24);
      blotches(c, size, random, 24, ['#4f4030', '#8a735a'], 20, 60, 0.6);
      grain(ctx2d(heightCanvas), size, random, 34);
      return { colorCanvas, heightCanvas };
    }
    case 'ground': {
      const { colorCanvas, heightCanvas } = pair(size, '#7d7358');
      const c = ctx2d(colorCanvas);
      grain(c, size, random, 26);
      speckle(c, size, random, 1400, ['#5d543f', '#968b6c', '#6d6a4d'], 0.5, 2, 0.55);
      grain(ctx2d(heightCanvas), size, random, 30);
      return { colorCanvas, heightCanvas };
    }
    default: {
      const { colorCanvas, heightCanvas } = pair(size, '#e6e6e6');
      grain(ctx2d(colorCanvas), size, random, 6);
      return { colorCanvas, heightCanvas };
    }
  }
}

/** Sobel height → tangent-space normal map (OpenGL green-up). */
function normalCanvas(heightCanvas, strength = 2.2) {
  const size = heightCanvas.width;
  const source = ctx2d(heightCanvas).getImageData(0, 0, size, size).data;
  const canvas = makeCanvas(size);
  const ctx = ctx2d(canvas);
  const image = ctx.createImageData(size, size);
  const target = image.data;
  const at = (x, y) => {
    const wrappedX = (x + size) % size;
    const wrappedY = (y + size) % size;
    return source[(wrappedY * size + wrappedX) * 4] / 255;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const length = Math.hypot(dx, dy, 1);
      const index = (y * size + x) * 4;
      target[index] = Math.round(((dx / length) * 0.5 + 0.5) * 255);
      target[index + 1] = Math.round(((dy / length) * 0.5 + 0.5) * 255);
      target[index + 2] = Math.round(((1 / length) * 0.5 + 0.5) * 255);
      target[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function canvasTexture(canvas, { srgb = true } = {}) {
  return prepareTexture(new THREE.Texture(canvas), { srgb });
}

const patternCache = new Map();

function builtinPattern(kind) {
  if (!kind) return null;
  if (!patternCache.has(kind)) {
    const { colorCanvas, heightCanvas } = paintPattern(kind);
    patternCache.set(kind, {
      map: canvasTexture(colorCanvas),
      normalMap: canvasTexture(normalCanvas(heightCanvas), { srgb: false }),
    });
  }
  return patternCache.get(kind);
}

/* ------------------------------------------------------------------ */
/* IndexedDB                                                          */
/* ------------------------------------------------------------------ */

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(TEXTURE_STORE)) db.createObjectStore(TEXTURE_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/* ------------------------------------------------------------------ */
/* Registry                                                           */
/* ------------------------------------------------------------------ */

function blankTexture(srgb) {
  // Every map needs its own texture: loading a bitmap mutates this instance.
  const canvas = makeCanvas(2);
  const ctx = ctx2d(canvas);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 2, 2);
  return canvasTexture(canvas, { srgb });
}

export class MaterialRegistry {
  constructor() {
    this.custom = [];
    this.textures = [];
    this.db = null;
    this.listeners = new Set();
    this.version = new Map();
    this.blobTextures = new Map();
    this.renderCache = new Map();
    this.readyCache = new Map();
    this.textureUrls = new Map();
  }

  async init() {
    try {
      this.db = await openDatabase();
      this.custom = await this.readAll(STORE);
      this.textures = await this.readAll(TEXTURE_STORE);
    } catch (error) {
      console.warn('[Materials] IndexedDB is unavailable. Custom materials will only last this session.', error);
      this.db = null;
      this.custom = [];
      this.textures = [];
    }
    await this.mergeRepoLibrary();
    this.custom.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    this.textures.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    // Mirror anything that only lives in this browser, once.
    void this.syncMissingToRepo();
    return this;
  }

  /** Records checked into public/assets/library win over the local cache. */
  async mergeRepoLibrary() {
    try {
      // A record already cached at the same version needs no download: re-reading
      // the whole library on every boot kept the loading screen up for minutes.
      const isCurrent = (list) => (entry) => {
        const known = list.find((item) => item.id === entry.id);
        return Boolean(known?.repo) && known.updatedAt === entry.updatedAt;
      };
      const [materials, textures] = await Promise.all([
        loadRepoMaterials({ needs: (entry) => !isCurrent(this.custom)(entry) }),
        loadRepoTextures({ needs: (entry) => !isCurrent(this.textures)(entry) }),
      ]);
      void this.cacheRepoRecords(materials, textures);
      for (const material of materials) {
        const index = this.custom.findIndex((item) => item.id === material.id);
        if (index >= 0) this.custom[index] = material;
        else this.custom.push(material);
      }
      for (const texture of textures) {
        const index = this.textures.findIndex((item) => item.id === texture.id);
        if (index >= 0) this.textures[index] = texture;
        else this.textures.push(texture);
      }
    } catch (error) {
      console.warn('[Materials] Could not read the repo library.', error);
    }
  }

  /** Keeps what was just downloaded, so the next boot has nothing to fetch. */
  async cacheRepoRecords(materials, textures) {
    if (!this.db) return;
    for (const material of materials) {
      try {
        await this.writeToStore(STORE, material);
      } catch {
        // A cache miss only means this record is downloaded again next time.
      }
    }
    for (const texture of textures) {
      try {
        await this.writeToStore(TEXTURE_STORE, texture);
      } catch {
        // Same as above.
      }
    }
  }

  async writeToStore(store, record) {
    if (!this.db) return;
    await new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readwrite');
      tx.objectStore(store).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async syncMissingToRepo() {
    for (const material of this.custom.filter((item) => !item.repo)) {
      const saved = await saveRepoMaterial(material);
      if (!saved) return;
      material.repo = true;
      try {
        await this.writeToStore(STORE, material);
      } catch {
        // Cache only; the repo copy already succeeded.
      }
    }
    for (const texture of this.textures.filter((item) => !item.repo)) {
      const saved = await saveRepoTexture(texture);
      if (!saved) return;
      texture.repo = true;
      try {
        await this.writeToStore(TEXTURE_STORE, texture);
      } catch {
        // Cache only; the repo copy already succeeded.
      }
    }
  }

  readAll(store) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readonly');
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => reject(request.error);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Texture / decal library                                          */
  /* ---------------------------------------------------------------- */

  listTextures() {
    return this.textures;
  }

  getTexture(id) {
    if (!id) return null;
    return this.textures.find((texture) => texture.id === id) ?? null;
  }

  textureRevision(id) {
    const record = this.getTexture(id);
    return record ? `${record.updatedAt ?? record.createdAt ?? 0}:${record.blob?.size ?? 0}` : '0';
  }

  /** Stable object URL for an image record; invalidated when it is replaced. */
  textureUrl(id) {
    const record = this.getTexture(id);
    if (!record?.blob) return null;
    const token = this.textureRevision(id);
    const cached = this.textureUrls.get(id);
    if (cached && cached.token === token) return cached.url;
    if (cached) URL.revokeObjectURL(cached.url);
    const url = URL.createObjectURL(record.blob);
    this.textureUrls.set(id, { url, token });
    return url;
  }

  async saveTexture(record) {
    record.updatedAt = Date.now();
    record.repo = await saveRepoTexture(record);
    if (this.db) {
      try {
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(TEXTURE_STORE, 'readwrite');
          tx.objectStore(TEXTURE_STORE).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (error) {
        console.error('[Materials] Could not save image', error);
      }
    }
    const index = this.textures.findIndex((texture) => texture.id === record.id);
    if (index >= 0) this.textures[index] = record;
    else this.textures.push(record);
    const cached = this.textureUrls.get(record.id);
    if (cached) {
      URL.revokeObjectURL(cached.url);
      this.textureUrls.delete(record.id);
    }
    this.emit({ type: 'textures', id: record.id });
    return record;
  }

  async removeTexture(id) {
    await deleteRepoTexture(id);
    if (this.db) {
      try {
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(TEXTURE_STORE, 'readwrite');
          tx.objectStore(TEXTURE_STORE).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (error) {
        console.error('[Materials] Could not delete image', error);
      }
    }
    this.textures = this.textures.filter((texture) => texture.id !== id);
    const cached = this.textureUrls.get(id);
    if (cached) {
      URL.revokeObjectURL(cached.url);
      this.textureUrls.delete(id);
    }
    this.emit({ type: 'textures', id });
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(detail = {}) {
    for (const listener of this.listeners) {
      try {
        listener(detail);
      } catch (error) {
        console.warn('[Materials] Listener failed', error);
      }
    }
  }

  /** Built-in record plus custom variants, in Studio-like order. */
  list() {
    return [
      ...BUILTIN_MATERIALS.map((material) => ({ ...material, id: material.name, builtIn: true })),
      ...this.custom.map((material) => ({ ...material, builtIn: false })),
    ];
  }

  get(id) {
    if (!id) return null;
    const custom = this.custom.find((material) => material.id === id);
    if (custom) return custom;
    return BUILTIN_MAP.get(id) ?? null;
  }

  isCustom(id) {
    return this.custom.some((material) => material.id === id);
  }

  getName(id) {
    const entry = this.get(id);
    if (!entry) return 'Plastic';
    return entry.name;
  }

  bump(id) {
    this.version.set(id, (this.version.get(id) ?? 0) + 1);
    this.renderCache.delete(id);
    this.emit({ type: 'change', id });
  }

  revision(id) {
    return this.version.get(id) ?? 0;
  }

  async saveCustom(record) {
    record.updatedAt = Date.now();
    record.repo = await saveRepoMaterial(record);
    if (this.db) {
      try {
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (error) {
        console.error('[Materials] Could not save custom material', error);
      }
    }
    const index = this.custom.findIndex((material) => material.id === record.id);
    if (index >= 0) this.custom[index] = record;
    else this.custom.push(record);
    this.bump(record.id);
    return record;
  }

  async removeCustom(id) {
    await deleteRepoMaterial(id);
    if (this.db) {
      try {
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (error) {
        console.error('[Materials] Could not delete custom material', error);
      }
    }
    this.custom = this.custom.filter((material) => material.id !== id);
    this.bump(id);
  }

  /**
   * Texture for one custom map slot, loaded lazily from its Blob.
   *
   * World textures decode at the map's full source resolution; `preview`
   * decodes a capped copy used only by the material ball, so browsing a
   * library of 4K map sets never uploads 4K bitmaps for every thumbnail.
   */
  mapTexture(material, slot, srgb, { preview = false } = {}) {
    const map = material.maps?.[slot];
    if (!map?.blob) return null;
    const token = `${preview ? 'preview:' : ''}${material.id}:${slot}:${map.token ?? map.name}`;
    if (!this.blobTextures.has(token)) {
      const texture = blankTexture(srgb);
      const entry = { texture, ready: false, promise: null };
      entry.promise = decodeImage(map.blob, { maxSize: preview ? PREVIEW_TEXTURE_SIZE : 0 })
        .then((image) => {
          if (!image) throw new Error('the image could not be decoded');
          texture.image = image;
          prepareTexture(texture, { srgb });
          entry.ready = true;
          // Preview textures are not on any part, so nothing needs reapplying.
          if (!preview) this.emit({ type: 'texture', id: material.id });
          return texture;
        })
        .catch((error) => {
          console.warn(`[Materials] Could not decode map "${map.name}"`, error);
          return texture;
        });
      this.blobTextures.set(token, entry);
    }
    return this.blobTextures.get(token);
  }

  /**
   * Resolves the four map slots for a variant. A custom variant falls back to
   * its BaseMaterial pattern for any slot it does not override.
   */
  materialInputs(entry, builtIn, base, { preview = false, waits = null } = {}) {
    const pattern = builtinPattern(base.pattern);
    let map = pattern?.map ?? null;
    let normalMap = pattern?.normalMap ?? null;
    let roughnessMap = null;
    let metalnessMap = null;

    if (!builtIn) {
      const pick = (slot, srgb) => {
        const record = this.mapTexture(entry, slot, srgb, { preview });
        if (!record) return null;
        if (waits && record.promise) waits.push(record.promise);
        return record.texture;
      };
      map = pick('color', true) ?? map;
      normalMap = pick('normal', false) ?? normalMap;
      roughnessMap = pick('roughness', false);
      metalnessMap = pick('metalness', false);
    }

    return { map, normalMap, roughnessMap, metalnessMap };
  }

  /**
   * Resolves a material id into everything the renderer needs. Maps may still
   * be placeholder textures; `ready(id)` waits for their decode.
   */
  renderFor(id) {
    const key = `${id ?? 'Plastic'}`;
    if (this.renderCache.has(key)) return this.renderCache.get(key);
    const entry = this.get(id) ?? BUILTIN_MAP.get('Plastic');
    const builtIn = !this.isCustom(entry.id);
    const base = builtIn ? entry : (BUILTIN_MAP.get(entry.baseMaterial) ?? BUILTIN_MAP.get('Plastic'));
    const { map, normalMap, roughnessMap, metalnessMap } = this.materialInputs(entry, builtIn, base);

    const render = {
      id,
      name: entry.name,
      map,
      normalMap,
      roughnessMap,
      metalnessMap,
      roughness: base.roughness ?? 0.7,
      roughness2022: base.roughness2022 ?? base.roughness ?? 0.7,
      metalness: base.metalness ?? 0,
      metalness2022: base.metalness2022 ?? base.metalness ?? 0,
      emissive: base.emissive ?? 0,
      opacity: base.opacity ?? 1,
      baseColor: base.color ?? null,
      studsPerTileU: builtIn ? 3 : Number(entry.studsPerTileU) || 3,
      studsPerTileV: builtIn ? 3 : Number(entry.studsPerTileV) || 3,
      hasMaps: Boolean(builtIn ? base.pattern : (entry.maps?.color?.blob || base.pattern)),
      custom: !builtIn,
      baseMaterial: base.name,
      tint: entry.tint ?? null,
      textureVersion: this.revision(id),
    };
    this.renderCache.set(key, render);
    return render;
  }

  /** Resolves once every bitmap of a custom variant is decoded. */
  ready(id, { preview = false } = {}) {
    const entry = this.get(id);
    if (!entry || !this.isCustom(entry.id)) return Promise.resolve();
    const waits = [];
    for (const slot of ['color', 'normal', 'roughness', 'metalness']) {
      const texture = this.mapTexture(entry, slot, slot === 'color', { preview });
      if (texture?.promise) waits.push(texture.promise);
    }
    return Promise.all(waits);
  }

  /**
   * The MeshStandardMaterial used by the Material Manager preview.
   *
   * It uses preview-sized copies of the maps: the ball is a few dozen pixels
   * on screen, so a 4K decode would only cost memory and upload time.
   */
  async previewMaterial(id) {
    const entry = this.get(id) ?? BUILTIN_MAP.get('Plastic');
    const builtIn = !this.isCustom(entry.id);
    const base = builtIn ? entry : (BUILTIN_MAP.get(entry.baseMaterial) ?? BUILTIN_MAP.get('Plastic'));
    const waits = [];
    const inputs = this.materialInputs(entry, builtIn, base, { preview: true, waits });
    await Promise.all(waits);

    const material = new THREE.MeshStandardMaterial({
      color: base.color ? new THREE.Color(base.color) : 0xffffff,
      roughness: base.roughness ?? 0.7,
      metalness: base.metalness ?? 0,
      map: inputs.map,
      normalMap: inputs.normalMap,
      roughnessMap: inputs.roughnessMap,
      metalnessMap: inputs.metalnessMap,
      transparent: (base.opacity ?? 1) < 1,
      opacity: base.opacity ?? 1,
      side: THREE.FrontSide,
    });
    if (base.emissive) {
      material.emissive = new THREE.Color(base.color ?? '#ffffff');
      material.emissiveIntensity = base.emissive;
    }
    if (inputs.normalMap) material.normalScale = new THREE.Vector2(1, 1);
    return material;
  }
}

/* ------------------------------------------------------------------ */
/* Importing Roblox-style map sets                                    */
/* ------------------------------------------------------------------ */

const MAP_SUFFIXES = [
  { slot: 'color', tests: ['colormap', 'color', 'colour', 'albedo', 'basecolor', 'diffuse', 'diff', 'base_color'] },
  { slot: 'normal', tests: ['normalmap', 'normal', 'nrm', 'norm', 'bump'] },
  { slot: 'roughness', tests: ['roughnessmap', 'roughness', 'rough', 'rgh'] },
  { slot: 'metalness', tests: ['metalnessmap', 'metalness', 'metallic', 'metal'] },
];

function stripExtension(name) {
  return name.replace(/\.[^.]+$/, '');
}

function mapSlot(name) {
  const lower = stripExtension(name).toLowerCase();
  const cleaned = lower.replace(/[_\- ]?(map|texture|tex)$/i, '').replace(/[_\- ]+$/, '');
  for (const { slot, tests } of MAP_SUFFIXES) {
    if (tests.some((test) => cleaned === test || cleaned.endsWith(`_${test}`) || cleaned.endsWith(`-${test}`) || cleaned.endsWith(` ${test}`))) {
      return slot;
    }
  }
  return null;
}

function variantNameFromFile(name) {
  const base = stripExtension(name);
  const lower = base.toLowerCase();
  for (const { tests } of MAP_SUFFIXES) {
    for (const test of tests) {
      const patterns = [`_${test}`, `-${test}`, ` ${test}`, `.${test}`, `(${test})`];
      for (const pattern of patterns) {
        if (lower.endsWith(pattern)) return base.slice(0, base.length - pattern.length).replace(/[_\- ]+$/, '');
      }
    }
  }
  return base.replace(/[_\- ]+$/, '');
}

export function guessBaseMaterial(name) {
  const needle = String(name).toLowerCase().replace(/[^a-z]/g, '');
  if (!needle) return 'Plastic';
  let best = null;
  for (const material of BUILTIN_MATERIALS) {
    const candidate = material.name.toLowerCase();
    if (candidate === needle) return material.name;
    if (needle.includes(candidate) || candidate.includes(needle)) {
      if (!best || candidate.length > best.length) best = material.name;
    }
  }
  return best ?? 'Plastic';
}

function importPath(file) {
  return String(file.webkitRelativePath || file.name).replace(/\\/g, '/').replace(/^\.\//, '');
}

function normaliseImportPath(path) {
  const stack = [];
  for (const part of String(path).replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/').toLowerCase();
}

/** Resolve an MTL texture path against the MTL folder, tolerating case differences. */
function findTextureFile(path, mtlPath, fileByPath, fileByName) {
  const clean = String(path ?? '').replace(/^['"]|['"]$/g, '').replace(/\\/g, '/');
  const directory = mtlPath.includes('/') ? mtlPath.slice(0, mtlPath.lastIndexOf('/') + 1) : '';
  for (const candidate of [normaliseImportPath(directory + clean), normaliseImportPath(clean)]) {
    if (fileByPath.has(candidate)) return fileByPath.get(candidate);
  }
  return fileByName.get(clean.split('/').pop().toLowerCase()) ?? null;
}

/** MTL map commands may contain options before the actual texture filename. */
function mtlTexturePath(value) {
  const tokens = value.match(/"(?:[^"]+)"|'(?:[^']+)'|\S+/g) ?? [];
  let index = 0;
  const optionArgs = { '-blendu': 1, '-blendv': 1, '-boost': 1, '-mm': 2, '-o': 3, '-s': 3, '-t': 3, '-texres': 1, '-clamp': 1, '-bm': 1, '-imfchan': 1, '-type': 1 };
  while (index < tokens.length && tokens[index].startsWith('-')) {
    const option = tokens[index].toLowerCase();
    index += 1;
    const count = optionArgs[option];
    if (count == null) continue;
    let consumed = 0;
    while (consumed < count && index < tokens.length && !tokens[index].startsWith('-')) {
      if (['-o', '-s', '-t'].includes(option) && !Number.isFinite(Number(tokens[index]))) break;
      index += 1;
      consumed += 1;
    }
  }
  return tokens.slice(index).join(' ').replace(/^['"]|['"]$/g, '');
}

/**
 * Imports loose Roblox texture maps and Wavefront OBJ/MTL export bundles.
 * MTL newmtl names become MaterialVariants; map_Kd/map_Bump/map_Pr/map_Pm
 * map to colour/normal/roughness/metalness. Environment maps are not mistaken
 * for colour maps because they need a separate Three.js environment pipeline.
 */
export async function groupMaterialFiles(files) {
  const groups = new Map();
  const fileByPath = new Map();
  const fileByName = new Map();
  const assignedFiles = new WeakSet();
  for (const file of files) {
    const path = importPath(file);
    fileByPath.set(normaliseImportPath(path), file);
    fileByName.set(file.name.toLowerCase(), file);
  }

  const getGroup = (name) => {
    const cleanName = String(name || 'Material').trim() || 'Material';
    const key = cleanName.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: cleanName, baseMaterial: guessBaseMaterial(cleanName), maps: {} });
    return groups.get(key);
  };
  const assign = (group, slot, file) => {
    if (!group || !slot || !file || group.maps[slot]) return;
    assignedFiles.add(file);
    group.maps[slot] = {
      blob: file,
      name: file.name,
      token: `${file.name}:${file.size}:${file.lastModified}`,
    };
  };

  // Prefer MTL definitions because they explicitly associate image files with materials.
  for (const mtl of files.filter((file) => /\.mtl$/i.test(file.name))) {
    let source;
    try { source = await mtl.text(); } catch { continue; }
    const mtlPath = importPath(mtl);
    let current = null;
    for (const rawLine of source.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = line.match(/^(newmtl|map_Kd|map_Ka|map_Bump|bump|norm|map_Pr|map_Pm|map_refl)\s+(.+)$/i);
      if (!match) continue;
      const command = match[1].toLowerCase();
      const value = match[2].trim();
      if (command === 'newmtl') {
        current = getGroup(value);
        continue;
      }
      if (!current) continue;
      let slot = null;
      if (command === 'map_kd') slot = 'color';
      else if (command === 'map_bump' || command === 'bump' || command === 'norm') slot = 'normal';
      else if (command === 'map_pr') slot = 'roughness';
      else if (command === 'map_pm') slot = 'metalness';
      if (slot) assign(current, slot, findTextureFile(mtlTexturePath(value), mtlPath, fileByPath, fileByName));
    }
  }

  // Also recognise common Roblox/Blender filename suffixes, including *_diff.
  for (const file of files) {
    if (assignedFiles.has(file)) continue;
    if (!file.type?.startsWith('image/') && !/\.(png|jpe?g|webp)$/i.test(file.name)) continue;
    const relative = importPath(file);
    const parts = relative.split('/');
    const folder = parts.length > 1 ? parts[parts.length - 2] : '';
    const slot = mapSlot(file.name);
    if (!slot) continue;
    let name = variantNameFromFile(file.name);
    if (!name || /^(color|colour|albedo|basecolor|diffuse|diff|normal|nrm|roughness|rough|metalness|metallic)$/i.test(name)) {
      name = folder || 'Material';
    }
    assign(getGroup(name), slot, file);
  }

  return [...groups.values()].filter((group) => Object.keys(group.maps).length > 0);
}
