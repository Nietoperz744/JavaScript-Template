import {
  LinearFilter,
  Matrix4,
  NoBlending,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * SCREEN-SPACE AMBIENT OCCLUSION (depth only)
 *
 * Three's SAO/GTAO passes re-render the whole scene to get normals, which doubles
 * the geometry cost of a prop-heavy level. This pass reuses the depth texture of
 * the scene render instead: view-space positions come from the depth buffer and
 * normals from its screen-space derivatives (smallest-difference neighbour, so
 * silhouettes stay clean). A hemisphere kernel is sampled around each point, then
 * two depth-aware blur passes remove the noise. It runs at a fraction of the
 * screen size and writes an occlusion map; the grade pass multiplies it in.
 *
 * It does not touch the composer's buffers (needsSwap = false).
 */

const SHARED_VERTEX = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }
`;

const AO_FRAGMENT = /* glsl */`
  uniform sampler2D tDepth;
  uniform mat4 projection;
  uniform mat4 projectionInverse;
  uniform vec2 texel;
  uniform float radius;
  uniform float intensity;
  uniform float bias;
  uniform float fadeStart;
  uniform float fadeEnd;
  varying vec2 vUv;

  vec3 viewPosition( vec2 uv ) {
    float depth = texture2D( tDepth, uv ).x;
    vec4 clip = vec4( uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
    vec4 view = projectionInverse * clip;
    return view.xyz / view.w;
  }

  float ign( vec2 p ) {
    return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
  }

  void main() {
    float depth = texture2D( tDepth, vUv ).x;
    if ( depth >= 0.99999 ) { gl_FragColor = vec4( 1.0 ); return; }

    vec3 P = viewPosition( vUv );
    float dist = -P.z;
    float fade = 1.0 - smoothstep( fadeStart, fadeEnd, dist );
    if ( fade <= 0.001 ) { gl_FragColor = vec4( 1.0 ); return; }

    vec3 pl = viewPosition( vUv - vec2( texel.x, 0.0 ) );
    vec3 pr = viewPosition( vUv + vec2( texel.x, 0.0 ) );
    vec3 pd = viewPosition( vUv - vec2( 0.0, texel.y ) );
    vec3 pu = viewPosition( vUv + vec2( 0.0, texel.y ) );
    vec3 dx = abs( pr.z - P.z ) < abs( pl.z - P.z ) ? pr - P : P - pl;
    vec3 dy = abs( pu.z - P.z ) < abs( pd.z - P.z ) ? pu - P : P - pd;
    vec3 N = normalize( cross( dx, dy ) );
    if ( dot( N, P ) > 0.0 ) N = -N;

    float angle = ign( gl_FragCoord.xy ) * 6.2831853;
    vec3 rvec = vec3( cos( angle ), sin( angle ), 0.0 );
    vec3 T = normalize( rvec - N * dot( rvec, N ) );
    vec3 B = cross( N, T );

    float occlusion = 0.0;
    for ( int i = 0; i < SAMPLES; i ++ ) {
      float f = ( float( i ) + 0.5 ) / float( SAMPLES );
      float phi = float( i ) * 2.3999632;
      float r = sqrt( f );
      float h = sqrt( 1.0 - f );
      vec3 k = vec3( cos( phi ) * r, sin( phi ) * r, h );
      float scale = mix( 0.15, 1.0, f * f );
      vec3 S = P + ( T * k.x + B * k.y + N * k.z ) * radius * scale;
      vec4 clip = projection * vec4( S, 1.0 );
      vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
      float sd = texture2D( tDepth, suv ).x;
      if ( sd >= 0.99999 ) continue;
      float sceneZ = viewPosition( suv ).z;
      float range = smoothstep( 0.0, 1.0, radius / abs( P.z - sceneZ ) );
      occlusion += step( S.z + bias, sceneZ ) * range;
    }

    float ao = 1.0 - occlusion / float( SAMPLES );
    ao = pow( clamp( ao, 0.0, 1.0 ), intensity );
    gl_FragColor = vec4( vec3( mix( 1.0, ao, fade ) ), 1.0 );
  }
`;

const BLUR_FRAGMENT = /* glsl */`
  uniform sampler2D tAO;
  uniform sampler2D tDepth;
  uniform vec2 direction;
  uniform float cameraNear;
  uniform float cameraFar;
  varying vec2 vUv;

  float linearDepth( vec2 uv ) {
    float d = texture2D( tDepth, uv ).x;
    return ( cameraNear * cameraFar ) / ( cameraFar - ( cameraFar - cameraNear ) * d );
  }

  void main() {
    float centre = linearDepth( vUv );
    float sum = texture2D( tAO, vUv ).r * 0.2270270;
    float total = 0.2270270;
    float weights[4] = float[4]( 0.1945946, 0.1216216, 0.0540541, 0.0162162 );
    float tolerance = max( 0.04, centre * 0.03 );
    for ( int i = 1; i < 5; i ++ ) {
      vec2 offset = direction * float( i );
      for ( int s = -1; s <= 1; s += 2 ) {
        vec2 uv = vUv + offset * float( s );
        float w = weights[ i - 1 ] * ( 1.0 - smoothstep( 0.0, tolerance * 3.0, abs( linearDepth( uv ) - centre ) ) );
        sum += texture2D( tAO, uv ).r * w;
        total += w;
      }
    }
    gl_FragColor = vec4( vec3( sum / total ), 1.0 );
  }
`;

export class AmbientOcclusionPass extends Pass {
  /**
   * @param {object} options
   * @param {import('three').Camera} options.camera
   * @param {number} [options.samples]  kernel size (compile-time)
   * @param {number} [options.scale]    fraction of the screen resolution
   */
  constructor({ camera, samples = 10, scale = 0.5 }) {
    super();
    this.camera = camera;
    this.needsSwap = false;
    this.scale = scale;
    this.depthTexture = null;
    this.size = new Vector2(1, 1);

    const makeTarget = () => new WebGLRenderTarget(1, 1, {
      format: RGBAFormat,
      type: UnsignedByteType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    });
    this.targetA = makeTarget();
    this.targetB = makeTarget();

    this.aoMaterial = new ShaderMaterial({
      defines: { SAMPLES: samples },
      uniforms: {
        tDepth: { value: null },
        projection: { value: new Matrix4() },
        projectionInverse: { value: new Matrix4() },
        texel: { value: new Vector2() },
        radius: { value: 0.75 },
        intensity: { value: 1.6 },
        bias: { value: 0.03 },
        fadeStart: { value: 22 },
        fadeEnd: { value: 45 },
      },
      vertexShader: SHARED_VERTEX,
      fragmentShader: AO_FRAGMENT,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.blurMaterial = new ShaderMaterial({
      uniforms: {
        tAO: { value: null },
        tDepth: { value: null },
        direction: { value: new Vector2() },
        cameraNear: { value: 0.1 },
        cameraFar: { value: 150 },
      },
      vertexShader: SHARED_VERTEX,
      fragmentShader: BLUR_FRAGMENT,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.aoMaterial);
  }

  /** The occlusion map the grade pass multiplies in. */
  get texture() {
    return this.targetA.texture;
  }

  /** Radius in world units, strength exponent. */
  setParams({ radius, intensity }) {
    if (radius !== undefined) this.aoMaterial.uniforms.radius.value = radius;
    if (intensity !== undefined) this.aoMaterial.uniforms.intensity.value = intensity;
  }

  /** The depth texture of the scene target the pass reads. */
  setDepthTexture(texture) {
    this.depthTexture = texture;
  }

  setSize(width, height) {
    const w = Math.max(2, Math.floor(width * this.scale));
    const h = Math.max(2, Math.floor(height * this.scale));
    this.size.set(w, h);
    this.targetA.setSize(w, h);
    this.targetB.setSize(w, h);
    this.aoMaterial.uniforms.texel.value.set(1 / w, 1 / h);
  }

  render(renderer) {
    if (!this.depthTexture) return;
    const camera = this.camera;
    const ao = this.aoMaterial.uniforms;
    ao.tDepth.value = this.depthTexture;
    ao.projection.value.copy(camera.projectionMatrix);
    ao.projectionInverse.value.copy(camera.projectionMatrixInverse);

    this.quad.material = this.aoMaterial;
    renderer.setRenderTarget(this.targetB);
    this.quad.render(renderer);

    const blur = this.blurMaterial.uniforms;
    blur.tDepth.value = this.depthTexture;
    blur.cameraNear.value = camera.near;
    blur.cameraFar.value = camera.far;
    this.quad.material = this.blurMaterial;

    blur.tAO.value = this.targetB.texture;
    blur.direction.value.set(1 / this.size.x, 0);
    renderer.setRenderTarget(this.targetA);
    this.quad.render(renderer);

    blur.tAO.value = this.targetA.texture;
    blur.direction.value.set(0, 1 / this.size.y);
    renderer.setRenderTarget(this.targetB);
    this.quad.render(renderer);

    // The final map is always targetA: swap the references instead of copying.
    const done = this.targetB;
    this.targetB = this.targetA;
    this.targetA = done;
  }

  dispose() {
    this.targetA.dispose();
    this.targetB.dispose();
    this.aoMaterial.dispose();
    this.blurMaterial.dispose();
    this.quad.dispose();
  }
}
