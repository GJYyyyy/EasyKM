import { defineConfig } from 'vite';

// preload：由 Forge 注入 build.lib.entry = src/preload.js
export default defineConfig({
  build: {
    outDir: '.vite/build',
    emptyOutDir: false,
    minify: false,
    sourcemap: true,
    rollupOptions: {
      // preload 运行在带 Node 集成的隔离上下文，electron 必须外置
      external: ['electron'],
    },
  },
});
