import { defineConfig } from 'vite';

// Optional: a signed-in Roblox session lets the proxy fetch assets that Roblox
// marks as private (your own uploads). Set it in the shell, never in the app:
//   ROBLOX_COOKIE=<.ROBLOSECURITY value> npm run dev
const robloxCookie = process.env.ROBLOX_COOKIE;

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Roblox's CDN does not send CORS headers, so textures are fetched from
      // the dev server and streamed back same-origin. Used by robloxAssets.js.
      '/roblox': {
        target: 'https://assetdelivery.roblox.com',
        changeOrigin: true,
        followRedirects: true,
        rewrite: (path) => path.replace(/^\/roblox/, ''),
        headers: robloxCookie ? { Cookie: `.ROBLOSECURITY=${robloxCookie}` } : {},
      },
    },
  },
});
