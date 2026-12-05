/**
 * PERFORMANCE OVERLAY
 *
 * Text-only readout toggled with F3: FPS, frame time, draw calls, triangles,
 * textures and geometries. It owns its own requestAnimationFrame loop and only
 * runs while visible, so it costs nothing when hidden.
 *
 * `renderer.info` resets on every `render()` call by default, which hides the
 * real per-frame cost once post-processing renders several passes. While the
 * overlay is open it switches `autoReset` off and resets the counters itself,
 * so the numbers describe the whole frame.
 */

const SAMPLE_MS = 500;

export class PerfOverlay {
  /**
   * @param {THREE.WebGLRenderer} renderer renderer whose `info` is sampled
   * @param {{ extra?: () => string }} [options] `extra` adds one more text line
   */
  constructor(renderer, { extra = null } = {}) {
    this.renderer = renderer;
    this.extra = extra;
    this.visible = false;
    this.frames = 0;
    this.lastFrame = 0;
    this.lastSample = 0;
    this.frameTimeSum = 0;
    this.worstFrame = 0;
    this.callsSum = 0;
    this.trianglesSum = 0;
    this.element = document.createElement('pre');
    this.element.setAttribute('aria-hidden', 'true');
    Object.assign(this.element.style, {
      position: 'fixed',
      top: '8px',
      left: '8px',
      margin: '0',
      padding: '6px 8px',
      font: '12px/1.35 ui-monospace, Consolas, monospace',
      color: '#b8ffb0',
      background: 'rgba(0, 0, 0, 0.62)',
      border: '1px solid rgba(184, 255, 176, 0.25)',
      pointerEvents: 'none',
      whiteSpace: 'pre',
      zIndex: '99999',
      display: 'none',
    });
    document.body.appendChild(this.element);
    this.onKeyDown = (event) => {
      if (event.code !== 'F3' || event.repeat) return;
      event.preventDefault();
      this.toggle();
    };
    window.addEventListener('keydown', this.onKeyDown);
    this.tick = this.tick.bind(this);
  }

  /** Shows or hides the overlay (no argument flips it). */
  toggle(force = !this.visible) {
    if (force === this.visible) return;
    this.visible = force;
    this.element.style.display = force ? 'block' : 'none';
    this.renderer.info.autoReset = !force;
    if (!force) return;
    this.renderer.info.reset();
    this.lastFrame = performance.now();
    this.lastSample = this.lastFrame;
    this.resetSamples();
    requestAnimationFrame(this.tick);
  }

  resetSamples() {
    this.frames = 0;
    this.frameTimeSum = 0;
    this.worstFrame = 0;
    this.callsSum = 0;
    this.trianglesSum = 0;
  }

  tick(now) {
    if (!this.visible) return;
    requestAnimationFrame(this.tick);
    const info = this.renderer.info;
    const delta = now - this.lastFrame;
    this.lastFrame = now;
    this.frames += 1;
    this.frameTimeSum += delta;
    this.worstFrame = Math.max(this.worstFrame, delta);
    this.callsSum += info.render.calls;
    this.trianglesSum += info.render.triangles;
    info.reset();
    if (now - this.lastSample < SAMPLE_MS) return;

    const ms = this.frameTimeSum / this.frames;
    const lines = [
      `${(1000 / ms).toFixed(0)} FPS  ${ms.toFixed(1)} ms (worst ${this.worstFrame.toFixed(0)})`,
      `draw calls ${Math.round(this.callsSum / this.frames)}`,
      `triangles  ${Math.round(this.trianglesSum / this.frames).toLocaleString()}`,
      `textures   ${info.memory.textures}  geometries ${info.memory.geometries}`,
    ];
    const extra = this.extra?.();
    if (extra) lines.push(extra);
    this.element.textContent = lines.join('\n');
    this.lastSample = now;
    this.resetSamples();
  }

  dispose() {
    this.toggle(false);
    window.removeEventListener('keydown', this.onKeyDown);
    this.element.remove();
  }
}
