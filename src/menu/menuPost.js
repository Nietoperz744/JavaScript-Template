import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { POST_LOOK, SHOT_COLORS } from './menuConfig.js';

const VERTEX = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

/** Linear-HDR grade: zoom blur towards the monster, lens fringing, split toning, flash. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    center: { value: new THREE.Vector2(0.6, 0.45) },
    radialBlur: { value: POST_LOOK.radialBlur },
    aberration: { value: POST_LOOK.aberration },
    shadowTint: { value: new THREE.Vector3(...SHOT_COLORS.gradeShadow) },
    highlightTint: { value: new THREE.Vector3(...SHOT_COLORS.gradeHighlight) },
    flash: { value: 0 },
  },
  vertexShader: VERTEX,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 center;
    uniform float radialBlur, aberration, flash;
    uniform vec3 shadowTint, highlightTint;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - center;
      float edge = length(dir);
      vec3 sum = vec3(0.0);
      const int TAPS = 8;
      for (int i = 0; i < TAPS; i++) {
        float k = float(i) / float(TAPS - 1);
        vec2 uv = center + dir * (1.0 - radialBlur * k * (0.4 + edge * 2.2));
        // Chromatic fringing grows towards the corners.
        float ab = aberration * (0.3 + edge * 2.0);
        sum += vec3(
          texture2D(tDiffuse, uv + dir * ab).r,
          texture2D(tDiffuse, uv).g,
          texture2D(tDiffuse, uv - dir * ab).b);
      }
      vec3 color = sum / float(TAPS);
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      // Cold shadows, warm highlights.
      color *= mix(shadowTint * 6.0 + 0.55, highlightTint, smoothstep(0.02, 0.9, luma));
      // Lightning-like flash: a cold lift of everything.
      color += flash * vec3(0.45, 0.6, 0.85) * (0.4 + luma);
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

/** sRGB-space finish: vignette, film grain, fade-in. */
const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    grain: { value: POST_LOOK.grain },
    vignette: { value: POST_LOOK.vignette },
    fade: { value: 1 },
    aspect: { value: 1.78 },
  },
  vertexShader: VERTEX,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float time, grain, vignette, fade, aspect;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      vec2 q = (vUv - 0.5) * vec2(aspect, 1.0);
      float v = smoothstep(0.35, 1.05, length(q) * 1.15);
      color *= 1.0 - v * vignette;
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      float n = hash(vUv * 1200.0 + fract(time * 7.13) * 91.7) - 0.5;
      // Grain is strongest in the mid tones, like real film.
      color += n * grain * (0.35 + 1.4 * luma * (1.0 - luma));
      color *= fade;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

/**
 * Post chain of the menu shot: scene -> depth of field -> bloom -> grade ->
 * tone map -> film finish. Self-contained so the menu never waits on the game.
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.PerspectiveCamera} camera
 * @param {{ quality?: 'medium'|'high', fxGroup?: THREE.Object3D }} [options]
 *   `fxGroup` (light shafts, dust) is hidden while the depth-of-field pass renders depth.
 */
export function createMenuPost(renderer, scene, camera, { quality = 'high', fxGroup = null } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(size.x, size.y);
  composer.addPass(new RenderPass(scene, camera));

  let bokeh = null;
  if (quality === 'high') {
    bokeh = new BokehPass(scene, camera, {
      focus: 6, aperture: POST_LOOK.dofAperture, maxblur: POST_LOOK.dofMaxBlur,
    });
    if (fxGroup) {
      const render = bokeh.render.bind(bokeh);
      bokeh.render = (...args) => {
        fxGroup.visible = false;
        render(...args);
        fxGroup.visible = true;
      };
    }
    composer.addPass(bokeh);
  }

  const bloom = new UnrealBloomPass(size.clone(), POST_LOOK.bloomStrength, POST_LOOK.bloomRadius, POST_LOOK.bloomThreshold);
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  // Antialiasing runs on the tone-mapped image (MSAA does not survive the HDR chain).
  if (quality === 'high') composer.addPass(new SMAAPass());
  const film = new ShaderPass(FilmShader);
  composer.addPass(film);

  return {
    composer,
    bokeh,
    /** Per-frame uniforms: scene clock, camera focus distance, monster screen position, flash level. */
    update({ time, focus, center, flash, fade }) {
      film.uniforms.time.value = time;
      film.uniforms.fade.value = fade;
      grade.uniforms.flash.value = flash;
      grade.uniforms.center.value.copy(center);
      if (bokeh) bokeh.uniforms.focus.value = focus;
    },
    setSize(width, height) {
      composer.setSize(width, height);
      film.uniforms.aspect.value = width / height;
    },
    render() { composer.render(); },
    dispose() {
      composer.passes.forEach((pass) => pass.dispose?.());
      composer.dispose();
    },
  };
}
