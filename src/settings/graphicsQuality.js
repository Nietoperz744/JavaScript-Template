import { settings, onSettingsChange } from './settings.js';

/**
 * Per-quality render budget. `maxPixelRatio` is applied here; `shadowMapSize`
 * is exposed for the lighting code (changing it needs the lights to rebuild).
 */
export const QUALITY_PROFILES = Object.freeze({
  low: Object.freeze({ maxPixelRatio: 1, shadowMapSize: 1024 }),
  medium: Object.freeze({ maxPixelRatio: 1.5, shadowMapSize: 2048 }),
  high: Object.freeze({ maxPixelRatio: 2, shadowMapSize: 4096 }),
});

/** Profile for a quality name; unknown names fall back to 'high'. */
export function getQualityProfile(quality = settings.get('graphicsQuality')) {
  return QUALITY_PROFILES[quality] ?? QUALITY_PROFILES.high;
}

/** Device pixel ratio capped by the quality profile. */
export function getPixelRatio(quality = settings.get('graphicsQuality')) {
  return Math.min(window.devicePixelRatio || 1, getQualityProfile(quality).maxPixelRatio);
}

/** Applies the quality's pixel ratio to a WebGLRenderer (also resizes its canvas). */
export function applyGraphicsQuality(renderer, quality = settings.get('graphicsQuality')) {
  renderer.setPixelRatio(getPixelRatio(quality));
}

/**
 * Applies the current quality now and again whenever the setting changes.
 * `onChange(quality)` runs after each change so callers can resize composers.
 * Returns an unsubscribe function.
 */
export function bindGraphicsQuality(renderer, onChange) {
  applyGraphicsQuality(renderer);
  return onSettingsChange((key, value) => {
    if (key !== 'graphicsQuality') return;
    applyGraphicsQuality(renderer, value);
    onChange?.(value);
  });
}
