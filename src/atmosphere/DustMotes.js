import * as THREE from 'three';
import { DUST_LIGHTS } from './LightDirector.js';

/**
 * DUST MOTES
 *
 * A cloud of tiny drifting specks in a box around the player. Positions are
 * computed on the GPU (a wrapped drift around the camera), so the CPU only
 * uploads a few uniforms per frame. A speck is only visible where light reaches
 * it: inside the flashlight cone or near a placed light, which makes the beams
 * and lamp pools read as dusty air.
 */

export const DUST = Object.freeze({
  count: 700,
  /** Edge length (m) of the box that follows the player. */
  box: 16,
  height: 6,
  /** Speck diameter in metres. */
  size: 0.016,
  /** Overall brightness of lit specks. */
  gain: 0.55,
});

const VERTEX = /* glsl */`
  attribute vec4 seed;
  uniform float time;
  uniform vec3 centre;
  uniform vec3 boxSize;
  uniform vec3 flashPos;
  uniform vec3 flashDir;
  uniform float flashCos;
  uniform float flashPower;
  uniform vec4 lightPos[LIGHTS];
  uniform vec4 lightCol[LIGHTS];
  uniform float size;
  uniform float gain;
  uniform float pixelScale;
  varying float vLit;

  void main() {
    // Slow drift with a little turbulence, wrapped inside the box around the player.
    vec3 drift = vec3( sin( time * 0.11 + seed.w * 6.2831 ) * 0.5, -0.025 - seed.z * 0.04, cos( time * 0.09 + seed.x * 6.2831 ) * 0.5 );
    vec3 p = seed.xyz * boxSize + drift * time;
    p = mod( p - centre + boxSize * 0.5, boxSize ) - boxSize * 0.5;
    vec3 world = centre + p;

    float lit = 0.003;
    vec3 toFlash = world - flashPos;
    float flashDist = length( toFlash );
    float cone = smoothstep( flashCos, mix( flashCos, 1.0, 0.45 ), dot( toFlash / max( flashDist, 0.001 ), flashDir ) );
    lit += flashPower * cone / ( 1.0 + flashDist * flashDist * 0.045 );
    for ( int i = 0; i < LIGHTS; i ++ ) {
      vec3 d = world - lightPos[ i ].xyz;
      float dist = length( d );
      float att = pow( clamp( 1.0 - dist / max( lightPos[ i ].w, 0.1 ), 0.0, 1.0 ), 2.0 );
      lit += lightCol[ i ].a * att / ( 1.0 + dist * 0.35 );
    }
    float edge = 1.0 - smoothstep( 0.35, 0.5, length( p.xz ) / boxSize.x );
    vLit = lit * edge * gain * ( 0.5 + 0.5 * seed.w );

    vec4 view = viewMatrix * vec4( world, 1.0 );
    gl_Position = projectionMatrix * view;
    float nearFade = smoothstep( 0.3, 1.2, -view.z );
    vLit *= nearFade;
    gl_PointSize = max( 1.6, size * ( 0.6 + seed.z * 0.8 ) * pixelScale / max( -view.z, 0.5 ) );
  }
`;

const FRAGMENT = /* glsl */`
  varying float vLit;
  uniform vec3 tint;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float falloff = smoothstep( 0.5, 0.0, length( c ) );
    float a = falloff * falloff * clamp( vLit, 0.0, 1.5 );
    gl_FragColor = vec4( tint * a, a );
  }
`;

export class DustMotes {
  constructor({ scene, camera, renderer }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    const count = DUST.count;
    const seeds = new Float32Array(count * 4);
    for (let index = 0; index < seeds.length; index += 1) seeds[index] = Math.random();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    this.material = new THREE.ShaderMaterial({
      defines: { LIGHTS: DUST_LIGHTS },
      uniforms: {
        time: { value: 0 },
        centre: { value: new THREE.Vector3() },
        boxSize: { value: new THREE.Vector3(DUST.box, DUST.height, DUST.box) },
        flashPos: { value: new THREE.Vector3() },
        flashDir: { value: new THREE.Vector3(0, 0, -1) },
        flashCos: { value: Math.cos(0.5) },
        flashPower: { value: 0 },
        lightPos: { value: Array.from({ length: DUST_LIGHTS }, () => new THREE.Vector4(0, -999, 0, 1)) },
        lightCol: { value: Array.from({ length: DUST_LIGHTS }, () => new THREE.Vector4()) },
        size: { value: DUST.size },
        gain: { value: DUST.gain },
        pixelScale: { value: 600 },
        tint: { value: new THREE.Color(0xd8e0d0) },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 6;
    this.points.raycast = () => {};
    scene.add(this.points);
    this.temp = new THREE.Vector3();
  }

  setVisible(visible) {
    this.points.visible = visible;
  }

  /**
   * @param {number} dt
   * @param {import('./Flashlight.js').Flashlight} flashlight
   * @param {Array} nearest  LightDirector.nearest entries (flicker applied)
   */
  update(dt, flashlight, nearest) {
    if (!this.points.visible) return;
    const u = this.material.uniforms;
    u.time.value += dt;
    u.centre.value.copy(this.camera.position);
    // Pixels per metre at distance 1: lets the speck size be given in world units.
    u.pixelScale.value = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));

    const light = flashlight.light;
    u.flashPos.value.copy(light.position);
    u.flashDir.value.copy(flashlight.forward);
    u.flashCos.value = Math.cos(light.angle * 0.95);
    u.flashPower.value = flashlight.level * 3.2;

    for (let index = 0; index < DUST_LIGHTS; index += 1) {
      const entry = nearest[index];
      const pos = u.lightPos.value[index];
      const col = u.lightCol.value[index];
      if (!entry) {
        col.set(0, 0, 0, 0);
        continue;
      }
      entry.placement.root.getWorldPosition(this.temp);
      pos.set(this.temp.x, this.temp.y, this.temp.z, entry.state.config.range);
      const power = entry.factor * Math.min(entry.state.config.brightness, 3) * 1.6;
      col.set(1, 1, 1, power);
    }
  }

  dispose() {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
