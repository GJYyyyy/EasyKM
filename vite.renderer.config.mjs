import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import Components from 'unplugin-vue-components/vite';
import { AntDesignVueResolver } from 'unplugin-vue-components/resolvers';

// 渲染进程：root 由 Forge 插件设为项目根目录，入口是根目录的 index.html，
// 它加载 /src/renderer/main.js。构建产物落在 .vite/renderer/main_window/。
export default defineConfig({
  plugins: [
    vue(),
    // Ant Design Vue 按需自动引入：模板里用到 <a-button> 等才打包对应组件。
    // importStyle: false —— Ant Design Vue 4.x 用 CSS-in-JS 按需注入样式，
    // 不需要在这里引入整包 CSS。
    Components({
      resolvers: [
        AntDesignVueResolver({
          importStyle: false,
        }),
      ],
    }),
  ],
});
