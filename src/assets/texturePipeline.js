import * as THREE from 'three';
import { settings, onSettingsChange } from '../settings/settings.js';

/**
 * TEXTURE PIPELINE
 *
 * One place that owns every runtime texture decision, so imported maps keep
 * their source quality and are filtered correctly:
 *
 *  - decode: the original Blob is decoded at full resolution (4K stays 4K).
 *    Only a GPU that cannot hold the image, or an explicitly smaller preview,
 *    ever resamples it, and then it uses high-quality filtering.
 *  - colour space: colour maps are sRGB, data maps (normal / roughness /
 *    metalness) are linear. No map is uploaded with the wrong transfer curve.
 *  - filters: mipmaps on, trilinear minification, linear magnification.
 *  - anisotropy: raised to whatever the renderer supports (usually 16), which
 *    is the main reason an angled wall or floor looked blurred at 4.
 *
 * Preview work (the material ball and its list thumbnails) asks for a capped
 * size so browsing a library of 4K map sets does not upload 4K bitmaps.
 */

const DEFAULT_ANISOTROPY = 4;
const DEFAULT_MAX_TEXTURE_SIZE = 8192;

export const PREVIEW_TEXTURE_SIZE = 512;

const quality = {
  anisotropy: DEFAULT_ANISOTROPY,
  maxTextureSize: DEFAULT_MAX_TEXTURE_SIZE,
};

const imageSizes = new WeakMap();

/** Anisotropic filtering budget per graphicsQuality (capped by the GPU limit). */
const QUALITY_ANISOTROPY = { low: 2, medium: 4, high: Infinity };
const tunedTextures = new Set();
let anisotropySubscribed = false;

function currentAnisotropy(name = settings.get('graphicsQuality')) {
  const cap = QUALITY_ANISOTROPY[name] ?? Infinity;
  return Math.max(1, Math.min(cap, quality.anisotropy));
}

/**
 * Raises the anisotropy of every texture on an imported model (OBJ/GLB loaders
 * leave it at 1, which smears textures on angled shelves and floors) and keeps
 * it in step with the graphics-quality setting.
 */
export function tuneModelTextures(root) {
  root.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap']) {
        const texture = material?.[key];
        if (!texture || tunedTextures.has(texture)) continue;
        tunedTextures.add(texture);
        texture.anisotropy = currentAnisotropy();
      }
    }
  });
  subscribeToQuality();
}

function subscribeToQuality() {
  if (anisotropySubscribed) return;
  anisotropySubscribed = true;
  onSettingsChange((key, value) => {
    if (key !== 'graphicsQuality') return;
    const anisotropy = currentAnisotropy(value);
    for (const texture of tunedTextures) {
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
    }
  });
}

/** Reads the real GPU limits once a renderer exists (see Game.init). */
export function configureTextureQuality(renderer) {
  const capabilities = renderer?.capabilities;
  if (!capabilities) return getTextureQuality();
  const anisotropy = Number(capabilities.getMaxAnisotropy?.() ?? 0);
  if (anisotropy > 0) quality.anisotropy = anisotropy;
  const maxSize = Number(capabilities.maxTextureSize);
  if (maxSize > 0) quality.maxTextureSize = maxSize;
  return getTextureQuality();
}

export function getTextureQuality() {
  return { ...quality };
}

/**
 * Applies the shared wrap / colour-space / filter policy to a texture.
 * Call again after replacing `texture.image` with a decoded bitmap.
 */
export function prepareTexture(texture, { srgb = true, anisotropy } = {}) {
  const limit = currentAnisotropy();
  const requested = Number(anisotropy);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = Number.isFinite(requested) && requested > 0
    ? Math.max(1, Math.min(requested, limit))
    : limit;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function resizedSize(width, height, limit) {
  if (!limit || !Number.isFinite(limit) || (width <= limit && height <= limit)) return null;
  const ratio = Math.min(limit / width, limit / height);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

function drawToCanvas(bitmap, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

/**
 * Decodes a Blob to an ImageBitmap, resampling only when it exceeds the GPU
 * texture limit or an explicit `maxSize` (previews). Returns null for empty
 * input so callers can keep their placeholder texture.
 */
export async function decodeImage(blob, { maxSize = 0 } = {}) {
  if (!blob) return null;
  const bitmap = await createImageBitmap(blob);
  const limit = Math.min(
    maxSize > 0 ? maxSize : Infinity,
    quality.maxTextureSize > 0 ? quality.maxTextureSize : Infinity,
  );
  const target = resizedSize(bitmap.width, bitmap.height, limit);
  if (!target) return bitmap;
  try {
    const resized = await createImageBitmap(bitmap, {
      resizeWidth: target.width,
      resizeHeight: target.height,
      resizeQuality: 'high',
    });
    bitmap.close?.();
    return resized;
  } catch (error) {
    const canvas = drawToCanvas(bitmap, target.width, target.height);
    bitmap.close?.();
    return canvas;
  }
}

/** A fully prepared standalone texture (decals, image props). */
export async function createTextureFromBlob(blob, { srgb = true, maxSize = 0 } = {}) {
  const image = await decodeImage(blob, { maxSize });
  if (!image) return null;
  return prepareTexture(new THREE.Texture(image), { srgb });
}

/** Source resolution of a Blob; cached per Blob, used by the Material Manager. */
export async function measureImage(blob) {
  if (!blob) return null;
  const cached = imageSizes.get(blob);
  if (cached) return cached;
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close?.();
    imageSizes.set(blob, size);
    return size;
  } catch {
    return null;
  }
}
