import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    // The control pane ships inside the desktop bundle and loads from disk, so Vite's 500 kB
    // network-transfer advisory does not apply. Keep a ceiling so unexpected growth still warns.
    chunkSizeWarningLimit: 600,
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    exclude: ['refs/**', 'node_modules/**', 'dist/**'],
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // Keep the watcher out of cargo's build output (EBUSY on Windows) and vendored repos.
      ignored: ['**/src-tauri/**', '**/refs/**'],
    },
  },
});
