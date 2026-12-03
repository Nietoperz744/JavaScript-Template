# Repo library

This folder is written by the dev server (`vite-plugin-library.js`) and is meant
to be committed. It holds everything the editor would otherwise keep only in one
browser's IndexedDB:

- `manifest.json` — the asset, custom material and texture records
- `editor-layout.json` — the current map layout
- `models/<assetId>/` — imported model bundles (`.glb` / `.gltf` + `.bin` + textures)
- `thumbnails/` — inventory previews
- `material-maps/<materialId>/` — custom MaterialVariant maps
- `textures/` — imported Texture/Decal images

Commit it after importing so another computer can `git pull` and keep working.
A static deployment serves this folder read-only; only `npm run dev` writes it.
