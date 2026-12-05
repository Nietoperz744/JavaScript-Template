/**
 * GAME SETTINGS STORE
 *
 * One small, typed, persisted key/value store shared by every system.
 *
 * API
 *   import { settings, onSettingsChange, resetSettings } from '../settings/settings.js';
 *
 *   settings.get('masterVolume')            -> current (validated) value
 *   settings.set('fov', 90)                 -> clamps/validates, persists, notifies; returns the stored value
 *   settings.getAll()                       -> shallow copy of every value
 *   const off = onSettingsChange((key, value, all) => { ... });  // fires only when a value really changed
 *   off();                                  // unsubscribe
 *   resetSettings()                         -> back to defaults (notifies once per changed key)
 *
 * Keys (default, range)
 *   masterVolume 1, musicVolume 0.8, sfxVolume 1       0..1
 *   mouseSensitivity 1 (multiplier 0.1..3), invertY false
 *   fov 75 (degrees 50..110)
 *   brightness 1 (0.6..1.6, applied as a CSS filter on the canvas)
 *   graphicsQuality 'high' ('low' | 'medium' | 'high')
 *   bloom true, ssao true, filmGrain true, vignette true   -> read by the post-processing pipeline
 *   showFps false
 *
 * Persistence is localStorage ("game-settings-v1"); a missing/blocked storage or a
 * corrupt blob silently falls back to defaults. Unknown stored keys are dropped.
 */

const STORAGE_KEY = 'game-settings-v1';

/** @type {Record<string, {type:'number'|'boolean'|'enum', default:any, min?:number, max?:number, step?:number, options?:string[]}>} */
export const SETTINGS_SCHEMA = Object.freeze({
  masterVolume: { type: 'number', default: 1, min: 0, max: 1, step: 0.01 },
  musicVolume: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01 },
  sfxVolume: { type: 'number', default: 1, min: 0, max: 1, step: 0.01 },
  mouseSensitivity: { type: 'number', default: 1, min: 0.1, max: 3, step: 0.05 },
  invertY: { type: 'boolean', default: false },
  fov: { type: 'number', default: 75, min: 50, max: 110, step: 1 },
  brightness: { type: 'number', default: 1, min: 0.6, max: 1.6, step: 0.01 },
  graphicsQuality: { type: 'enum', default: 'high', options: ['low', 'medium', 'high'] },
  bloom: { type: 'boolean', default: true },
  ssao: { type: 'boolean', default: true },
  filmGrain: { type: 'boolean', default: true },
  vignette: { type: 'boolean', default: true },
  showFps: { type: 'boolean', default: false },
});

/** Returns a valid value for `key` (clamped / coerced), or the default when `raw` is unusable. */
function sanitize(key, raw) {
  const spec = SETTINGS_SCHEMA[key];
  if (spec.type === 'boolean') return typeof raw === 'boolean' ? raw : spec.default;
  if (spec.type === 'enum') return spec.options.includes(raw) ? raw : spec.default;
  const number = typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(number)) return spec.default;
  const clamped = Math.min(spec.max, Math.max(spec.min, number));
  if (!spec.step) return clamped;
  // Snap to the step grid and drop float noise (0.30000000000000004).
  const snapped = spec.min + Math.round((clamped - spec.min) / spec.step) * spec.step;
  return Number(Math.min(spec.max, snapped).toFixed(4));
}

function defaults() {
  return Object.fromEntries(Object.entries(SETTINGS_SCHEMA).map(([key, spec]) => [key, spec.default]));
}

function load() {
  const values = defaults();
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored && typeof stored === 'object') {
      for (const key of Object.keys(values)) {
        if (key in stored) values[key] = sanitize(key, stored[key]);
      }
    }
  } catch {
    // Storage blocked or blob corrupt: run on defaults.
  }
  return values;
}

const values = load();
const listeners = new Set();

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
  } catch {
    // Private mode / quota: settings still work for this session.
  }
}

function notify(key) {
  for (const listener of [...listeners]) {
    try {
      listener(key, values[key], values);
    } catch (error) {
      console.error('[Settings] listener failed', error);
    }
  }
}

export const settings = {
  /** Current value for `key`; unknown keys return undefined. */
  get(key) {
    return values[key];
  },

  /** Validates, stores and broadcasts a value. Returns the value actually stored. */
  set(key, value) {
    if (!(key in SETTINGS_SCHEMA)) {
      console.warn(`[Settings] Unknown setting "${key}".`);
      return undefined;
    }
    const next = sanitize(key, value);
    if (next === values[key]) return next;
    values[key] = next;
    persist();
    notify(key);
    return next;
  },

  /** Shallow copy of all settings. */
  getAll() {
    return { ...values };
  },
};

/**
 * Subscribes to changes: `callback(key, value, allValues)`. Returns an unsubscribe function.
 * @param {(key: string, value: any, all: Record<string, any>) => void} callback
 */
export function onSettingsChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/** Restores every setting to its default (listeners fire once per key that changed). */
export function resetSettings() {
  const fresh = defaults();
  const changed = Object.keys(fresh).filter((key) => values[key] !== fresh[key]);
  Object.assign(values, fresh);
  persist();
  changed.forEach(notify);
}
