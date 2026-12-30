const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');

module.exports = {
  packagerConfig: {
    asar: true,
    icon: './assets/icon.ico',
    // 将 C++ 子进程与硬件 SDK 的 DLL 作为原生资源放入 Resources/，
    // 主进程在打包后通过 process.resourcesPath 找到它们。
    extraResource: [
      './src/native/build/easymkm-native.exe',
      './src/native/build/gbild64.dll',
      './src/native/tessdata', // Tesseract 语言包（运行时从 exe 同目录 tessdata 加载）
      './assets/icon.png', // 托盘图标：asar 里没有项目文件，必须走 extraResource
      './skills/easykm', // 随应用分发的 Agent Skill（SKILL.md + references + SKILL-standalone.md）
    ],
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {},
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ["win32"], // 仅 Windows 免安装 zip
    },
    {
      name: '@electron-forge/maker-deb',
      config: {},
    },
    {
      name: '@electron-forge/maker-rpm',
      config: {},
    },
  ],
  plugins: [
    // Vite 插件：负责编译主进程、preload 和渲染进程（Vue3）。
    // 入口与输出的对应关系见根目录三个 vite.*.config.mjs。
    {
      name: '@electron-forge/plugin-vite',
      config: {
        build: [
          {
            entry: 'src/main.js',
            config: 'vite.main.config.mjs',
          },
          {
            entry: 'src/preload.js',
            config: 'vite.preload.config.mjs',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.mjs',
          },
        ],
      },
    },
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
