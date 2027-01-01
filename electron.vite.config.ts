import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {},
  // A sandboxed preload can only require 'electron', so everything else is bundled into it.
  preload: { build: { externalizeDeps: false } },
  renderer: {
    plugins: [react()],
  },
});
