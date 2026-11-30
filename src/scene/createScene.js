import * as THREE from 'three';

export function createScene(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bb9c8);
  scene.fog = new THREE.Fog(0x9bb9c8, 24, 90);

  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 150);
  camera.position.set(0, 2, 5);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xd9edff, 0x52604c, 2.0));
  const sun = new THREE.DirectionalLight(0xffedcf, 3.2);
  sun.position.set(-12, 22, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -35;
  sun.shadow.camera.right = 35;
  sun.shadow.camera.top = 35;
  sun.shadow.camera.bottom = -35;
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x657d63, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(100, 100, 0x34483d, 0x50634f);
  grid.position.y = 0.012;
  grid.material.transparent = true;
  grid.material.opacity = 0.22;
  scene.add(grid);

  // A few visual landmarks make the empty prototype world easier to read.
  const colors = [0xc58b62, 0x718c9c, 0xc3b27a, 0x829b82];
  for (let i = 0; i < 12; i++) {
    const height = 1.5 + (i % 4) * 0.65;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, height, 1.4),
      new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.85 })
    );
    const angle = (i / 12) * Math.PI * 2;
    mesh.position.set(Math.cos(angle) * 12, height / 2, Math.sin(angle) * 12);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  return { scene, camera, renderer };
}
