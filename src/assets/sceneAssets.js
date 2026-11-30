/**
 * Register environment assets here.
 * Files placed in public/ are served from the website root:
 * public/assets/models/example/scene.gltf
 * becomes:
 * /assets/models/example/scene.gltf
 * Keep .gltf, .bin and texture files together in their exported folder.
 */
export const SCENE_ASSETS = [
  // Example:
  // {
  //   id: 'my-environment',
  //   url: '/assets/models/environment/my-environment/scene.gltf',
  //   position: [0, 0, 0],
  //   rotation: [0, 0, 0], // radians
  //   scale: [1, 1, 1],
  // },
  {
    id: 'test',
    url: '/assets/models/environment/test/Export.gltf',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  },
];
