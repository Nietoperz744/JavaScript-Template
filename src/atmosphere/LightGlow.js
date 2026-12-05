import * as THREE from 'three';

/**
 * CHEAP LIGHT VISUALS
 *
 * Fake volumetrics for placed lights, all additive and shader-light:
 *   - a soft glow sprite around the bulb (point and spot lights),
 *   - an open cone "shaft" along a spot light's beam with drifting dust shimmer
 *     (also used for the player's flashlight).
 * No scene depth is read, so shafts fade toward the rim and the far end instead
 * of intersecting geometry with a hard line.
 */

let glowTexture = null;

function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.12, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

const BEAM_VERTEX = /* glsl */`
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying float vT;
  void main() {
    vec4 world = modelMatrix * vec4( position, 1.0 );
    vWorld = world.xyz;
    vNormalW = normalize( mat3( modelMatrix ) * normal );
    vT = clamp( -position.y / BEAM_LENGTH, 0.0, 1.0 );
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const BEAM_FRAGMENT = /* glsl */`
  uniform vec3 color;
  uniform float strength;
  uniform float time;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying float vT;
  void main() {
    vec3 view = normalize( cameraPosition - vWorld );
    float facing = abs( dot( normalize( vNormalW ), view ) );
    float rim = pow( facing, 1.4 );
    float along = smoothstep( 0.0, 0.1, vT ) * pow( 1.0 - vT, 1.6 );
    float shimmer = 0.78 + 0.22 * sin( vWorld.x * 3.1 + time * 0.8 ) * sin( vWorld.y * 2.3 - time * 0.6 ) * sin( vWorld.z * 3.7 + time * 0.5 );
    float near = smoothstep( 1.2, 5.0, distance( cameraPosition, vWorld ) );
    float alpha = strength * rim * along * shimmer * near;
    gl_FragColor = vec4( color * alpha, alpha );
  }
`;

/**
 * Builds a cone shaft from the origin along -Y (rotate the returned mesh to aim it).
 * @param {{ length: number, halfAngle: number, color: THREE.ColorRepresentation }} options
 */
export function createBeam({ length, halfAngle, color }) {
  const radius = Math.tan(Math.min(halfAngle, 1.3)) * length;
  const geometry = new THREE.CylinderGeometry(0.02, radius, length, 28, 1, true);
  geometry.translate(0, -length / 2, 0);
  const material = new THREE.ShaderMaterial({
    defines: { BEAM_LENGTH: length.toFixed(3) },
    uniforms: {
      color: { value: new THREE.Color(color) },
      strength: { value: 0 },
      time: { value: 0 },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.raycast = () => {};
  return mesh;
}

/** Soft additive halo for a bulb. */
export function createGlow(color) {
  const material = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 4;
  sprite.raycast = () => {};
  return sprite;
}

/**
 * Glow (+ shaft for spots) for one placed light, parented to the light's root so
 * it follows the placement. Everything is flagged `lightHelper` so the editor's
 * bounds/picking code ignores it.
 */
export function createLightVisuals(config, light) {
  const group = new THREE.Group();
  group.name = 'LightVisuals';
  group.userData.lightHelper = true;
  const glow = createGlow(config.color);
  group.add(glow);
  let beam = null;
  if (config.type === 'spot' && light.target) {
    const length = Math.min(config.range, 14);
    beam = createBeam({ length, halfAngle: light.angle, color: config.color });
    const direction = light.target.position.clone().normalize();
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction);
    group.add(beam);
  }
  return { group, glow, beam, glowSize: 0.7 + Math.min(config.range, 20) * 0.07 };
}

/**
 * Per-frame update from the light's current (flickered) output, 0..1.2.
 * `cameraDistance` fades the halo out up close, where it would white out the screen.
 */
export function updateLightVisuals(visuals, config, factor, time, cameraDistance) {
  const size = visuals.glowSize * (0.9 + 0.2 * factor);
  visuals.glow.scale.set(size, size, 1);
  const nearFade = Math.min(1, Math.max(0, (cameraDistance - 1.5) / 5));
  visuals.glow.material.opacity = Math.min(0.6, 0.3 * factor) * nearFade;
  visuals.glow.material.color.set(config.color);
  if (visuals.beam) {
    const uniforms = visuals.beam.material.uniforms;
    uniforms.strength.value = 0.2 * factor * Math.min(config.brightness, 3);
    uniforms.time.value = time;
  }
}

export function disposeLightVisuals(visuals) {
  visuals.group.removeFromParent();
  visuals.glow.material.dispose();
  if (visuals.beam) {
    visuals.beam.geometry.dispose();
    visuals.beam.material.dispose();
  }
}
