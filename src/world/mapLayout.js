/**
 * WORLD LAYOUT
 * Place inventory assets in the world here.
 *
 * position is the model's bottom-center point in Three.js world units.
 * rotation is in radians. scale multiplies the exported model size.
 * You can use the same assetId many times.
 */
export const WORLD_LAYOUT = [
  {
    id: 'test-part',
    assetId: 'my-map',
    position: [0, 0, -8],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  },

  // Examples:
  // { id: 'tree-1', assetId: 'tree', position: [5, 0, 3] },
  // { id: 'tree-2', assetId: 'tree', position: [9, 0, 3], rotation: [0, 1.2, 0] },
  // { id: 'house-1', assetId: 'house', position: [0, 0, -12], scale: [1, 1, 1] },
];
