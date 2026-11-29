import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const isSingle = process.env.SINGLE_FILE === 'true' || mode === 'single';
  return {
    base: './',
    plugins: isSingle ? [viteSingleFile()] : [],
    build: {
      outDir: isSingle ? 'dist-single' : 'dist',
      assetsInlineLimit: isSingle ? 100000000 : 4096,
      chunkSizeWarningLimit: 1200,
    },
  };
});
