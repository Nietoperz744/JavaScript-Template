import * as THREE from 'three';
import { settings, onSettingsChange } from '../settings/settings.js';
import { Ambience } from './Ambience.js';
import { DustMotes } from './DustMotes.js';
import { Flashlight } from './Flashlight.js';
import { createBeam } from './LightGlow.js';
import { LightDirector } from './LightDirector.js';

/**
 * ATMOSPHERE DIRECTOR
 *
 * One object the Game ticks every frame. It owns the horror layer on top of the
 * world and switches it on in play mode and off in edit mode:
 *   - mood: dark fog / moonlight caps (createScene.js) and the post-processing pipeline,
 *   - fear level (monster proximity / chase) that drives the post grade and audio,
 *   - the player's flashlight (F), placed-light flicker + shadow budget, light shafts,
 *     drifting dust, and the procedural ambient soundscape.
 */

/** Distance (m) at which a monster starts to raise the fear level, and where it peaks. */
const FEAR_FAR = 24;
const FEAR_NEAR = 4;
/** Fear floor while any monster is actively chasing the player. */
const CHASE_FEAR = 0.55;

/** Half-size (m) of the moonlight shadow box that follows the player. */
const MOON_SHADOW_RADIUS = 28;

/** Per-tier lighting budget; the post-processing tiers live in render/PostProcessing.js. */
const TIER_LIGHTING = Object.freeze({
  low: { sunShadows: false, sunMap: 1024, flashlightShadows: false },
  medium: { sunShadows: true, sunMap: 1024, flashlightShadows: true },
  high: { sunShadows: true, sunMap: 2048, flashlightShadows: true },
});

export class Atmosphere {
  /**
   * @param {object} options
   * @param {object} options.sceneData     result of createScene()
   * @param {object} options.post          result of createPostProcessing()
   * @param {Array} options.placements     live placement array
   * @param {object} options.sounds        the SoundEngine
   * @param {object} options.player        the PlayerController (read-only: speed)
   * @param {() => object} options.getEditor   the WorldEditor (play state, lighting service)
   * @param {() => object|null} options.getMonsters  the MonsterSystem (read-only)
   */
  constructor({ sceneData, post, placements, sounds, player, getEditor, getMonsters }) {
    this.sceneData = sceneData;
    this.post = post;
    this.player = player;
    this.getEditor = getEditor;
    this.getMonsters = getMonsters;
    this.playing = null;
    this.fear = 0;
    this.camera = sceneData.camera;
    this.snap = new THREE.Vector3();

    const { scene, renderer } = sceneData;
    this.flashlight = new Flashlight({ scene, camera: this.camera });
    this.ambience = new Ambience(sounds);
    this.director = new LightDirector({
      scene,
      placements,
      onBurst: () => this.ambience.thud(0.35 + Math.random() * 0.4),
    });
    this.dust = new DustMotes({ scene, camera: this.camera, renderer });
    this.beam = createBeam({ length: 9, halfAngle: this.flashlight.light.angle * 0.9, color: 0xfff0d2 });
    this.beam.visible = false;
    scene.add(this.beam);
    this.up = new THREE.Vector3(0, -1, 0);

    this.onKeyDown = (event) => {
      if (event.code !== 'KeyF' || event.repeat || !this.playing) return;
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      this.ambience.click(this.flashlight.toggle());
    };
    window.addEventListener('keydown', this.onKeyDown);

    this.applyTier(settings.get('graphicsQuality'));
    this.unsubscribe = onSettingsChange((key, value) => {
      if (key === 'graphicsQuality') this.applyTier(value);
    });
  }

  /** Quality tier: moon / flashlight shadow resolution and the placed-light shadow budget. */
  applyTier(quality) {
    const tier = TIER_LIGHTING[quality] ?? TIER_LIGHTING.medium;
    const { sun, mood } = this.sceneData;
    mood.sunShadows = tier.sunShadows;
    if (sun.shadow.mapSize.x !== tier.sunMap) {
      sun.shadow.mapSize.set(tier.sunMap, tier.sunMap);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.flashlight.setShadows(tier.flashlightShadows);
    this.director.setQuality(quality);
    if (this.getEditor()) this.sceneData.shapeLighting();
  }

  /** Switches between the readable editor look and the dark play look. */
  setPlaying(playing) {
    if (playing === this.playing) return;
    this.playing = playing;
    const { sceneData, post } = this;
    sceneData.applyMood(playing ? 'play' : 'edit');
    post.setEnabled(playing);
    this.flashlight.setActive(playing);
    this.director.setActive(playing);
    this.dust.setVisible(playing);
    this.beam.visible = playing;
    this.ambience.setRunning(playing);
    const editor = this.getEditor();
    // Re-run the editor's lighting so the mood layer reshapes it (it hooks back in).
    const lighting = editor?.triggers?.currentLighting ?? editor?.serviceSettings?.lighting;
    if (lighting) editor.applyLightingSettings(lighting);
    else sceneData.shapeLighting();
  }

  /** 0..1 from how close and how hostile the nearest monster is (read-only). */
  computeFear() {
    const monsters = this.getMonsters();
    if (!monsters?.active || !monsters.entities?.size) return 0;
    let fear = 0;
    for (const entity of monsters.entities.values()) {
      const distance = entity.distance;
      if (!Number.isFinite(distance)) continue;
      const closeness = THREE.MathUtils.clamp((FEAR_FAR - distance) / (FEAR_FAR - FEAR_NEAR), 0, 1);
      const level = entity.state === 'chase' ? CHASE_FEAR + (1 - CHASE_FEAR) * closeness : closeness * closeness * 0.6;
      fear = Math.max(fear, level);
    }
    return fear;
  }

  /** Keeps the moonlight and its shadow box centred on the player. */
  followPlayer() {
    const { sun, mood } = this.sceneData;
    const step = (MOON_SHADOW_RADIUS * 2) / sun.shadow.mapSize.x;
    // Snap to shadow texels so the shadows do not shimmer while walking.
    this.snap.set(
      Math.round(this.camera.position.x / step) * step,
      0,
      Math.round(this.camera.position.z / step) * step,
    );
    sun.target.position.copy(this.snap);
    sun.position.copy(this.snap).add(mood.moonOffset);
  }

  update(delta) {
    const editor = this.getEditor();
    const playing = Boolean(editor?.playing);
    this.setPlaying(playing);
    this.fear = playing ? this.computeFear() : 0;
    this.post.setFear(this.fear);
    if (!playing) return;

    this.followPlayer();
    const level = this.flashlight.update(delta, { fear: this.fear, speed: this.player?.speed ?? 0 });
    this.director.update(delta, this.camera.position, this.fear);
    this.dust.update(delta, this.flashlight, this.director.nearest);
    this.updateBeam(level);
    this.ambience.update(delta, { fear: this.fear, pulse: this.post.pulse });
  }

  /** Faint visible shaft of the player's own torch beam. */
  updateBeam(level) {
    const { light, forward } = this.flashlight;
    this.beam.visible = level > 0.01;
    if (!this.beam.visible) return;
    this.beam.position.copy(light.position).addScaledVector(forward, 0.8);
    this.beam.quaternion.setFromUnitVectors(this.up, forward);
    const uniforms = this.beam.material.uniforms;
    uniforms.strength.value = 0.08 * level;
    uniforms.time.value += 0.016;
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    this.unsubscribe?.();
    this.flashlight.dispose();
    this.director.dispose();
    this.dust.dispose();
    this.ambience.dispose();
    this.sceneData.scene.remove(this.beam);
    this.beam.geometry.dispose();
    this.beam.material.dispose();
  }
}
