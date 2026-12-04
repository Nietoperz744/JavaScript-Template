import * as THREE from 'three';

let renderer = null;

const ANGLES = [
  [1, 0.72, 1],
  [0.35, 0.45, 1],
  [-0.8, 0.5, 0.6],
];

function createRenderer(size) {
  const canvas = document.createElement('canvas');
  const preview = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  preview.setPixelRatio(1);
  preview.setSize(size, size, false);
  preview.setClearColor(0x000000, 0);
  preview.outputColorSpace = THREE.SRGBColorSpace;
  preview.toneMapping = THREE.ACESFilmicToneMapping;
  preview.toneMappingExposure = 1.15;
  // A lost context leaves the shared renderer blank forever; start a new one.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (renderer === preview) renderer = null;
  });
  return preview;
}

function getRenderer(size) {
  if (!renderer) renderer = createRenderer(size);
  renderer.setSize(size, size, false);
  return renderer;
}

/**
 * How much of the frame the render actually covered. A preview that comes back
 * fully transparent is the "empty tile" users see, so it is retried from
 * another angle instead of being cached as a blank image.
 */
function coverage(preview, size) {
  try {
    const gl = preview.getContext();
    const pixels = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let filled = 0;
    for (let index = 3; index < pixels.length; index += 4 * 16) {
      if (pixels[index] > 8) filled += 1;
    }
    return filled / (pixels.length / (4 * 16));
  } catch {
    return 1;
  }
}

/** Renders a small transparent preview of an already-normalised asset root. */
export function renderThumbnail(root, size = 192) {
  let scene = null;
  try {
    const preview = getRenderer(size);
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x46505c, 2.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(3, 5, 4);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xcfe2ff, 1.1);
    fill.position.set(-4, 2, -3);
    scene.add(fill);

    const clone = root.clone(true);
    scene.add(clone);
    clone.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(clone);
    if (bounds.isEmpty()) return '';
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const center = sphere.center;
    const radius = Math.max(sphere.radius, 0.001);

    const camera = new THREE.PerspectiveCamera(32, 1, radius / 100, radius * 40);
    // Distance that just fits the bounding sphere, with a little breathing room.
    const distance = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.06;
    const direction = new THREE.Vector3();

    for (const angle of ANGLES) {
      direction.set(...angle).normalize();
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.lookAt(center);
      camera.updateMatrixWorld(true);
      preview.render(scene, camera);
      if (coverage(preview, size) > 0.002) {
        return preview.domElement.toDataURL('image/png');
      }
    }
    // Nothing visible from any angle: say so rather than caching a blank tile.
    return '';
  } catch (error) {
    console.warn('[Assets] Could not render a thumbnail', error);
    return '';
  } finally {
    scene?.clear();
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
