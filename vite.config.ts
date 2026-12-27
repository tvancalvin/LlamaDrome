import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the built renderer loads from file:// inside Electron.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
