import * as THREE from 'three';
import { SET_SHOT, SHOT_COLORS, FLICKER } from './menuConfig.js';

/** Small deterministic RNG so the corridor looks the same every launch. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paints a small tiling noise texture (cardboard, concrete) without any asset download. */
function noiseTexture(base, variance, { size = 256, streaks = 0, repeat = [1, 1] } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const random = mulberry32(base);
  ctx.fillStyle = `rgb(${128}, ${128}, ${128})`;
  ctx.fillRect(0, 0, size, size);
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 128 + (random() - 0.5) * variance;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
  ctx.globalAlpha = 0.25;
  for (let i = 0; i < streaks; i += 1) {
    ctx.fillStyle = random() > 0.5 ? '#000' : '#fff';
    const x = random() * size;
    ctx.fillRect(x, 0, 1 + random() * 2, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Soft additive beam under a lamp: bright at the tube, fading to the floor and at its silhouette edge. */
function createShaftMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: 0.3 }, time: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vNormal; varying vec3 vView; varying float vT; varying vec3 vObj;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        vT = uv.y; vObj = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; uniform float strength; uniform float time;
      varying vec3 vNormal; varying vec3 vView; varying float vT; varying vec3 vObj;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float body = pow(facing, 1.6);
        float along = pow(vT, 1.3);
        // Slow drifting streaks, so the beam reads as haze rather than a solid cone.
        float streak = 0.65 + 0.35 * sin(atan(vObj.z, vObj.x) * 7.0 + time * 0.3 + vObj.y * 1.7);
        gl_FragColor = vec4(color * body * along * streak * strength, 1.0);
      }`,
  });
}

/**
 * The scrolling aisle: a ring of shelf segments that stream past the camera,
 * a textured floor, ceiling lamps with haze beams and the end-of-aisle glow.
 * Returns the group plus an `update(dt, time)` that advances it.
 */
export function createAisle() {
  const { segmentLength: L, segmentCount: N, aisleHalfWidth: W, ceilingHeight: H } = SET_SHOT;
  const root = new THREE.Group();
  const fx = new THREE.Group();
  fx.name = 'menu-fx';

  const steel = new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.55, metalness: 0.85 });
  const cardboardMap = noiseTexture(11, 70, { streaks: 24 });
  const cardboard = new THREE.MeshStandardMaterial({ color: 0x8b7a66, map: cardboardMap, roughness: 0.95 });
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x0d1114, roughness: 1 });
  const floorMap = noiseTexture(5, 55, { streaks: 6, repeat: [3, 14] });
  const floorMaterial = new THREE.MeshStandardMaterial({
    color: 0x3c4146, map: floorMap, roughness: 0.62, metalness: 0.1,
  });

  // Floor, ceiling and side walls are static; only the floor texture scrolls.
  const length = L * (N + 1);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 + 3, length), floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -length / 2 + L * 2);
  floor.receiveShadow = true;
  root.add(floor);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 + 3, length), wallMaterial);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, H, floor.position.z);
  root.add(ceiling);
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, H), wallMaterial);
    wall.rotation.y = -side * Math.PI / 2;
    wall.position.set(side * (W + 0.95), H / 2, floor.position.z);
    root.add(wall);
  }

  // One shelf segment, instanced N times along Z.
  const upright = new THREE.BoxGeometry(0.07, 3.45, 0.07);
  const board = new THREE.BoxGeometry(0.62, 0.04, L);
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const tube = new THREE.BoxGeometry(0.14, 0.05, 1.5);
  const housing = new THREE.BoxGeometry(0.3, 0.08, 1.6);
  const beam = new THREE.CylinderGeometry(0.2, 1.25, H - 0.2, 28, 1, true);
  beam.translate(0, -(H - 0.2) / 2, 0);

  const segments = [];
  const levels = [0.22, 0.95, 1.68, 2.41, 3.14];
  for (let s = 0; s < N; s += 1) {
    const random = mulberry32(100 + s * 17);
    const group = new THREE.Group();

    for (const side of [-1, 1]) {
      const x = side * (W + 0.32);
      for (const z of [-L / 2 + 0.04, L / 2 - 0.04]) {
        for (const dx of [-0.29, 0.29]) {
          const post = new THREE.Mesh(upright, steel);
          post.position.set(x + dx, 1.72, z);
          post.castShadow = true;
          group.add(post);
        }
      }
      const cartons = [];
      for (const y of levels) {
        const shelf = new THREE.Mesh(board, steel);
        shelf.position.set(x, y, 0);
        shelf.receiveShadow = true;
        group.add(shelf);
        let z = -L / 2 + 0.12;
        while (z < L / 2 - 0.5) {
          const depth = 0.34 + random() * 0.22;
          const width = 0.38 + random() * 0.42;
          const height = 0.24 + random() * 0.38;
          if (random() > 0.14 && z + width < L / 2 - 0.1) {
            cartons.push({ x: x + (random() - 0.5) * 0.06, y: y + 0.02 + height / 2, z: z + width / 2, w: depth, h: height, d: width, r: (random() - 0.5) * 0.06, shade: 0.3 + random() * 0.55 });
          }
          z += width + 0.04;
        }
      }
      const mesh = new THREE.InstancedMesh(boxGeometry, cardboard, cartons.length);
      const dummy = new THREE.Object3D();
      cartons.forEach((c, i) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.scale.set(c.w, c.h, c.d);
        dummy.rotation.set(0, c.r, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, new THREE.Color(c.shade, c.shade * 0.95, c.shade * 0.9));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // Ceiling lamp: housing, glowing tube and a haze beam.
    const lamp = new THREE.Mesh(housing, steel);
    lamp.position.set(0, H - 0.04, 0);
    group.add(lamp);
    const tubeMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(SHOT_COLORS.lampTube).multiplyScalar(5) });
    const glow = new THREE.Mesh(tube, tubeMaterial);
    glow.position.set(0, H - 0.1, 0);
    group.add(glow);
    const shaftMaterial = createShaftMaterial(SHOT_COLORS.lampGlow);
    const shaft = new THREE.Mesh(beam, shaftMaterial);
    shaft.position.set(0, H - 0.1, 0);
    fx.add(shaft);
    segments.push({ group, tubeMaterial, shaftMaterial, shaft, glow, base: new THREE.Color(SHOT_COLORS.lampTube).multiplyScalar(5), index: s });
    root.add(group);
  }
  root.add(fx);

  // The bright end of the aisle, sitting in the fog behind the monster.
  const endGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture(), color: SHOT_COLORS.rim, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0.55,
  }));
  endGlow.scale.set(9, 6.5, 1);
  endGlow.position.set(0, 1.9, -(L * N) + 2);
  fx.add(endGlow);

  /** Hash-flicker: mostly 1, with sudden dips on a few "bad" lamps. */
  function lampLevel(index, time) {
    const stutter = Math.floor(time * 14) + index * 31;
    const noise = Math.abs(Math.sin(stutter * 12.9898) * 43758.5453) % 1;
    const bad = index % 4 === 1 ? 1 : 0.3;
    return 1 - FLICKER.lampFlicker * bad * (noise > 0.82 ? 1 : 0) - (index % 5 === 3 && noise > 0.5 ? 0.85 : 0);
  }

  let scroll = 0;
  let travelled = 0;
  return {
    root,
    fx,
    segments,
    endGlow,
    /** Advance the corridor by `dt` seconds; `time` drives lamp flicker. */
    update(dt, time) {
      scroll = (scroll + SET_SHOT.runSpeed * dt) % L;
      segments.forEach((segment, i) => {
        segment.group.position.z = 2.2 - i * L + scroll;
        segment.shaft.position.z = segment.group.position.z;
        const level = Math.max(0, lampLevel(segment.index, time));
        segment.tubeMaterial.color.copy(segment.base).multiplyScalar(level);
        segment.shaftMaterial.uniforms.strength.value = 0.34 * level;
        segment.shaftMaterial.uniforms.time.value = time;
      });
      travelled += SET_SHOT.runSpeed * dt;
      floorMap.offset.y = (travelled / (length / 14)) % 1;
    },
    lampLevel,
    dispose() {
      root.traverse((object) => {
        object.geometry?.dispose?.();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => {
          if (!material) return;
          material.map?.dispose?.();
          material.dispose();
        });
      });
    },
  };
}

/** Soft white radial gradient used by sprites. */
function radialTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Floating dust: a GPU-animated point cloud that drifts and streams past the lens. */
export function createDust(count = 700) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const random = mulberry32(77);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (random() - 0.5) * 7;
    positions[i * 3 + 1] = random() * 4;
    positions[i * 3 + 2] = -random() * 26 + 3;
    seeds[i] = random();
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      time: { value: 0 },
      speed: { value: SET_SHOT.runSpeed * 0.55 },
      color: { value: new THREE.Color(SHOT_COLORS.dust) },
      scale: { value: 600 },
    },
    vertexShader: /* glsl */`
      uniform float time; uniform float speed; uniform float scale;
      attribute float seed; varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(time * 0.3 + seed * 40.0) * 0.35;
        p.y += sin(time * 0.22 + seed * 17.0) * 0.3;
        p.z = mod(p.z + time * speed + 23.0, 26.0) - 23.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_PointSize = clamp(scale * (0.02 + seed * 0.03) / max(dist, 0.5), 1.0, 22.0);
        vAlpha = (0.25 + 0.75 * seed) * smoothstep(0.4, 2.0, dist) * (1.0 - smoothstep(14.0, 24.0, dist));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.0, 1.0, d)) * vAlpha;
        gl_FragColor = vec4(color * a * 0.55, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return {
    points,
    update(time, height) { material.uniforms.time.value = time; if (height) material.uniforms.scale.value = height; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
