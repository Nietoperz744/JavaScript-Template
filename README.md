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
public/                 Static assets
src/
  game/                 Game setup and main loop
  physics/              Rapier physics world
  player/               Player movement and input
  scene/                Three.js scene construction
  ui/                   HUD and interface
  main.js               Application entry point
  style.css             Global styling
index.html              Browser page
vite.config.js          Vite configuration
```

## Controls

- **WASD** — move
- **Space** — jump
- **Mouse** — look around
- **Escape** — release the mouse

Click the game view to capture the mouse.

## Notes

This is a foundation, not a finished game. The initial player is a simple physics capsule and the scene uses procedural geometry so the project runs without external assets.

Physics is simulated separately from rendering. Rapier updates the physical player body; Three.js renders the scene and camera.

## Deployment

Run `npm run build`, then deploy the generated `dist/` folder to a static host such as GitHub Pages, Netlify, or Cloudflare Pages.
