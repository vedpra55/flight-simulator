import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained HTML file: easy to host anywhere, or just double-click.
export default defineConfig({
  base: './', assetsInclude: ['**/*.bin'],
  plugins: [viteSingleFile()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
