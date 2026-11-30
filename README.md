# Browser 3D Game

A browser-based 3D game starter built with **Three.js**, **Rapier**, **Vite**, and modern JavaScript.

## Requirements

- Node.js 20.19+ or 22.12+
- npm (included with Node.js)

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (usually http://localhost:5173).

## Useful commands

- `npm run dev` — start the development server
- `npm run build` — create the production build in `dist/`
- `npm run preview` — preview the production build locally

## Project layout

```
public/
  assets/
    models/                 Your reusable 3D asset inventory
      environment/
      characters/
      props/
    textures/
    audio/
src/
  assets/
    GLTFAssetLoader.js      Loads and normalizes imported models
    sceneAssets.js          Asset inventory: asset IDs and file paths
  world/
    mapLayout.js            World layout: which assets appear and where
  game/
  physics/
  player/
  scene/
  ui/
  main.js
  style.css
```

## Building maps with Roblox Studio and JavaScript

Think of `public/assets/` as your inventory and `src/world/mapLayout.js` as your map editor.

### 1. Add models to your inventory

Export a Part, Model, or group of map geometry from Roblox Studio as glTF/GLB. Put the complete export under `public/assets/models/`, organizing it into folders by type.

For example:

```
public/assets/models/
  environment/
    trees/tree.glb
    buildings/house.glb
    props/rock.glb
  blocks/
    grass.glb
    stone.glb
```

For a `.gltf` export, keep its referenced `.bin` and texture files in their exported relative folder structure. A `.glb` is often easier because it can contain the model data and textures in one file.

### 2. Register each asset once

Open `src/assets/sceneAssets.js` and add an entry to `ASSET_CATALOG`:

```js
export const ASSET_CATALOG = {
  tree: { url: '/assets/models/environment/trees/tree.glb' },
  house: { url: '/assets/models/environment/buildings/house.glb' },
  rock: { url: '/assets/models/environment/props/rock.glb' },
};
```

The key (`tree`, `house`, `rock`) is the asset ID you'll use in your map layout. The URL starts with `/assets/`, not `/public/assets/`.

### 3. Place assets in your world

Open `src/world/mapLayout.js` and add placements:

```js
export const WORLD_LAYOUT = [
  { id: 'tree-1', assetId: 'tree', position: [5, 0, 3] },
  { id: 'tree-2', assetId: 'tree', position: [9, 0, 3], rotation: [0, 1.2, 0] },
  { id: 'house-1', assetId: 'house', position: [0, 0, -12] },
  { id: 'rock-1', assetId: 'rock', position: [2, 0, -4], scale: [2, 2, 2] },
];
```

- `id` must be unique for each placed instance.
- `assetId` must match a key in `ASSET_CATALOG`.
- `position` is the model's **bottom-center point** in Three.js world units.
- `rotation` is in radians: `[x, y, z]`.
- `scale` is optional and defaults to `[1, 1, 1]`.
- You can place the same inventory asset many times with different positions, rotations, and scales.

### Automatic export positioning

Roblox exports preserve the original Roblox world coordinates inside the file. The loader automatically calculates the imported model's bounds and shifts it so its bottom-center aligns with the `position` in `mapLayout.js`. This means you can export an object from anywhere in your Roblox place; you do not need to manually compensate for its old Roblox coordinates.

The loader uses the model's bounding box after applying its rotation and scale. For irregular or very large models, the bottom-center anchor is the center of the overall bounding box, not necessarily a hand-authored pivot.

## Asset format and gameplay notes

- Prefer `.glb` for self-contained exports.
- Keep independently interactive objects separate where practical.
- Roblox scripts, constraints, collision behavior, and gameplay logic do not transfer automatically. Imported models are visual assets; add Three.js/Rapier behavior separately.
- Large models may need mesh optimization, compressed textures, or level-of-detail work before production.

## Controls

- **WASD** — move
- **Space** — jump
- **Mouse** — look around
- **Escape** — release the mouse

Click the game view to capture the mouse.

## Deployment

Run `npm run build`, then deploy the generated `dist/` folder to a static host such as GitHub Pages, Netlify, or Cloudflare Pages.
