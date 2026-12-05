import { settings, onSettingsChange } from './settings.js';

/**
 * DOM-only display settings: the FPS counter and the brightness filter.
 * Neither needs the renderer, so they live apart from the game loop.
 */

let fpsElement = null;
let fpsFrame = 0;

function setFpsVisible(visible) {
  if (!visible) {
    cancelAnimationFrame(fpsFrame);
    fpsFrame = 0;
    fpsElement?.remove();
    fpsElement = null;
    return;
  }
  if (fpsElement) return;
  fpsElement = document.createElement('div');
  fpsElement.className = 'fps-counter';
  fpsElement.setAttribute('aria-hidden', 'true');
  document.body.append(fpsElement);

  let frames = 0;
  let windowStart = performance.now();
  const tick = (now) => {
    frames += 1;
    if (now - windowStart >= 500) {
      const fps = Math.round((frames * 1000) / (now - windowStart));
      fpsElement.textContent = `${fps} FPS`;
      frames = 0;
      windowStart = now;
    }
    fpsFrame = requestAnimationFrame(tick);
  };
  fpsFrame = requestAnimationFrame(tick);
}

/** Brightness is a CSS filter on the game view; only switched on when it is not 1. */
function setBrightness(value) {
  document.documentElement.style.setProperty('--game-brightness', String(value));
  document.body.classList.toggle('custom-brightness', Math.abs(value - 1) > 0.001);
}

/** Applies the stored display settings and keeps them in sync. Call once at startup. */
export function initDisplayEffects() {
  setFpsVisible(settings.get('showFps'));
  setBrightness(settings.get('brightness'));
  return onSettingsChange((key, value) => {
    if (key === 'showFps') setFpsVisible(value);
    else if (key === 'brightness') setBrightness(value);
  });
}
