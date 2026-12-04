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
    mapLayout.js            Default world layout
    WorldEditor.js          Live in-browser editor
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
- **Shift** — sprint
- **Mouse** — look around
- **E** — interact with the object under the crosshair
- **Escape** — release the mouse

Click the game view to capture the mouse.

## Saving assets and materials across computers

Imported models, custom materials, textures and the map layout are kept in the
browser's IndexedDB, but the dev server also copies them into the repository:

```
public/assets/library/
  manifest.json            asset / material / texture records
  editor-layout.json       the current map layout
  models/<assetId>/        imported model bundles
  thumbnails/              inventory previews
  material-maps/<id>/      custom MaterialVariant maps
  textures/                imported Texture/Decal images
```

The first time the app starts with this build, everything already in the browser
inventory is copied into that folder automatically — no re-importing. After that
every import, edit and rename is mirrored there as you work.

To continue on another computer:

```bash
git add public/assets/library
git commit -m "Update asset library"
git push
```

Then `git pull` on the other machine and run `npm run dev`. The checked-in
inventory and layout load automatically; a layout already saved in the local
browser still takes priority, so local work is never overwritten.

This needs `npm run dev`, because only the Vite dev server can write files in the
project. A static deployment serves `public/assets/library/` read-only and falls
back to IndexedDB for new imports. Very large models can be moved to Git LFS if
the repository grows too big.

### Texture quality

Imported maps are stored and decoded at their original resolution — a
4096×4096 PNG stays 4096×4096 through IndexedDB, the repository library and the
graphics card. `src/assets/texturePipeline.js` owns the render side of that:

- colour maps upload as sRGB, normal / roughness / metalness maps as linear data;
- mipmaps and trilinear filtering are always on;
- anisotropic filtering is raised to the renderer's maximum (usually 16), which
  is what keeps floors and walls sharp when seen at an angle;
- only the material-ball preview decodes a capped 512 px copy, so browsing a
  large library does not allocate a 4K bitmap for every thumbnail.

The Material Manager prints each map's source resolution (`ColorMap · 64×64 ·
LOW RES`). Roblox's own map assets are often 64×64, and some are 4×4 flat
colours; when that number is small the blur is the source file, not the
renderer.

### Re-exporting Roblox materials at their real quality

Exporting geometry from Studio does not bring the material with it. A
SurfaceAppearance's maps are cloud assets, not files, so Studio's OBJ/glTF
export has nothing to write and produces a tiny black placeholder — commonly
32×32. That placeholder is what ends up in `material-maps/`, and importing it
again only brings the blur back.

The reliable path is to export the **asset ids** and let the app download the
real images:

1. Open the place in Studio and enable View → Command Bar.
2. Paste all of `tools/roblox-material-ids.lua` into it and press Enter. It
   prints one line per MaterialVariant and SurfaceAppearance
   (`Grass 2K: ColorMap 123 NormalMap 456 RoughnessMap 789 MetalnessMap 111`)
   and copies the same text to the clipboard.
3. In the app: EDIT MODE → Material Manager → ROBLOX IMPORT, paste that text
   into the box and press PULL FROM IDS. Each line becomes a MaterialVariant
   with every map downloaded at the resolution Roblox stores for it.
4. Or save the MaterialVariant / SurfaceAppearance instances with Studio's
   "Save to File" and open the `.rbxm` / `.rbxmx` here; SurfaceAppearance
   instances are read as materials and named after their part.

`PULL FROM IDS` accepts a plain image id, a texture-pack id (expands to all
four maps) or a Creator Store material-pack model id (the SurfaceAppearance
inside it is expanded). Resolution is whatever Roblox keeps for that asset:
recent uploads are stored up to 4096×4096, older packs are often capped at
1024×1024 — no export step can restore more than the asset holds.

## Deployment

Run `npm run build`, then deploy the generated `dist/` folder to a static host such as GitHub Pages, Netlify, or Cloudflare Pages.


## Live in-browser world editor

The website includes a lightweight scene editor (built with Three.js, not a game engine):

1. Start the website with `npm run dev`.
2. Press `Escape` if the mouse is captured by the game.
3. Click **EDIT MODE** in the top-right corner.
4. Click an imported object in the 3D view to select it.
5. Move it with the X/Y/Z buttons. Choose a movement step of 0.1, 0.5, 1, or 5 world units.
6. Use **CLONE** to duplicate the selected object, or **DELETE** to remove it.
7. Click **SAVE LAYOUT** when finished.

The editor updates the scene immediately. Saving stores the layout in this browser's local storage and downloads a `map-layout.json` backup. The browser cannot directly overwrite files in your project for security reasons. To make the layout part of the repository, copy the downloaded JSON array into `src/world/mapLayout.js` as the `WORLD_LAYOUT` array, then commit and push it.

The saved browser layout takes priority over the default `mapLayout.js` until the site's local storage is cleared. This means you can refresh the page without losing your edits on the same browser/device.

Current editor scope: select, move, clone, delete, and save already-registered assets. A visual inventory/spawn panel, rotation/scale gizmos, undo/redo, and physics collider editing are future improvements.


## Play menu and live map editor

On startup, the website presents **Play** and **Edit / Create New Map**.

- **Play** loads the current layout and enables first-person controls.
- **Edit / Create New Map** clears the current placed objects and starts a fresh map with a cube.
- Select an object by clicking it.
- Use the Three.js transform gizmo to drag its colored arrows.
- Choose Move, Rotate, or Scale in the editor panel.
- Create Cube, Sphere, Cylinder, Cone, or Plane primitives.
- Clone or delete the selected object.
- Changes are saved to browser local storage as you edit; **Save Layout** also downloads a JSON backup.

The editor uses Three.js TransformControls, not a game engine. Imported glTF/GLB assets are placed inside a wrapper group so moving the wrapper changes its world position without discarding the coordinate normalization applied to the exported model.

A new map is stored in this browser as you work. To share it with the repository, use the downloaded `map-layout.json` as the source for `src/world/mapLayout.js` or a future map-file import workflow.
