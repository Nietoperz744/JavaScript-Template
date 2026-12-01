import * as THREE from 'three';

let renderer = null;

function getRenderer(size) {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  return renderer;
}

/** Renders a small transparent preview of an already-normalised asset root. */
export function renderThumbnail(root, size = 160) {
  try {
    const preview = getRenderer(size);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x46505c, 2.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(3, 5, 4);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xcfe2ff, 1.1);
    fill.position.set(-4, 2, -3);
    scene.add(fill);

    const clone = root.clone(true);
    scene.add(clone);

    const bounds = new THREE.Box3().setFromObject(clone);
    if (bounds.isEmpty()) return '';
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(bounds.getSize(new THREE.Vector3()).length(), 0.001);

    const camera = new THREE.PerspectiveCamera(32, 1, radius / 200, radius * 200);
    camera.position.copy(center).add(new THREE.Vector3(1, 0.72, 1).normalize().multiplyScalar(radius * 1.55));
    camera.lookAt(center);

    preview.render(scene, camera);
    const dataUrl = preview.domElement.toDataURL('image/png');
    scene.clear();
    return dataUrl;
  } catch (error) {
    console.warn('[Assets] Could not render a thumbnail', error);
    return '';
  }
}

/** Downscales an image file to a small square preview. */
export function imageThumbnail(blob, size = 160) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        const scale = Math.max(size / image.width, size / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
        resolve(canvas.toDataURL('image/png'));
      } catch (error) {
        resolve('');
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('');
    };
    image.src = url;
  });
}
