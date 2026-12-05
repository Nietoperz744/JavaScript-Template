import {
  DepthTexture,
  HalfFloatType,
  NoBlending,
  ShaderMaterial,
  UniformsUtils,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AmbientOcclusionPass } from './AmbientOcclusionPass.js';
import { HorrorShader } from './HorrorShader.js';

/**
 * POST-PROCESSING PIPELINE
 *
 *   scene (MSAA, HDR, depth) -> depth-only AO -> bloom -> horror grade -> OutputPass
 *
 * The OutputPass is the only place that tone-maps and converts to sRGB (it reads
 * `renderer.toneMapping` / `toneMappingExposure`), so the renderer itself must keep
 * its tone mapping settings but never applies them while drawing into the HDR
 * targets. Every stage can be toggled and the tier presets below trade quality for
 * speed. Graphics settings (bloom, ssao, filmGrain, vignette, graphicsQuality) are
 * read live from `src/settings/settings.js` when that module exists.
 *
 * Usage:
 *   const post = createPostProcessing(renderer, scene, camera);
 *   post.setSize(width, height);          // after every renderer.setSize
 *   post.setFear(0.8);                    // 0..1, monster proximity / chase
 *   post.render(deltaSeconds);            // instead of renderer.render
 */

/** Tier presets. `renderScale` shrinks the internal resolution (output is upscaled). */
export const QUALITY_TIERS = Object.freeze({
  low: { renderScale: 0.8, msaa: 0, ao: false, aoSamples: 8, aoScale: 0.5, bloomScale: 0.25, bloomStrength: 0.5 },
  medium: { renderScale: 1, msaa: 2, ao: true, aoSamples: 8, aoScale: 0.5, bloomScale: 0.5, bloomStrength: 0.7 },
  high: { renderScale: 1, msaa: 4, ao: true, aoSamples: 14, aoScale: 0.75, bloomScale: 0.5, bloomStrength: 0.8 },
});

/** Look defaults; tweak here or pass `options` to createPostProcessing. */
export const DEFAULT_LOOK = Object.freeze({
  bloomThreshold: 0.9,
  bloomRadius: 0.55,
  aoRadius: 0.75,
  aoIntensity: 1.6,
  aoStrength: 0.9,
  vignette: 0.75,
  grain: 0.32,
  aberration: 0.0016,
  distortion: 0.035,
  vhs: 0.12,
  saturation: 0.82,
  contrast: 1.1,
  lift: 0.0025,
});

/** Fear envelope speeds (per second): rises quickly, fades slowly. */
const FEAR_ATTACK = 3;
const FEAR_RELEASE = 0.7;

/**
 * Resolve step that also scrubs the HDR image: one NaN or Infinity pixel (a bad
 * normal, a zero-roughness highlight) would otherwise be smeared over the whole
 * screen by the bloom blur, and values far above the cap (huge emissive props) would bloom into a white-out.
 */
const SCRUB_SHADER = {
  defines: { HIGHLIGHT_CAP: '8.0' },
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4( position.xy, 0.0, 1.0 );
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D( tDiffuse, vUv );
      if ( isnan( c.r + c.g + c.b ) || isinf( c.r + c.g + c.b ) ) c = vec4( 0.0, 0.0, 0.0, 1.0 );
      gl_FragColor = vec4( min( c.rgb, vec3( HIGHLIGHT_CAP ) ), 1.0 );
    }`,
};

/**
 * Renders the scene into an HDR multisampled target with a depth texture, then
 * resolves it into the composer's write buffer. Doing the MSAA here keeps the
 * composer's own ping-pong targets single-sampled (cheap fullscreen passes).
 */
class ScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.samples = 0;
    this.target = null;
    this.copyMaterial = new ShaderMaterial({
      defines: SCRUB_SHADER.defines,
      uniforms: UniformsUtils.clone(SCRUB_SHADER.uniforms),
      vertexShader: SCRUB_SHADER.vertexShader,
      fragmentShader: SCRUB_SHADER.fragmentShader,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.copyMaterial);
  }

  get depthTexture() {
    return this.target?.depthTexture ?? null;
  }

  setSamples(samples) {
    if (samples === this.samples) return;
    this.samples = samples;
    if (this.target) this.rebuild(this.target.width, this.target.height);
  }

  rebuild(width, height) {
    this.target?.depthTexture?.dispose();
    this.target?.dispose();
    this.target = new WebGLRenderTarget(width, height, {
      type: HalfFloatType,
      samples: this.samples,
      depthTexture: new DepthTexture(width, height),
    });
  }

  setSize(width, height) {
    this.rebuild(Math.max(2, width), Math.max(2, height));
  }

  render(renderer, writeBuffer) {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    this.copyMaterial.uniforms.tDiffuse.value = this.target.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.target?.depthTexture?.dispose();
    this.target?.dispose();
    this.copyMaterial.dispose();
    this.quad.dispose();
  }
}

/** Heartbeat envelope ("lub-dub") for a phase in 0..1. */
function heartbeat(phase) {
  const lub = Math.exp(-((phase * 9) ** 2));
  const dub = 0.6 * Math.exp(-(((phase - 0.27) * 9) ** 2));
  return Math.max(lub, dub);
}

/**
 * @param {import('three').WebGLRenderer} renderer
 * @param {import('three').Scene} scene
 * @param {import('three').PerspectiveCamera} camera
 * @param {object} [options]
 * @param {'low'|'medium'|'high'} [options.quality]   initial tier (default 'medium')
 * @param {boolean} [options.useSettings]  follow src/settings/settings.js (default true)
 * @param {Partial<typeof DEFAULT_LOOK>} [options.look]  override look constants
 * @returns {{
 *   composer: EffectComposer,
 *   render: (dt?: number) => void,
 *   setSize: (width: number, height: number) => void,
 *   setQuality: (quality: 'low'|'medium'|'high') => void,
 *   setEnabled: (enabled: boolean) => void,
 *   setFear: (fear: number) => void,
 *   setOptions: (patch: object) => void,
 *   dispose: () => void,
 * }}
 */
export function createPostProcessing(renderer, scene, camera, options = {}) {
  const look = { ...DEFAULT_LOOK, ...options.look };
  const toggles = { bloom: true, ssao: true, filmGrain: true, vignette: true };
  let quality = QUALITY_TIERS[options.quality] ? options.quality : 'medium';
  let enabled = true;
  let time = 0;
  let fear = 0;
  let fearTarget = 0;
  let cssWidth = 0;
  let cssHeight = 0;

  const composer = new EffectComposer(renderer);
  const scenePass = new ScenePass(scene, camera);
  const aoPass = new AmbientOcclusionPass({ camera, samples: QUALITY_TIERS[quality].aoSamples });
  const bloomPass = new UnrealBloomPass(new Vector2(256, 256), 0.7, look.bloomRadius, look.bloomThreshold);
  const gradePass = new ShaderPass(HorrorShader);
  const outputPass = new OutputPass();
  composer.addPass(scenePass);
  composer.addPass(aoPass);
  composer.addPass(bloomPass);
  composer.addPass(gradePass);
  composer.addPass(outputPass);

  // UnrealBloomPass sizes its mip chain from whatever it is given; shrink it per tier.
  const bloomSetSize = bloomPass.setSize.bind(bloomPass);
  let bloomScale = QUALITY_TIERS[quality].bloomScale;
  bloomPass.setSize = (width, height) => bloomSetSize(width * bloomScale, height * bloomScale);

  const grade = gradePass.uniforms;

  /** Pushes tier + toggles + look into the passes. */
  function applyState() {
    const tier = QUALITY_TIERS[quality];
    scenePass.setSamples(tier.msaa);
    const aoOn = tier.ao && toggles.ssao;
    aoPass.enabled = aoOn;
    aoPass.scale = tier.aoScale;
    if (aoPass.aoMaterial.defines.SAMPLES !== tier.aoSamples) {
      aoPass.aoMaterial.defines.SAMPLES = tier.aoSamples;
      aoPass.aoMaterial.needsUpdate = true;
    }
    aoPass.setParams({ radius: look.aoRadius, intensity: look.aoIntensity });
    bloomPass.enabled = toggles.bloom;
    bloomPass.strength = tier.bloomStrength;
    bloomPass.radius = look.bloomRadius;
    bloomPass.threshold = look.bloomThreshold;
    bloomScale = tier.bloomScale;
    grade.aoStrength.value = aoOn ? look.aoStrength : 0;
    grade.vignette.value = toggles.vignette ? look.vignette : 0;
    grade.grain.value = toggles.filmGrain ? look.grain : 0;
    grade.aberration.value = look.aberration;
    grade.distortion.value = look.distortion;
    grade.vhs.value = look.vhs;
    grade.saturation.value = look.saturation;
    grade.contrast.value = look.contrast;
    grade.lift.value = look.lift;
  }

  function resize() {
    if (!cssWidth || !cssHeight) return;
    const tier = QUALITY_TIERS[quality];
    const ratio = renderer.getPixelRatio() * tier.renderScale;
    // setPixelRatio() would resize once with the stale size and again below.
    composer._pixelRatio = ratio;
    composer.setSize(cssWidth, cssHeight);
    grade.resolution.value.set(cssWidth * ratio, cssHeight * ratio);
    aoPass.setDepthTexture(scenePass.depthTexture);
  }

  applyState();

  let unsubscribe = null;
  let disposed = false;
  if (options.useSettings !== false) {
    import('../settings/settings.js').then((module) => {
      if (disposed) return;
      const { settings, onSettingsChange } = module;
      const pull = () => {
        const tier = settings.get('graphicsQuality');
        toggles.bloom = settings.get('bloom') !== false;
        toggles.ssao = settings.get('ssao') !== false;
        toggles.filmGrain = settings.get('filmGrain') !== false;
        toggles.vignette = settings.get('vignette') !== false;
        const tierChanged = QUALITY_TIERS[tier] && tier !== quality;
        if (tierChanged) quality = tier;
        applyState();
        if (tierChanged) resize();
      };
      pull();
      unsubscribe = onSettingsChange(pull);
    }).catch(() => {
      // No settings module: keep the defaults.
    });
  }

  return {
    composer,
    passes: { scene: scenePass, ao: aoPass, bloom: bloomPass, grade: gradePass, output: outputPass },

    /** Draws one frame (straight to the canvas when disabled). */
    render(dt = 1 / 60) {
      if (!enabled) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      time += dt;
      const rate = fearTarget > fear ? FEAR_ATTACK : FEAR_RELEASE;
      fear += (fearTarget - fear) * Math.min(1, dt * rate);
      const bpm = 62 + 78 * fear;
      grade.time.value = time % 1000;
      grade.fear.value = fear;
      grade.pulse.value = fear > 0.02 ? heartbeat((time * bpm) / 60 % 1) : 0;
      if (aoPass.enabled) grade.tAO.value = aoPass.texture;
      else grade.tAO.value = null;
      composer.render(dt);
    },

    /** Call after every renderer.setSize / setPixelRatio (CSS pixels). */
    setSize(width, height) {
      cssWidth = width;
      cssHeight = height;
      resize();
    },

    setQuality(next) {
      if (!QUALITY_TIERS[next] || next === quality) return;
      quality = next;
      applyState();
      resize();
    },

    /** When false, render() draws the scene directly and skips every pass. */
    setEnabled(next) {
      enabled = Boolean(next);
    },

    /** Fear target 0..1; the shader eases toward it (fast up, slow down). */
    setFear(value) {
      fearTarget = Math.min(1, Math.max(0, Number(value) || 0));
    },

    /** Live look tweak, e.g. `{ vignette: 1, grain: 0.3 }` (keys of DEFAULT_LOOK). */
    setOptions(patch = {}) {
      Object.assign(look, patch);
      applyState();
    },

    get fear() {
      return fear;
    },

    /** Heartbeat envelope 0..1 (0 when calm); audio uses it to stay in sync. */
    get pulse() {
      return grade.pulse.value;
    },

    dispose() {
      disposed = true;
      unsubscribe?.();
      aoPass.dispose();
      scenePass.dispose();
      composer.dispose();
    },
  };
}
