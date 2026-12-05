import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * SCENE + MOOD
 *
 * Builds the renderer, camera and the base lights, and owns the "mood": how dark and
 * foggy the world looks in play versus edit mode. The Lighting service of the editor
 * (sun, ambient, fog, sky, exposure) is still the author's data; `shapeLighting`
 * runs right after the editor applied it and, in play mode, clamps the result to a
 * horror level (moonlight, near-black ambient, dense exponential fog). Dark presets
 * (night, fog) stay as they are, bright ones (day) are pulled down to the caps below.
 */

/** Play-mode caps and looks. Tune the horror baseline here. */
export const PLAY_MOOD = Object.freeze({
  moonIntensityMax: 0.2,
  moonColor: '#7d97c9',
  /** Hemisphere (ambient) light: intensity cap and the near-black blue-green tint. */
  ambientIntensityMax: 0.8,
  ambientSky: '#38545f',
  ambientGround: '#04090a',
  /** Fog and sky are pulled to at most this luminance and tinted dark blue-green. */
  fogMaxLuminance: 0.012,
  fogTint: '#0b1519',
  exposureMax: 1.3,
  /** Exponential fog density multiplier on top of FOG_DENSITY_K / FogEnd. */
  fogDensityScale: 1,
  environmentIntensity: 0.05,
  groundColor: '#171a18',
});

/** Edit mode keeps the author's lighting readable. */
export const EDIT_MOOD = Object.freeze({
  fogDensityScale: 0.3,
  environmentIntensity: 0.35,
  /** Floor for the ambient light so a night preset is still workable in the editor. */
  ambientIntensityMin: 0.9,
  groundColor: '#657d63',
});

/** density = FOG_DENSITY_K / FogEnd, so the editor's FogEnd stays meaningful. */
const FOG_DENSITY_K = 3.4;

/**
 * Exponential-squared fog that still answers to `near` / `far` writes, because the
 * editor's Lighting service and the VALUE trigger set `fog.far` (the "FogEnd").
 */
export class HorrorFog extends THREE.FogExp2 {
  constructor(color, far = 90) {
    super(color, 0.04);
    this.near = 0;
    this.scale = 1;
    this.far = far;
  }

  get far() {
    return this._far;
  }

  set far(value) {
    this._far = Math.max(1, Number(value) || 1);
    this.refresh();
  }

  /** Recomputes the density from FogEnd and the current mood multiplier. */
  refresh() {
    this.density = (FOG_DENSITY_K / this._far) * this.scale;
  }
}

const tmpColor = new THREE.Color();

/** Pulls a colour down to at most `maxLuminance`, then blends it toward the tint. */
function darken(color, maxLuminance, tint) {
  const luminance = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  if (luminance > maxLuminance) color.multiplyScalar(maxLuminance / luminance);
  color.lerp(tmpColor.set(tint), 0.5);
  return color;
}

export function createScene(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PLAY_MOOD.fogTint);
  scene.fog = new HorrorFog(PLAY_MOOD.fogTint, 60);

  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 150);
  camera.position.set(0, 2, 5);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  container.appendChild(renderer.domElement);

  // A tiny procedural room, prefiltered once, gives every standard material a
  // believable specular response; the intensity keeps it a faint sheen.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose?.();
  pmrem.dispose();
  scene.environment = environment;
  scene.environmentIntensity = EDIT_MOOD.environmentIntensity;

  const hemisphere = new THREE.HemisphereLight(PLAY_MOOD.ambientSky, PLAY_MOOD.ambientGround, 0.2);
  scene.add(hemisphere);

  // Moonlight: very weak, soft shadows. Atmosphere re-centres it on the player.
  const sun = new THREE.DirectionalLight(PLAY_MOOD.moonColor, 0.15);
  sun.position.set(-12, 22, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -28;
  sun.shadow.camera.right = 28;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 3;
  scene.add(sun);
  scene.add(sun.target);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: EDIT_MOOD.groundColor, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(100, 100, 0x34483d, 0x50634f);
  grid.position.y = 0.012;
  grid.material.transparent = true;
  grid.material.opacity = 0.22;
  scene.add(grid);

  const mood = {
    mode: 'edit',
    /** Graphics tier can switch the moonlight's shadow off (checked by shapeLighting). */
    sunShadows: true,
    /** Last Lighting-service settings the editor applied (for re-shaping on mode change). */
    lastSettings: null,
    /** Sun direction relative to its target; the editor writes absolute positions. */
    moonOffset: new THREE.Vector3().copy(sun.position),
  };

  /**
   * Clamps the freshly applied editor lighting to the current mood. Call it right
   * after `WorldEditor.applyLightingSettings` (the editor hooks it up itself).
   */
  function shapeLighting(settings = mood.lastSettings) {
    mood.lastSettings = settings;
    const fog = scene.fog;
    if (mood.mode === 'play') {
      sun.intensity = Math.min(sun.intensity, PLAY_MOOD.moonIntensityMax);
      sun.color.lerp(tmpColor.set(PLAY_MOOD.moonColor), 0.7);
      hemisphere.color.lerp(tmpColor.set(PLAY_MOOD.ambientSky), 0.85);
      hemisphere.groundColor.lerp(tmpColor.set(PLAY_MOOD.ambientGround), 0.9);
      hemisphere.intensity = Math.min(hemisphere.intensity, PLAY_MOOD.ambientIntensityMax);
      renderer.toneMappingExposure = Math.min(renderer.toneMappingExposure, PLAY_MOOD.exposureMax);
      if (fog) {
        darken(fog.color, PLAY_MOOD.fogMaxLuminance, PLAY_MOOD.fogTint);
        fog.scale = PLAY_MOOD.fogDensityScale;
        fog.refresh?.();
      }
      darken(scene.background, PLAY_MOOD.fogMaxLuminance, PLAY_MOOD.fogTint);
    } else {
      hemisphere.intensity = Math.max(hemisphere.intensity, EDIT_MOOD.ambientIntensityMin);
      if (fog) {
        fog.scale = EDIT_MOOD.fogDensityScale;
        fog.refresh?.();
      }
    }
    // The editor positions the sun as if its target sat at the origin.
    mood.moonOffset.copy(sun.position);
    if (mood.mode === 'play' && !mood.sunShadows) sun.castShadow = false;
  }

  /**
   * Switches the look. Callers should re-apply the editor lighting right after
   * (`editor.applyLightingSettings(...)`), which flows back through `shapeLighting`.
   * @param {'edit'|'play'} mode
   */
  function applyMood(mode) {
    mood.mode = mode === 'play' ? 'play' : 'edit';
    const playing = mood.mode === 'play';
    grid.visible = !playing;
    scene.environmentIntensity = playing ? PLAY_MOOD.environmentIntensity : EDIT_MOOD.environmentIntensity;
    ground.material.color.set(playing ? PLAY_MOOD.groundColor : EDIT_MOOD.groundColor);
    if (scene.fog?.refresh) {
      scene.fog.scale = playing ? PLAY_MOOD.fogDensityScale : EDIT_MOOD.fogDensityScale;
      scene.fog.refresh();
    }
  }

  applyMood('edit');

  return { scene, camera, renderer, sun, hemisphere, ground, grid, mood, shapeLighting, applyMood };
}
