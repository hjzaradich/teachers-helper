import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import path from 'node:path';

const page = (name: string) => path.resolve(__dirname, 'src/renderer', name);

export default defineConfig({
  main: {},
  // A sandboxed preload can only require 'electron', so everything else is bundled into it.
  preload: { build: { externalizeDeps: false } },
  renderer: {
    plugins: [react()],
    // The main window, and the small window of quick capture.
    build: { rollupOptions: { input: { index: page('index.html'), capture: page('capture.html') } } },
  },
});
