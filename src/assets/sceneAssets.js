/**
 * Register environment assets here.
 * Files placed in public/ are served from the website root:
 * public/assets/models/example/scene.gltf
 * becomes:
 * /assets/models/example/scene.gltf
 * Keep .gltf, .bin and texture files together in their exported folder.
 */
export const SCENE_ASSETS = [
  {
    id: 'my-map',
    url: '/assets/models/environment/my-map/Export.gltf',
    // This export contains one Roblox Part whose internal position is
    // (-395, 0.5, -124). Offset the root so the part appears near the player.
    position: [395, 0, 116],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  },
];
