/**
 * LIGHT FLICKER PRESETS
 *
 * `LightFlicker.value(time, dt)` returns a brightness multiplier (about 0..1.15)
 * for one light. Presets (see LIGHT_FLICKERS in world/lights.js):
 *   none    steady
 *   subtle  barely-there wobble plus a rare tiny dip (default for every light)
 *   candle  smooth, slow, organic sway
 *   neon    steady hum that now and then fails in a stuttering burst
 *   buzz    fast electrical jitter
 *   broken  mostly dark with short flashes of life
 * A forced `burst` (ambient event) overrides any preset for a moment.
 */

const smooth = (t, seed) => 0.5
  + 0.3 * Math.sin(t * 1.7 + seed)
  + 0.2 * Math.sin(t * 2.9 + seed * 1.3)
  + 0.1 * Math.sin(t * 5.3 + seed * 0.7);

export class LightFlicker {
  constructor(preset = 'subtle', seed = Math.random() * 100) {
    this.preset = preset;
    this.seed = seed;
    /** Seconds left of a stutter burst (neon failing / ambient event). */
    this.burst = 0;
    this.nextEvent = 2 + Math.random() * 6;
    this.hold = 1;
    this.holdTimer = 0;
  }

  /** Starts a rapid stutter lasting `seconds`. */
  startBurst(seconds) {
    this.burst = Math.max(this.burst, seconds);
  }

  /**
   * @param {number} time  seconds, monotonic
   * @param {number} dt
   * @param {number} [fear] 0..1; scared players see lights misbehave more
   */
  value(time, dt, fear = 0) {
    let burstLevel = 1;
    if (this.burst > 0) {
      this.burst -= dt;
      this.holdTimer -= dt;
      if (this.holdTimer <= 0) {
        this.hold = Math.random() < 0.55 ? 0.04 + Math.random() * 0.2 : 0.7 + Math.random() * 0.5;
        this.holdTimer = 0.025 + Math.random() * 0.09;
      }
      burstLevel = this.hold;
      if (this.burst <= 0) burstLevel = 1;
    }
    const base = this.shape(time, dt, fear);
    return base * burstLevel;
  }

  shape(time, dt, fear) {
    const s = this.seed;
    switch (this.preset) {
      case 'none':
        return 1;
      case 'candle':
        return 0.82 + 0.28 * smooth(time * 2.2, s) * (0.8 + 0.4 * Math.sin(time * 9 + s) * Math.sin(time * 13.7 + s));
      case 'buzz':
        return 0.9 + 0.1 * Math.sin(time * 120 + s) + (Math.random() - 0.5) * 0.12;
      case 'neon': {
        this.nextEvent -= dt;
        if (this.nextEvent <= 0 && this.burst <= 0) {
          this.startBurst(0.25 + Math.random() * 0.9);
          this.nextEvent = 5 + Math.random() * 16 - fear * 4;
        }
        return 0.96 + 0.04 * Math.sin(time * 100 + s);
      }
      case 'broken': {
        this.nextEvent -= dt;
        if (this.nextEvent <= 0 && this.burst <= 0) {
          this.startBurst(0.2 + Math.random() * 0.7);
          this.nextEvent = 1.5 + Math.random() * 7;
        }
        return this.burst > 0 ? 1 : 0.06 + 0.04 * Math.sin(time * 3 + s);
      }
      case 'subtle':
      default: {
        this.nextEvent -= dt;
        if (this.nextEvent <= 0 && this.burst <= 0) {
          this.startBurst(0.05 + Math.random() * 0.12);
          this.nextEvent = 12 + Math.random() * 30 - fear * 8;
        }
        return 0.96 + 0.05 * smooth(time * 1.4, s) + (Math.random() - 0.5) * 0.015;
      }
    }
  }
}
