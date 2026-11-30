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
    models/             glTF/GLB models
      environment/
      characters/
      props/
    textures/           Shared textures
    audio/              Sound files
src/
  assets/               glTF loader and asset manifest
  game/                 Game setup and main loop
  physics/              Rapier physics world
  player/               Player movement and input
  scene/                Three.js scene construction
  ui/                   HUD and interface
  main.js               Application entry point
  style.css             Global styling
index.html
vite.config.js
```

## Adding 3D models

1. Export your model from Roblox Studio as glTF, or export it from Blender as glTF 2.0.
2. In your local project, open `public/assets/models/`.
3. Create a descriptive folder, for example `environment/my-map/`.
4. Copy the complete export into that folder. For a `.gltf` export, keep its referenced `.bin` and texture files in the same relative folder structure. Do not copy only the `.gltf` file.
5. Open `src/assets/sceneAssets.js` and add an entry to `SCENE_ASSETS`:

```js
{
  id: 'my-map',
  url: '/assets/models/environment/my-map/your-exported-file.gltf',
  position: [0, 0, 0],
  rotation: [0, 0, 0], // radians
  scale: [1, 1, 1],
},
```

Replace `your-exported-file.gltf` with the exact filename. For a `.glb` file, use its `.glb` filename instead. The URL starts with `/assets/`, not `/public/assets/`.

Positions are in Three.js world units and rotations are in radians. The loader adds the model to the Three.js scene and enables mesh shadows. It logs loading errors in the browser console.

## Asset format notes

- Prefer `.glb` when you want one self-contained file.
- A `.gltf` export can reference separate `.bin` and texture files; preserve those files and their relative paths.
- Keep independently interactive objects separate where practical.
- Imported models are visual assets only. Roblox scripts, constraints, collision behavior, and gameplay logic do not transfer automatically. Add Three.js/Rapier behavior separately.
- Large models may need mesh optimization, compressed textures, or level-of-detail work before production.

## Controls

- **WASD** — move
- **Space** — jump
- **Mouse** — look around
- **Escape** — release the mouse

Click the game view to capture the mouse.

## Deployment

Run `npm run build`, then deploy the generated `dist/` folder to a static host such as GitHub Pages, Netlify, or Cloudflare Pages.
