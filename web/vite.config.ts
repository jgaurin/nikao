import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:3000', '/manifest.webmanifest': 'http://localhost:3000' },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    // Trois fichiers : l'app du client (gardée sur le téléphone dès la première visite), l'espace du coach, le site public
    // (voir web/src/lib/parts.ts). scripts/build-sw.ts refuse un build trop lourd pour le téléphone d'un client.
    rollupOptions: { output: { chunkFileNames: (chunk) => `assets/${chunk.facadeModuleId?.replaceAll('\\', '/').match(/src\/(coach|public)\/index/)?.[1] ?? chunk.name}-[hash].js` } },
  },
});
