
import { defineConfig } from 'vite';
import { libraryStorePlugin } from './vite-plugin-library.js';

// Optional: a signed-in Roblox session lets the proxy fetch assets that Roblox
// marks as private (your own uploads). Set it in the shell, never in the app:
// ROBLOX_COOKIE=<.ROBLOSECURITY value> npm run dev
const robloxCookie = process.env.ROBLOX_COOKIE;

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    strictPort: true,

    // Allow Cloudflare Tunnel
    allowedHosts: [
      'given-verification-determine-boards.trycloudflare.com',
    ],

    watch: {
      ignored: [
        '**/public/assets/library/**',
        '**/.git/**',
        '**/node_modules/**',
        '**/dist/**',
      ],
    },

    proxy: {
      '/roblox': {
        target: 'https://assetdelivery.roblox.com',
        changeOrigin: true,
        followRedirects: true,
        rewrite: (path) => path.replace(/^\/roblox/, ''),
        headers: robloxCookie
          ? { Cookie: `.ROBLOSECURITY=${robloxCookie}` }
          : {},
      },
    },
  },
  plugins: [libraryStorePlugin()],
});

