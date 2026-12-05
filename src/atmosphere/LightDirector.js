import * as THREE from 'three';
import { lightBaseIntensity } from '../world/lights.js';
import { LightFlicker } from './LightFlicker.js';
import { createLightVisuals, disposeLightVisuals, updateLightVisuals } from './LightGlow.js';

/**
 * LIGHT DIRECTOR
 *
 * Runs the placed lights during play:
 *   - flicker presets per light (config.flicker) and rare ambient "burst" events,
 *   - a shadow budget: only the nearest few lights of each type cast shadows, the
 *     count of shadow casters stays constant so Three.js never recompiles shaders,
 *   - glow sprites and spot shafts (see LightGlow.js),
 *   - a list of the nearest lights for the dust shader.
 *
 * Lights are never hidden or removed: output drops to zero intensity instead, which
 * keeps the shader light count stable.
 */

/** Shadow-casting placed lights allowed per quality tier, by light type. */
export const SHADOW_BUDGET = Object.freeze({
  low: { point: 0, spot: 0 },
  medium: { point: 1, spot: 1 },
  high: { point: 2, spot: 2 },
});

/** How often (s) the shadow casters are re-picked, and the stickiness of the current ones. */
const BUDGET_INTERVAL = 0.5;
const INCUMBENT_BONUS = 0.8;
/** Ambient light-flicker burst every N seconds (random in range), near the player. */
const BURST_INTERVAL = [22, 55];
const BURST_RADIUS = 28;
/** Lights beyond this distance skip glow/shaft work. */
const VISUAL_RANGE = 45;
/** Nearest lights shared with the dust shader. */
export const DUST_LIGHTS = 6;

export class LightDirector {
  /**
   * @param {object} options
   * @param {THREE.Scene} options.scene
   * @param {Array} options.placements  the live placement array
   * @param {(light: object) => void} [options.onBurst]  called when a burst starts
   */
  constructor({ scene, placements, onBurst }) {
    this.scene = scene;
    this.placements = placements;
    this.onBurst = onBurst;
    this.entries = [];
    this.signature = '';
    this.active = false;
    this.time = 0;
    this.budgetTimer = 0;
    this.budget = SHADOW_BUDGET.medium;
    this.burstTimer = BURST_INTERVAL[0];
    this.nearest = [];
    this.worldPosition = new THREE.Vector3();
  }

  /** Rebuilds the registry when the set of placed lights changed. */
  sync() {
    const lights = this.placements.filter((placement) => placement.isLight && placement.root?.userData.lightState?.light);
    const signature = lights.map((placement) => `${placement.id}:${placement.light?.type}:${placement.light?.range}:${placement.light?.angle}`).join('|');
    if (signature === this.signature) return;
    this.signature = signature;
    this.clear();
    for (const placement of lights) {
      const state = placement.root.userData.lightState;
      const config = state.config;
      const visuals = createLightVisuals(config, state.light);
      placement.root.add(visuals.group);
      this.entries.push({
        placement,
        state,
        light: state.light,
        visuals,
        flicker: new LightFlicker(config.flicker),
        factor: 1,
        distance: Infinity,
        casting: false,
      });
    }
  }

  clear() {
    for (const entry of this.entries) disposeLightVisuals(entry.visuals);
    this.entries.length = 0;
  }

  /** Quality tier for the shadow budget. */
  setQuality(quality) {
    this.budget = SHADOW_BUDGET[quality] ?? SHADOW_BUDGET.medium;
    this.budgetTimer = 0;
  }

  /**
   * Play starts: take over shadows and build the visuals. Stop: hand every light back
   * to the editor and remove the visuals, so edit mode never sees them.
   */
  setActive(active) {
    this.active = active;
    if (active) {
      this.sync();
    } else {
      for (const entry of this.entries) this.restore(entry);
      this.clear();
      this.signature = '';
    }
    this.budgetTimer = 0;
  }

  /** Back to the editor's own values for one light. */
  restore(entry) {
    const config = entry.state.config;
    entry.light.castShadow = config.shadows;
    entry.light.intensity = lightBaseIntensity(config);
    entry.casting = false;
  }

  update(dt, playerPosition, fear = 0) {
    if (!this.active) return;
    this.time += dt;
    this.sync();

    this.burstTimer -= dt;
    if (this.burstTimer <= 0) {
      this.burstTimer = BURST_INTERVAL[0] + Math.random() * (BURST_INTERVAL[1] - BURST_INTERVAL[0]);
      this.triggerBurst(playerPosition);
    }

    for (const entry of this.entries) {
      const { light, state, visuals } = entry;
      const config = state.config;
      entry.placement.root.getWorldPosition(this.worldPosition);
      entry.distance = this.worldPosition.distanceTo(playerPosition);
      const enabled = config.enabled && light.visible;
      visuals.group.visible = enabled && entry.distance < VISUAL_RANGE;
      if (!enabled) continue;
      entry.factor = entry.flicker.value(this.time, dt, fear);
      light.intensity = lightBaseIntensity(config) * entry.factor;
      if (visuals.group.visible) updateLightVisuals(visuals, config, entry.factor, this.time, entry.distance);
    }

    this.budgetTimer -= dt;
    if (this.budgetTimer <= 0) {
      this.budgetTimer = BUDGET_INTERVAL;
      this.assignShadows();
      this.pickNearest();
    }
  }

  /** Flickers one random light near the player for a moment (ambient event). */
  triggerBurst(playerPosition) {
    const candidates = this.entries.filter((entry) => entry.state.config.enabled && entry.distance < BURST_RADIUS);
    if (!candidates.length) return;
    const entry = candidates[Math.floor(Math.random() * candidates.length)];
    entry.flicker.startBurst(0.5 + Math.random() * 1.2);
    this.onBurst?.(entry, playerPosition);
  }

  /**
   * Gives the nearest lights of each type the shadow slots. The number of casters per
   * type is constant (min of budget and light count), so only the choice moves.
   */
  assignShadows() {
    for (const type of ['point', 'spot']) {
      const lights = this.entries.filter((entry) => entry.state.config.type === type && entry.state.config.enabled);
      const slots = Math.min(this.budget[type], lights.length);
      const score = (entry) => entry.distance
        * (entry.casting ? INCUMBENT_BONUS : 1)
        * (entry.state.config.shadows ? 0.6 : 1);
      lights.sort((a, b) => score(a) - score(b));
      lights.forEach((entry, index) => {
        const cast = index < slots;
        entry.casting = cast;
        if (entry.light.castShadow !== cast) entry.light.castShadow = cast;
      });
    }
  }

  /** Refreshes the brightest nearby lights for the dust shader. */
  pickNearest() {
    this.nearest = this.entries
      .filter((entry) => entry.state.config.enabled && entry.distance < 40)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, DUST_LIGHTS);
  }

  dispose() {
    for (const entry of this.entries) this.restore(entry);
    this.clear();
  }
}
