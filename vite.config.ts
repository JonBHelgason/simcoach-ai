import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Use relative base so the built static PWA works cleanly on GitHub Pages,
// Cloudflare Pages, Vercel, or any subpath without extra config.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
  },
});
