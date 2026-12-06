import { defineConfig } from 'vite';

// 主进程：由 Forge 注入 build.lib.entry = src/main.js
export default defineConfig({
  build: {
    // 与 package.json 的 main 字段一致
    outDir: '.vite/build',
    // preload 也输出到同目录，不能清空
    emptyOutDir: false,
    // 主进程不压缩，便于阅读堆栈与断点
    minify: false,
    // 生成 sourcemap，主进程调试时能映射回源码
    sourcemap: true,
    rollupOptions: {
      // 只把 Electron 内置模块外置（运行时由 Electron 提供）。
      // electron-squirrel-startup 必须让 Vite 打包进 bundle：Forge 的 Vite 插件
      // 生成的 asar 不带 node_modules，若外置则运行时报
      // "Cannot find module 'electron-squirrel-startup'"（连同它的 debug 依赖）。
      external: ['electron', 'electron/main'],
    },
  },
});
