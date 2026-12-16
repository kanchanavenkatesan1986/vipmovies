import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    // We want a clean build output
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    host: true,
    watch: {
      // Exclude local-only folders to avoid slow file watching / EBUSY conflicts
      ignored: ['**/auto-uploader/**', '**/anime/**', '**/_backups/**', '**/.wrangler/**', '**/dist/**', '**/node_modules/**']
    }
  }
});
