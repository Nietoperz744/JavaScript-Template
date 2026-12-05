import { Vector2 } from 'three';

/**
 * HORROR GRADE SHADER
 *
 * One fullscreen pass that holds every cheap "film" effect, so the pipeline pays
 * for a single extra texture read chain instead of one pass per effect:
 *   lens distortion -> chromatic aberration -> AO multiply -> desaturation ->
 *   split toning (cold teal shadows, warm highlights) -> lifted blacks ->
 *   contrast curve -> vignette -> film grain -> VHS scanlines / tracking jitter.
 *
 * It runs on linear HDR colour, BEFORE the OutputPass, which owns tone mapping
 * and the sRGB conversion (so nothing is tone-mapped twice).
 *
 * `fear` (0..1) pushes vignette, aberration, grain and desaturation up, and
 * `pulse` (0..1, a heartbeat envelope computed on the CPU) makes them throb.
 */
export const HorrorShader = {
  name: 'HorrorShader',

  uniforms: {
    tDiffuse: { value: null },
    tAO: { value: null },
    aoStrength: { value: 0 },
    resolution: { value: new Vector2(1, 1) },
    time: { value: 0 },
    fear: { value: 0 },
    pulse: { value: 0 },
    vignette: { value: 0.75 },
    grain: { value: 0.32 },
    aberration: { value: 0.0016 },
    distortion: { value: 0.035 },
    vhs: { value: 0.12 },
    saturation: { value: 0.82 },
    contrast: { value: 1.1 },
    lift: { value: 0.0025 },
  },

  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,

  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D tAO;
    uniform float aoStrength;
    uniform vec2 resolution;
    uniform float time;
    uniform float fear;
    uniform float pulse;
    uniform float vignette;
    uniform float grain;
    uniform float aberration;
    uniform float distortion;
    uniform float vhs;
    uniform float saturation;
    uniform float contrast;
    uniform float lift;
    varying vec2 vUv;

    const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );
    // Normalised so the tints shift hue without changing brightness.
    const vec3 SHADOW_TINT = vec3( 0.80, 1.00, 1.04 );
    const vec3 HIGHLIGHT_TINT = vec3( 1.08, 1.0, 0.86 );

    float hash12( vec2 p ) {
      vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
      p3 += dot( p3, p3.yzx + 33.33 );
      return fract( ( p3.x + p3.y ) * p3.z );
    }

    void main() {
      vec2 centred = vUv - 0.5;
      float r2 = dot( centred, centred );

      // Barrel distortion that breathes with the heartbeat when afraid.
      float k = distortion + fear * 0.03 + pulse * fear * 0.025;
      vec2 uv = 0.5 + centred * ( 1.0 - k * 0.5 ) * ( 1.0 + k * r2 * 4.0 );

      // VHS tracking glitch: rare horizontal tearing, more often when scared.
      float band = floor( uv.y * 48.0 );
      float glitchTick = floor( time * 9.0 );
      float glitch = step( 0.992 - fear * 0.03, hash12( vec2( band, glitchTick ) ) );
      uv.x += glitch * ( hash12( vec2( glitchTick, band ) ) - 0.5 ) * 0.02 * ( vhs * 4.0 + fear );

      // Chromatic aberration: radial, strongest at the edges and when afraid.
      float ca = aberration * ( 0.35 + r2 * 5.0 ) * ( 1.0 + fear * 3.0 + pulse * fear * 1.5 );
      vec2 dir = normalize( centred + 1e-5 ) * ca;
      vec3 color;
      color.r = texture2D( tDiffuse, uv + dir ).r;
      color.g = texture2D( tDiffuse, uv ).g;
      color.b = texture2D( tDiffuse, uv - dir ).b;

      // Ambient occlusion (disabled = strength 0, texture ignored).
      float ao = texture2D( tAO, vUv ).r;
      color *= mix( 1.0, ao, aoStrength );

      // Desaturate, harder with fear.
      float luma = dot( color, LUMA );
      color = mix( vec3( luma ), color, saturation * ( 1.0 - 0.5 * fear ) );

      // Split toning.
      float shadowW = 1.0 - smoothstep( 0.0, 0.3, luma );
      float highW = smoothstep( 0.1, 1.4, luma );
      color = mix( color, color * SHADOW_TINT, shadowW * 0.75 );
      color = mix( color, color * HIGHLIGHT_TINT, highW * 0.55 );

      // Lifted blacks (cold) and an S-ish contrast curve around mid grey.
      color += lift * vec3( 0.7, 1.0, 1.1 );
      color = pow( max( color, 0.0 ) / 0.18, vec3( contrast ) ) * 0.18;

      // Vignette with a blood-red tint creeping in at the edges when afraid.
      float edge = smoothstep( 0.18, 0.78, sqrt( r2 ) );
      float vig = vignette * edge * ( 0.75 + fear * 0.9 + pulse * fear * 0.35 );
      color *= 1.0 - clamp( vig, 0.0, 0.96 );
      color = mix( color, color * vec3( 1.0, 0.5, 0.45 ), edge * fear * 0.45 );

      // Film grain, animated; heavier in the mids and when afraid.
      float g = hash12( gl_FragCoord.xy + fract( time * 7.13 ) * 311.0 ) - 0.5;
      float lumaNow = dot( color, LUMA );
      color += g * grain * ( 0.006 + 0.05 * sqrt( max( lumaNow, 0.0 ) ) ) * ( 1.0 + fear * 1.4 );

      // Faint scanlines.
      float scan = 0.5 + 0.5 * sin( vUv.y * resolution.y * 3.14159 );
      color *= 1.0 - vhs * 0.25 * scan;

      gl_FragColor = vec4( max( color, 0.0 ), 1.0 );
    }
  `,
};
