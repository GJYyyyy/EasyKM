# EasyKM

基于 Electron 的键鼠自动化工具。C++ 层封装硬件 SDK、全局键鼠录制钩子与 Win32 备用实现，Electron 负责界面、脚本执行与进程管理。当前版本为 `3.8.0`，在 2.1.1 对齐 Win32 与 gbil 后端鼠键参数和移动轨迹行为的基础上，新增自定义脚本编程命令体系：变量、调试弹窗、判断、switch 分支、循环与条件即时查询，并提供取点取色、脚本编辑撤回/重做、变量名搜索选择、条件三栏布局等编辑体验；3.5.0 新增简洁/常规脚本界面、自启动与脚本存放目录设置、脚本导入导出，并进一步对齐 gbil 与 Win32 后端语义；3.6.0 新增取点取色目标窗口选择与窗口控制、窗口内坐标与相对取点颜色、鼠标移动模式与 Win32 轨迹对齐、全局窗口基点与落点偏移、获取窗口基点、贝塞尔过冲修正、等待随机延时、最长脚本运行时间与随机长等待，并改善高 DPI 坐标、长耗时移动停止与 gbil 贝塞尔水平移动的稳定性；同时新增以 `EasyKM.exe` 子命令形式提供的本机 CLI、仅本机可访问的随机端口控制接口，以及配套的 Agent Skill（`skills/easykm`）；3.7.0 新增函数脚本与返回/调用命令、启动与查询程序、本地 HTTP 日志服务、循环每轮等待、中文变量与参数名、程序下拉选择、命令多选与批量禁用/启用、分支子块折叠、组合条件树（且/或任意嵌套）与相对取点颜色，统一窗口基点与相对坐标语义，并完善本机 CLI、控制接口与 Agent Skill；3.8.0 新增图像识别能力：区域对象与图片对象、取区域图片、文字识别（Windows 内置离线 OCR）、搜索图片位置及各自相对变体，条件新增图片相等 / 不等 / 相似 / 不似比较，脚本图片随脚本目录保存并随 zip 导入导出，并同步完善命令 schema 与 Skill 文档。开发版进一步支持全局快捷键组合键：Ctrl / Alt / Shift 可叠加，主键支持 F1–F12、A–Z、0–9，默认改为两键组合（`Ctrl+Alt+F5`–`Ctrl+Alt+F9`），并继续兼容旧的单个 F1–F12 配置；设置页新增「启动日志」开关（默认关闭，仅开启时实时启动 HTTP 日志服务并启用日志端口），并按组添加分隔线，同时修复高 DPI 下设置窗口未居中、超出屏幕与宽度异常的问题。

## 项目结构

```
index.html                Vite HTML 入口（渲染进程根，加载 /src/renderer/main.js）
vite.main.config.mjs      主进程 Vite 构建配置（输出到 .vite/build/main.cjs）
vite.preload.config.mjs   preload Vite 构建配置（输出到 .vite/build/preload.cjs）
vite.renderer.config.mjs  渲染进程 Vite 配置（Vue3 + Ant Design Vue 按需引入）
forge.config.js           Forge 配置：Vite 插件 + native 资源打包 + makers + fuses
src/
├── main.js              Electron 主进程：窗口、IPC 注册、模块装配、CLI 模式分流与本地控制接口接入
├── preload.js           向渲染进程暴露 window.easykm API
├── main/
│   ├── initEasyKM.js     C++ 子进程生命周期、JSON-RPC 与 native 事件订阅
│   ├── baseScript.js     基础连点与自定义 AST 脚本的统一执行器
│   ├── customScripts.js  自定义脚本文件存储、校验、CRUD、图片对象管理与导入导出
│   ├── logServer.js      本地 HTTP 日志服务（内存记录 native 输入/输出并网页实时展示）
│   ├── recorder.js       录制事件转 AST（按下/释放、滚轮、定位、等待）
│   ├── cli.js            命令行入口（EasyKM.exe 子命令解析、JSON 输出、转发控制接口）
│   ├── controlServer.js  本机控制接口服务端（127.0.0.1 随机端口 + control.json 令牌）
│   ├── controlClient.js  本机控制接口客户端（CLI 读取 control.json 并调用）
│   ├── controlHandler.js 控制接口操作分发（op → 主进程现有能力）
│   ├── scriptValidate.js 脚本离线静态校验器（供 validate / create / update 使用）
│   ├── commandCatalog.generated.json  由命令目录生成的机器可读 schema
│   ├── commandDialog.js  脚本弹窗命令通道（渲染层/CLI 响应）
│   └── singleInstance.js 单实例协调（含隔离 userData 模式）
├── renderer/             Vue3 界面
│   ├── main.js           Vue createApp 入口
│   ├── router.js         Hash 路由
│   ├── functions/commandCatalog.js 友好命令目录、参数字段与摘要
│   ├── components/       新增脚本、录制脚本、命令参数、脚本设置 Modal
│   ├── views/            首页、连点、设置与自定义脚本页面
│   └── App.vue           根组件
└── native/              C++ 子进程
    ├── CMakeLists.txt
    ├── CMakePresets.json
    ├── build.ps1         环境注入 + 构建脚本
    ├── vcpkg.json        fmt + nlohmann-json + OpenCV（core / imgproc / imgcodecs，PNG 静态链接）
    ├── gbil/             第三方键鼠 SDK（gbil.h 为 UTF-8-BOM 编码）
    ├── src/              backend 抽象 / gbil 动态加载层 / Win32 后端 / 录制钩子 / 图像识别 / OCR / JSON-RPC 主循环 + 探针
    │   ├── gbil_api.h/.cpp   gbild64.dll 运行时 LoadLibrary + 函数指针表
    │   ├── recorder.h/.cpp   WH_KEYBOARD_LL / WH_MOUSE_LL 全局键鼠录制
    │   ├── imageTools.h/.cpp 定格区域/实时区域转 PNG、图片比较（相等/相似度）、区域模板匹配
    │   ├── ocrTools.h/.cpp   Windows 内置 OCR（Windows.Media.Ocr，C++/WinRT）
    │   └── main.cpp          含 --probe 探针模式与后端选择逻辑
    └── build/            编译产物（已 gitignore）
scripts/
└── export-command-schema.mjs  从 commandCatalog.js 生成 commandCatalog.generated.json 与 Skill 命令参考
skills/easykm/          Agent Skill：EasyKM 使用手册（SKILL.md + references + scripts/check-install.mjs）
```

> `.vite/` 是 Vite 构建产物目录（已 gitignore）。`package.json` 的 `main` 指向 `.vite/build/main.cjs`（Forge 的 Vite 插件把主进程与 preload 产物输出为 `.cjs`，渲染进程仍是 `.vite/renderer/main_window/index.html`），由 `@electron-forge/plugin-vite` 在 `npm run start` / `package` / `make` 时自动生成，**不要**手写或修改该目录。主进程里 preload 路径也相应是 `preload.cjs`。

## 构建

### 前置条件

- VS 2022 BuildTools（含 C++ 工具链），安装在 `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools`
- vcpkg 位于 `D:/vcpkg`，环境变量 `VCPKG_ROOT=D:/vcpkg`
- Node.js + npm（Electron Forge）

若 VS 或 vcpkg 路径不同，修改 `src/native/build.ps1` 开头两行与 `src/native/CMakePresets.json` 的 `VCPKG_ROOT`。

### 构建 C++ 子进程

```bash
npm run build:native
```

该命令调用 `build.ps1`：先用 `Enter-VsDevShell -Arch amd64` 注入 MSVC 环境，再执行 `cmake --preset=msvc-ninja` 与 `cmake --build --preset msvc-ninja-build`。产物位于 `src/native/build/easymkm-native.exe`，`gbild64.dll` 会自动复制到同目录。

**CRT 与依赖库全部静态链接**（`CMakeLists.txt` 的 `CMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded$<$<CONFIG:Debug>:Debug>`，vcpkg triplet 为 `x64-windows-static`）。这样 exe 不依赖 `MSVCP140.dll` / `VCRUNTIME140.dll` / `VCRUNTIME140_1.dll` / `api-ms-win-crt-*.dll`，未安装 VC++ 2015-2022 Redistributable 的目标机也能直接运行；`fmt`、`nlohmann-json` 与 OpenCV（`core` / `imgproc` / `imgcodecs` 及 zlib、libpng 等）同样静态链接进 exe，不再分发 `fmt.dll` 或 OpenCV DLL。引入 OpenCV 后 exe 体积明显增大（首次配置需编译 zlib → libpng → OpenCV，耗时较长），但安装包仍无需附带任何运行库 DLL。**首次切换 static triplet 或新增静态依赖时 vcpkg 会重新编译相关端口，耗时属正常现象。**

> 本机 vcpkg 端口构建环境会剥离外层的 `INCLUDE`/`LIB` 且找不到 SDK 的 `rc.exe` / `mt.exe`（Windows Kits 路径含空格，相关工具又被安全策略限制注册表访问）。此时可把 SDK 的 `rc.exe`、`rcdll.dll`、`mt.exe` 复制到 vcpkg 的 ninja 工具目录（该目录在端口 PATH 中），并通过 `VCPKG_OVERLAY_TRIPLETS` 指定 triplet，用无空格的目录联接路径在 `VCPKG_C_FLAGS`/`VCPKG_LINKER_FLAGS` 中补齐 SDK 头文件与库目录。

**无需**用特殊的 bat 启动 VS Code——环境注入在构建脚本内部完成。

> ⚠️ **构建命令必须单独手动运行**：`npm run start` / `npm run package` / `npm run make` 都**不会**自动触发 `build:native`。改完 C++ 代码后必须先执行一次 `npm run build:native`，再运行 Electron 命令，否则会用到旧 exe。
>
> 输出 `ninja: no work to do.` 表示源文件没有变化、无需重新编译，属于正常成功；只有修改了 `.cpp`/`.h` 后重新构建，exe 时间戳才会更新。

### 运行 Electron

```bash
npm run start          # 开发模式
npm run package        # 打包（含 easymkm-native.exe 与 gbild64.dll）
npm run make           # 生成安装包
```

> ⚠️ **打包时 `node_modules` 不会被打进 asar**：Forge 的 Vite 插件假定所有主进程依赖都已被 Vite 打包进 `main.cjs`，产物 asar 里只有 `.vite/` 和 `package.json`。因此 `vite.main.config.mjs` 的 `external` **只能放 Electron 内置模块**（`electron`、`electron/main`）；像 `electron-squirrel-startup` 这类普通依赖一旦外置，打包后运行就会报 `A JavaScript error occurred in the main process / Cannot find module 'electron-squirrel-startup'`。现在它连同其 `debug` 依赖一起被打包进 bundle。同理，日后新增运行时依赖时不要随意加进 `external`。

三个命令都会由 `@electron-forge/plugin-vite` 先编译主进程、preload 和渲染进程，再启动/打包，无需单独手动构建前端。渲染层用 Vue3 + Vite，`Ant Design Vue` 通过 `unplugin-vue-components` 按需自动引入（模板里用到 `<a-button>` 等才打包对应组件，无需手写 import）。

**native exe 与前端构建是两套独立链路**：Vite 只负责 JS/Vue，C++ exe 仍需按上文单独执行 `npm run build:native`。

native exe 的定位（见 `src/main/initEasyKM.js`）：

- **开发模式**：不能用 `__dirname`——Vite 把主进程打包到 `.vite/build/`，`__dirname` 指向那里而不是 `src/main`。改用 `app.getAppPath()`（项目根目录）定位 `src/native/build-debug/` 与 `src/native/build/`；两者都存在时**选择修改时间较新的那个**（避免只重编了一边时误用旧构建），日志打印所选类型与构建时间。
- **打包模式**：`forge.config.js` 的 `extraResource` 把 `easymkm-native.exe`、`gbild64.dll` 放到 `Resources/` 根目录，主进程通过 `process.resourcesPath` 定位。两个文件缺一不可：`gbild64.dll` 缺失不会导致启动失败（会静默降级 Win32），但插了硬件的机器就用不上 gbil 后端了。`fmt` 和 CRT 都已静态链接进 exe，不需要 `fmt.dll`，也不依赖目标机的 VC++ 运行库。

### 渲染层：Vue3 + Vite

- 渲染进程入口是**项目根目录**的 `index.html`（这是 `@electron-forge/plugin-vite` 的约定，它把 Vite 的 `root` 设为项目根），加载 `/src/renderer/main.js`，再挂载 `App.vue`。
- `main.js` 的 `webPreferences.preload` 在源码里指向 `preload.js`，但 Vite 打包后产物是 `.vite/build/preload.cjs`，所以源码中也写成 `preload.cjs` 才能对上。主进程产物 `main.cjs` 同理（`package.json` 的 `main` 字段指向它）。
- Ant Design Vue 用 `unplugin-vue-components` 自动按需引入：模板里写 `<a-button>`、`<a-card>` 等即可，**无需手写 import**；`importStyle: false` 让组件样式由 4.x 的 CSS-in-JS 按需注入，不打包整包 CSS。`message` 这类函数式 API 不走自动引入，需用时再单独处理。
- HMR：开发模式下主进程通过 `MAIN_WINDOW_VITE_DEV_SERVER_URL` 加载 dev server（由 Vite 插件注入）；打包模式通过该插件注入的 `MAIN_WINDOW_VITE_NAME` 加载 `.vite/renderer/main_window/index.html`。`index.html` 的 CSP 放开了 `ws:`/`localhost` 以允许 HMR，以及 `unsafe-inline` style 以允许 CSS-in-JS。
- 调试映射：Vite 模式下渲染进程 `webRoot` 指向项目根（`.vscode/launch.json` 已调整），sourcemap 才能定位到 `src/renderer/*.vue`。

## 窗口行为、单实例与启动提示

- **窗口自适应**：主窗口按当前页面内容尺寸调整并居中；隐藏或最小化后恢复会重新居中。设置页与取点取色窗口**只在打开时居中**，最小化后恢复不会重新计算位置；设置页首次按内容自适应时会用新的外框尺寸重新居中（高 DPI 缩放下同样按目标尺寸计算，避免沿用旧窗口尺寸而偏移）；取点取色窗口为固定初始尺寸（420×900 DIP，按主显示器工作区居中）。
- **设置页限高与滚动**：设置页内容高度小于屏幕工作区时，窗口按内容高度贴合；内容超出屏幕时，主进程按「窗口外框尺寸」钳制到当前显示器工作区以内（高度与宽度都不超出工作区，并保留完整标题栏与边框），页面在自身容器内纵向滚动，不出现根文档滚动条。尺寸通过一次 `setBounds` 同时设置位置与外框大小，避免高 DPI 下先改内容尺寸再读旧窗口尺寸造成没居中或超出屏幕。保存设置等后续内容尺寸变化只调整窗口大小、保持在原位置附近，并确保窗口不会越出工作区。
- **本地 HTTP 日志服务（启动日志 / 日志端口）**：EasyKM **不在程序启动时自动开启日志服务**，每次启动默认关闭；设置页「启动日志」开关默认关闭，只有在开启时才会实时启动本地 HTTP 服务（不写日志文件），关闭开关立即停止服务并释放端口。仅在「启动日志」为开启状态时「日志端口」才可编辑，关闭时置灰不可用。服务在内存中记录 `easymkm-native.exe` 的输入/输出/标准错误，日志仅在内存中保留最近 3000 条，网页每约 300ms 轮询刷新，支持暂停刷新、清空页面与自动滚动开关；页面按「主进程 → native 请求 / native → 主进程响应 / native 主动事件 / stderr / 系统消息」分色显示，并配对显示 RPC 方法名与结果。开启时使用「日志端口」（默认 `4466`，范围 `1024–65535`）探测可用端口：被占用则依次加 1（4466 → 4467 → 4468 …）直到找到可用端口并写回设置；修改端口后立即重新探测并保存，被占用时同样顺延到最近可用端口并提示（脚本运行中不可修改）。开启后设置页列出 `http://127.0.0.1:<端口>/` 与本机局域网地址；服务监听所有 IPv4 网卡且无访问令牌，局域网内其它设备可访问（系统防火墙可能弹窗询问）。应用退出时随主进程关闭服务。
- **单实例**：应用启动时通过 `%APPDATA%\EasyKM\instance.lock` 协调，开发模式（`electron.exe`）同样生效；同一时间只保留一个实例运行。版本比较按数字分段进行：
  - 已有更旧版本的 EasyKM（含没有锁逻辑的 3.4.0 及更早版本，通过进程枚举兜底）或同版本实例时，先请求其退出并接管启动；同版本时默认关闭旧实例、使用本次启动的实例。
  - 已有更高版本的实例运行中时，本次启动直接退出，保留高版本实例。
  - 旧实例优先通过写入 `shutdown.request.json` 请求优雅退出（低权限实例也能让管理员实例自行退出）；超时后用 `taskkill` 结束；仍无法关闭时尝试通过 UAC 以管理员模式重新启动自身接管。
  - 若旧实例在等待期内未退出且 `taskkill` 也无法结束（例如权限不足），且 UAC 提权被取消或启动失败，则当前实例不启动主窗口，弹窗提示先手动退出正在运行的 EasyKM；不会强行双开。
- **管理员启动提示**：打包版每次进程启动时检测当前是否管理员权限；非管理员时主窗口弹出「当前以普通权限运行」提示框，提供「保持现状」与「以管理员模式重启」。提示期间主窗口会临时撑到能完整容纳弹窗的尺寸并居中显示，关闭后恢复按页面内容自适应（避免首页内容较小时弹窗被窗口裁切）。取消 UAC 或提权失败时保持当前实例运行并提示错误。开发模式不弹出该提示，默认保持启动开发环境（如 VSCode / 终端）的权限，避免提权重启导致调试器断链。不强制以管理员运行，也没有在打包清单中声明 `requireAdministrator`。
- **跟随系统启动**：设置页提供「跟随系统启动」开关，默认关闭，仅打包版生效（开发模式禁用并提示）。开启后通过 Electron `setLoginItemSettings` 写入当前用户的 Windows 登录启动项，参数带 `--hidden`；登录自启时隐藏主窗口并驻留托盘，不弹出非管理员启动提示，托盘左键可正常打开窗口。每次启动都会按配置重新同步一次登录启动项路径，避免 Squirrel 升级后仍指向已清理的旧 `app-<版本>` 目录。
- **取点取色：目标窗口、窗口控制与窗口内坐标**：取点取色窗口顶部新增「目标窗口」下拉框（可搜索、按进程名/标题排序、可清除），默认空选项表示截全屏；列表由 native `listwindows` 枚举可见顶层窗口（排除自身、cloaked、工具窗口与 shell 窗口），窗口信息与操作走 native `getwindowinfo` / `windowactivate` / `windowmove` / `windowstate` / `windowclose`。选中窗口后：
  - 取色窗口提供「激活 / 移到 0,0 / 还原 / 最小化 / 最大化 / 关闭」按钮；移动按 DWM 可见外框对齐，使基点与可见左上角一致。
  - 截屏使用屏幕裁剪（native `freezescreen` 支持矩形区域）：截取目标窗口的 DWM 可见外框矩形；截屏前临时隐藏 EasyKM 自身可见窗口（先置透明再隐藏，等待约 350ms 让 DWM 完成隐藏），等抓屏、整体视图生成与状态回传全部完成后才恢复显示，避免截入自身窗口或出现半透明残影；全屏截屏同样先隐藏自身窗口，不改动目标窗口。目标窗口已最小化时给出提示要求先手动恢复；被其它窗口遮挡时截到的是屏幕实际可见内容（屏幕裁剪模式限制，后续可扩展 WGC）。
  - 底部在「屏幕坐标对象 / 颜色对象」之外新增「窗口基点坐标对象」（窗口可见外框左上角的屏幕坐标）与「窗口内坐标对象」（`{"x":当前x-基点x,"y":当前y-基点y}`），均可复制。截屏态基点锁定在截屏瞬间，实时态基点随目标窗口位置刷新。复制内容可直接用于脚本：「窗口基点坐标对象」粘贴到「设置窗口基点」的对象；「窗口内坐标对象」可作为变量（值为整数 `{x,y}` 的坐标对象）用于「相对基点移动鼠标」或「相对取点颜色」的窗口内坐标。
  - 窗口截屏时初始准星若在目标窗口外会自动落到窗口中心，方向键/整体视图点击/微调均钳制在快照范围内。
  - 权限与限制：目标窗口为管理员程序而 EasyKM 非管理员时受 UIPI 限制；独占全屏/DirectX/DRM 可能截到黑屏；最小化窗口的矩形为还原位置仅供参考。当前实现为屏幕裁剪，被遮挡窗口的按窗口截取（WGC）为后续增强。
  - **取区域取图片**：窗口顶部新增「取图模式」单选（默认「取点取色」/「取区域取图片」），切换后标题同步变化。区域模式下，把准星移到区域一角点「设为起点」、移到对角点「设为终点」（可重选或「清除选区」），起点（绿）、终点（蓝）与矩形框会同时显示在整体视图和放大镜里（放大镜内按像素格高亮选区并标出落在视野内的起点/终点）。底部输出「屏幕区域对象」`{"x1":..,"y1":..,"x2":..,"y2":..}`（整数物理像素、含两端点，自动规范化为 x1≤x2、y1≤y2）；点「复制」把定格画面中该区域裁成临时 PNG 并自动复制「图片对象」`{"imgName":"img_xxx.png"}`（同一选区多次点击「复制」复用同一张临时图片，不会重复生成文件；选区变化或重新截屏后才会重新生成）。选中目标窗口时还会输出「窗口内区域对象」（屏幕区域坐标减去窗口基点）。每次重新截屏、切回实时态或切换目标窗口都会清空选区。取点模式原有的屏幕坐标对象 / 颜色对象 / 窗口内坐标对象保持不变。整体视图直接使用定格位图的原分辨率 PNG（不再缩略），窗口最大化后依然清晰；移动准星只传版本号，不重复传输整张图。

## 自定义脚本

首页的「自定义脚本」进入管理页。每个脚本保存为一个 JSON 文件，内部采用可扩展的命令 AST；当前支持键盘、鼠标、等待、状态查询、键鼠参数设置、编程流控（变量、参数、函数调用、组合条件、return、注释、命令禁用）等命令。

- **存储位置**：默认统一使用 `%APPDATA%\EasyKM\scripts\`（即 Electron `userData\scripts\`），安装版、免安装版（zip）与开发模式共享同一份脚本。设置页「脚本存放目录」显示当前生效目录与默认目录，可通过系统目录选择器改为其它目录，也可「恢复默认」；更改后立即把当前目录的脚本文件迁移到新目录（目标目录已有同 ID 脚本时保留 `updatedAt` 较新的一份，其它文件合并；复制失败会回滚并保持原目录不变，脚本运行或录制期间不能更改）。自定义路径保存在 `settings.json` 的 `scriptsDir`，为空表示默认目录。首次使用默认目录启动时还会自动把旧目录 `%LOCALAPPDATA%\EasyKM\scripts\` 以及 zip 版 exe 同级 `scripts\` 中的脚本迁入统一目录（同 ID 以 `updatedAt` 较新者为准），覆盖升级或切换分发方式都不会丢脚本。
- **唯一标识**：脚本只按 ID 唯一标识，存储与选中状态不再区分来源；重名在新增、改名和录制时统一校验。
- **编辑方式**：点击命令行之间的虚线定位插入位置；命令可插入、再次编辑、删除和拖拽排序。所有修改自动保存，不提供手动保存按钮。命令区高度随窗口最大化动态扩展，超出后在命令区内部滚动。
- **视图模式**：命令区顶部右侧可切换「简洁 / 常规」，为同一份命令 AST 的两种渲染方式，切换不会改动命令顺序、参数或执行结果，偏好保存在 `settings.json` 的 `commandViewMode`（默认 `normal`，脚本运行中也可切换）。
  - **常规界面**：沿用一行一条命令的展示方式，小图标沿用简洁界面同一批图形与分类配色，具体参数仍写在命令行文字里。
  - **简洁界面**：无长参数的键鼠动作、三种移动命令与等待命令显示为横向紧凑命令块并自动换行；带子命令块的分支、变量、输入字符串、查询、设置、弹窗及 `break` / `continue` 仍独占整行，分支内部的子命令块同样按简洁样式渲染。命令块内为「图标 + 纯文字参数」组合（如键名、滚动格数、坐标、`500ms`），参数不套色块；键盘图标为红色、鼠标为青色、其它为琥珀色，同一图标在两种视图中只差尺寸。
  - **交互一致**：命令块与命令行都可左键直接拖拽排序（可跨类型、跨简洁块与复杂行），右键调出「编辑 / 复制 / 删除」，块前竖线（常规界面为横向虚线）点击后仍弹出原有命令级联框用于就地插入。悬停命令块可看到完整中文说明；脚本运行中禁止拖拽与编辑，但允许切换视图。
- **命令多选与批量操作**：点击命令行（或简洁模式命令块）左侧的序号按钮即可选中该命令，选中样式跟随命令自身的分类配色：边框与序号底色取该命令的分类色（键盘红、鼠标青绿、等待/其它橙、分支紫），背景为该分类更重一档的淡底色，无分类命令改用深灰边框与加深的浅灰底（简洁模式命令块同样适用）。普通点击只选中当前这一条，再次普通点击已选中的命令会取消它的选中（多选时只取消这一条，其余保留）；按住 `Ctrl` 再点序号可逐条加选/取消，按住 `Shift` 再点序号会按当前界面可见顺序从上次选中项连选到目标（被折叠块隐藏的命令不参与连选）。选中至少一条命令后，工具栏「操作（已选 N）」下拉按钮启用，菜单包含：
  - 「复制」：复制所选命令（只取顶层选中项，祖先被子孙同时选中时不重复复制其子块），插入菜单中出现「粘贴已复制的 N 条命令」，一次全部插入。
  - 「禁用 / 启用」：按当前选中项状态启用对应菜单项（选中项全部已禁用时「禁用」置灰，全部未禁用时「启用」置灰）；两者都不影响选中状态，可连续操作。
  - 「删除」：删除所选命令（祖先被删时整棵子块一并删除），不弹确认框，提示「已删除 N 条命令，可撤回（Ctrl+Z）」。
  - 选中集合只含当前脚本内的命令；切换脚本、撤回/重做、删除命令后会清空选中；折叠某个分支子块时，被隐藏的命令自动从选中集合移除。
- **禁用命令**：命令对象可带布尔字段 `disabled: true`（通过「操作 → 禁用 / 启用」设置或清除，清除时直接删去该字段），语义类似 IDE 的注释代码块：执行器 `executeCommandList` 遇到被禁用命令直接跳过（分支类命令被禁用时其整棵子块一并跳过），不改变 `lastResult`、不触发随机长等待的命令数统计；被禁用命令在常规界面显示「已禁用」标签并灰化、删除线、虚线边框，简洁模式命令块同样灰化，其子块整体弱化显示；禁用只是运行期跳过，仍可继续选中、复制、删除或编辑命令参数。离线校验只要求 `disabled` 为布尔值。
- **分支子块折叠**：`if` / `ifElse` 的条件成立 / 条件不成立子块、`while` / `for` 的循环体以及 `switch` 的每个 `case` / 默认分支标题栏带可点击的折叠三角（`aria-expanded` 标记展开态），点击即折叠或展开该子块，折叠后标题栏显示「已折叠 · N 条」；折叠只是编辑器视图状态，不写入脚本 JSON、不影响执行与校验，也不影响块外命令的拖拽与插入线。折叠状态下子块内的命令不再渲染、不参与 `Shift` 连选，切换脚本时折叠状态重置。
- **命令分类**：主动按键、释放、移动鼠标等操作归入「键盘命令 / 鼠标命令」；「图像识别」包含取点颜色 / 相对取点颜色、取区域图片 / 相对取区域图片、文字识别 / 相对文字识别、搜索图片位置 / 相对搜索图片位置（取点颜色从「其它命令」移入，与取区域图片对等：一个读取指定点位颜色对象，一个截取指定区域的临时图片对象）；「图像识别」分组图标为眼睛，分组下所有命令统一使用放大镜图标。状态查询、等待和参数配置归入「其它命令」。命令选择使用 Cascader，一级分类、二级具体命令，支持悬停展开。
- **变量与参数命名**：`设置变量`、`设置参数`、`for` 计数变量、各取值来源变量、取色/坐标变量及函数调用参数名均支持中文：首字符可为英文字母、中文或下划线，后续可接英文字母、中文、ASCII 数字或下划线；不能以数字开头，`lastResult` 为内置保留名。弹出信息框文本中的 `${变量名}` 插值同样支持中文变量名。
- **鼠标移动命令**：界面上统一为「移动鼠标到」入口，参数弹窗内可选择三种移动方式，保存时写入对应的 AST 类型：
  - 「移动鼠标到」（`moveMouseTo`）：按屏幕坐标移动，沿轨迹分步到达，移动延时/速度/模式均生效；落点随机偏移由全局「设置鼠标落点偏移」统一控制（默认 `0` 即精确落点）。
  - 「相对基点移动鼠标」（`moveMouseRelativeToBase`）：参数弹窗内只设置「窗口内坐标」，实际目标 = 全局设置的窗口基点 + 窗口内坐标（窗口内坐标以窗口基点为原点）；换算成屏幕坐标后交给与「移动鼠标到」相同的执行入口，轨迹与移动延时/速度/模式一致，同样受落点随机偏移影响。使用前需先在脚本内用「设置窗口基点」命令设置窗口基点，未设置时执行会报错中止。参数弹窗的「移动方式」下拉中排第二。
  - 「相对鼠标移动鼠标」（`moveMouseRelative`）：相对当前鼠标位置位移，瞬时到位、没有轨迹，移动速度与移动模式对它无效，也不受落点随机偏移影响。参数弹窗的「移动方式」下拉中排最后。
  - 原「设置鼠标位置」命令已合并入「移动鼠标到」（两者实现等价），旧脚本中的该命令编辑后会自动转为 `moveMouseTo`。
  - 坐标支持三种来源（「坐标来源」下拉选项依次为「单独填写 X/Y / 变量 / 对象」）：单独填写 X/Y（原方式，兼容无 `coordSource` 字段的旧脚本）、变量（选择此前变量中值为整数 `{x,y}` 对象的变量）、对象（直接填写 `{"x": 100, "y": 200}` 形式的 JSON 文本）；对象与变量在执行前校验，变量未定义或格式不合法会报错并中止脚本。「设置窗口基点」与「相对基点移动鼠标」的窗口内坐标都支持这三种来源；取点取色窗口复制的「窗口基点坐标对象」可直接粘贴为「设置窗口基点」的对象，「窗口内坐标对象」可直接粘贴为窗口内坐标的对象，脚本运行时不依赖目标窗口是否打开。
  - 移动延时/速度/模式的完整口径见「原生 API」一节。
- **获取窗口基点（`getWindowBase`）**：在「其它命令」中，参数弹窗提供与取点取色窗口相同的带搜索窗口下拉（按进程名、标题排序，显示为「标题 — 进程」，最小化时带标注）。选择后保存窗口标题与进程名，不保存窗口句柄（句柄只在窗口存活期间有效，进程重开后会变化）；命令执行时实时枚举顶层窗口，按保存的窗口名匹配并取排序后的第一个同名窗口，返回其可见外框左上角屏幕坐标 `{x,y}`（物理像素，与取色窗口「窗口基点坐标对象」一致）。窗口最小化时会先尝试还原，还原失败或找不到窗口则报错并中止脚本。命令结果写入 `lastResult`，可在「设置变量」中用「上一条命令结果」或「即时查询命令 → 获取窗口基点」保存为变量，再在「设置窗口基点」中作为变量使用。
- **设置窗口基点（`setBaseCoord`）**：在「其它命令」中，为整个脚本统一设置窗口基点（目标窗口可见外框左上角的屏幕坐标），供「相对基点移动鼠标」、各相对取点/取图/识别/找图命令作为坐标原点；支持单独填写 X/Y、变量或对象（可直接粘贴取点取色窗口复制的「窗口基点坐标对象」，或 `getWindowBase` 的结果），坐标必须为整数。该设置无记忆，每次运行脚本默认未设置，需在脚本内设置一次；未设置时执行任何相对命令都会报错中止。脚本通常只操作一个窗口，因此窗口基点全局共用；如以后需要单条命令临时指定基点，可在移动命令参数弹窗中再放开。
- **取点颜色 / 相对取点颜色（`getPixelColor` / `getRelativePixelColor`）**：位于「图像识别」分类（参数弹窗的「取色方式」下拉切换「取点取色」/「相对取点颜色」），两个命令共用一个插入入口。取点取色按屏幕坐标读取指定位置颜色；相对取点颜色按窗口内坐标读取，实际读取位置 = 已设置的窗口基点 + 窗口内坐标，需先用「设置窗口基点」设置窗口基点，未设置时报错中止。坐标支持单独填写 X/Y 或变量（值为整数 `{x,y}` 的坐标对象）；读取结果为颜色对象 `{r,g,b,a}` 并写入上一条命令结果。两者也可用于条件（if / while / ifElse）左右值、switch 匹配值以及「设置变量 / return」的即时查询命令；在条件与即时查询中选择「相对取点颜色」同样依赖当前窗口基点。
- **区域对象与图片对象**（图像识别命令共用）：
  - **区域对象**：`{"x1":100,"y1":200,"x2":299,"y2":259}`，四个字段均为整数物理像素，含两端点（宽 = x2-x1+1，高 = y2-y1+1）。参数弹窗中「区域来源」可选「固定区域」（直接填写区域对象 JSON，可粘贴取点窗口复制的「屏幕区域对象」或「窗口内区域对象」）、「变量」（变量值为区域对象，字符串开头为 `{` 时按 JSON 解析）或「单独填写 X1/Y1/X2/Y2」；单独填写时必须为整数，x1>x2 或 y1>y2 时按范围规范化（取 min/max），与区域对象语义一致。相对命令中的区域为窗口内坐标，实际屏幕区域 = 窗口基点 + 区域对象。
  - **图片对象**：格式为 `{"imgName":"img_xxx.png"}` 的对象（脚本参数中保存为 JSON 文本，运行期解析为 `{imgName}` 对象；`getRegionImage` 的 `lastResult`、取色窗口复制内容、图片下拉保存值都使用该格式；为兼容过渡期旧脚本，图片字段/条件/运行时仍接受早期纯文件名 `img_xxx.png`，界面编辑保存时自动规范为图片对象 JSON）。文件名仅允许字母、数字、下划线、短横线与 `.png`。在取点取色窗口「取区域取图片」模式点「复制」生成的 PNG 先写入临时图片目录（`userData\temp-images\`）并复制图片对象 JSON；脚本保存（新建/更新）时，扫描当前脚本所有命令/条件/变量参数中出现的图片对象（含嵌套条件与即时查询参数），把引用到的临时图片自动移入永久目录 `脚本目录/<脚本ID>/`，随后删除该图片目录中未被当前脚本引用的旧永久图片（防止垃圾文件占用空间；仅按脚本内写明的图片对象判断，运行期动态算出且未在脚本中写明的图片名不会被保留）。在「设置变量 / 设置参数」固定值粘贴图片对象 JSON 时，输入框右侧类型提示显示「图片对象」；在命令行摘要中悬停蓝色的图片对象值可预览对应图片（Tooltip，先查脚本图片目录再查临时目录）。应用启动与退出时清空临时图片目录，切回实时态不会立刻删除已生成的临时图片（保存引用它的脚本前仍有效）。运行时按「脚本目录 `<脚本ID>/` → 临时图片目录」顺序查找，找不到图片对象时报错并中止脚本。删除脚本会一并删除其图片目录；修改脚本存储目录时图片文件夹随 JSON 一起迁移；运行时只读取当前脚本自己的图片目录与临时目录，不能引用其它脚本目录下的图片。
- **取区域图片 / 相对取区域图片（`getRegionImage` / `getRelativeRegionImage`）**：位于「图像识别」分类，参数弹窗「取图方式」下拉切换。执行时按区域对象截取当前屏幕画面（相对版先加上窗口基点），保存为临时 PNG 图片对象，图片对象 `{"imgName":"img_xxx.png"}` 写入上一条命令结果。后续可用「图片相等 / 不等 / 相似 / 不似」条件与预期图片比较，或作为其它图片命令的输入。区域非法、截屏失败或写文件失败时报错并中止脚本；相对版未设置窗口基点时报错中止。
- **文字识别 / 相对文字识别（`ocrText` / `ocrRelativeText`）**：位于「图像识别」分类，使用 Windows 系统自带的离线 OCR（`Windows.Media.Ocr`，由系统提供中英文识别，不联网、不注入其它进程；首次使用某些语言可能需要系统安装对应 OCR 语言包）。按区域截图后识别区域内的文字，按行用换行符 `\n` 连接后写入上一条命令结果；区域内没有识别到文字时结果为 `null`（不中止脚本）。区域非法、截屏失败、图片超过 OCR 引擎最大尺寸或当前系统没有可用的 OCR 语言包时报错并中止脚本（无语言包时提示在系统「语言和区域」设置中安装对应语言的 OCR 组件）。相对版未设置窗口基点时报错中止。
- **搜索图片位置 / 相对搜索图片位置（`findImageLocation` / `findRelativeImageLocation`）**：位于「图像识别」分类，两个命令共用一个插入入口，参数弹窗的「查找方式」下拉可选「搜索图片位置」或「相对搜索图片位置」。参数包括「图片来源」（`imageSource`：`literal` 固定值（图片对象，默认）/ `variable` 变量）、「预期图片」（`image`：图片来源为固定值时从当前脚本可用图片下拉选择，或粘贴/输入图片对象 `{"imgName":"img_xxx.png"}`，下拉选项值为图片对象 JSON，兼容旧纯文件名输入；图片来源为变量时改为填写「预期图片变量名」`imageVariable`，变量值须为图片对象，兼容旧纯文件名）、区域（同区域对象三种来源）、「相似度阈值」（`threshold`，0–100 整数，默认 `85`）、「返回位置」（`position`，左上角坐标默认 / 中心坐标）。执行时在指定区域内用 OpenCV 模板匹配（归一化相关系数；纯色模板自动改用平方差匹配）查找预期图片，返回**第一个**达到阈值的匹配位置（自上而下、自左而右，允许重叠位置），写入上一条命令结果 `{x,y}`：屏幕版为屏幕物理像素坐标，相对版为窗口内坐标（未设置窗口基点时报错中止）；返回位置为中心时取匹配区域中心像素（`floor((尺寸-1)/2)` 偏移）。找不到时结果为 `null`（不中止脚本），阈值缺失按 `85` 处理；预期图片大于搜索区域时报错并中止；图片对象不存在、变量未定义或不是图片对象、区域非法或截屏失败同样报错中止。
- **设置鼠标落点偏移（`setMouseJitter`）**：在「其它命令」中，统一设置「移动鼠标到」与「相对基点移动鼠标」的目标随机偏移半径（像素，非负整数，默认 `0` 表示精确移动到目标）。大于 `0` 时每次执行都在以目标为圆心、该值为半径的圆内均匀随机取一个整数偏移，把落点变为圆内随机点（结果钳制在虚拟桌面内）；「相对鼠标移动鼠标」不受影响。该设置无记忆，每次运行脚本默认 `0`，需在脚本内设置。
- **设置鼠标过冲修正（`setMouseOvershoot`）**：在「其它命令」中，参数为开关（开启/关闭）与最小、最大过冲距离（像素，默认 `2~6`）。对「移动鼠标到」「相对基点移动鼠标」生效，直线、贝塞尔曲线、极速三种移动模式均适用：一次移动在底层拆为两段「移动鼠标到」——先走到起点→终点延长线后方随机的过冲点，再回拉到目标点，两段各自沿用当前移动模式与移动参数；过冲距离在最小~最大之间随机，不超过本次行程的一半，并受虚拟桌面边界限制。该设置无记忆，脚本每次运行需显式设置一次，未设置时不启用。「相对鼠标移动鼠标」不受影响。
- **等待（`wait`）**：在最小等待时间与最大等待时间之间按均匀分布随机取整数毫秒（含两端），每次执行重新取值；最小值与最大值相等时等同于固定等待。新建等待命令默认区间 `500~3000ms`；旧脚本中已填写固定等待时间的等待命令升级后最小、最大均取原值，行为保持不变。录制生成的等待同样把最小与最大都写为录制到的当前时长。
- **循环命令的每次循环等待时间（`while` / `for`）**：`while` 与 `for` 的参数弹窗新增「每次循环等待最短时间 / 最长时间（毫秒）」，在区间内按均匀分布随机取整数毫秒（含两端），每轮重新取值；两者相等时为固定等待，设为 `0` 表示不等待。新建循环命令默认 `50~50ms`，用于防止忘记在循环体内添加等待命令导致空转阻塞；旧脚本缺少这两个字段时按 `0` 处理（保持升级前的运行速度不变），编辑旧循环脚本时参数弹窗会显示为 `0~0`，保存后显式写入。等待发生在每轮条件成立后、执行循环体之前（`for` 为确认本轮有效后）；等待期间可被停止快捷键或超限立即中断，不改变上一条命令结果，也不计入随机长等待的按命令数统计。命令摘要中会在循环末尾显示「每轮等待 Nms」或「每轮等待 N~M ms」（均为 0 时不显示）。
- **设置随机长等待（`setRandomLongRest`）**：在「其它命令」中，为整个脚本统一设置随机长休息。参数包括单次休息时长区间（默认 `3~8` 分钟）与触发方式（单选）：按时间触发（默认每 `15~45` 分钟随机触发一次）或按命令数触发（默认每 `200~1000` 条随机触发一次，只统计按键、释放、输入字符串、鼠标按键/滚轮与鼠标移动等鼠标/键盘操作类命令，不含查询、等待、变量、弹窗与流程控制）。触发后脚本阻塞等待一次随机休息（可用停止快捷键立即中断），休息结束后重新随机下一次触发间隔。该设置无记忆，每次运行默认不启用，需在脚本开头（循环外）执行一次。
- **键鼠参数默认值**：与 SDK 文档一致，也是参数弹窗新建命令时的默认值——设置按键延迟 `30~100ms`、设置输入字符串间隔 `60~200ms`、设置鼠标按键延迟 `30~100ms`、设置鼠标移动延迟 `4~8ms`、设置鼠标移动速度 `7`、设置鼠标移动模式 `1`（直线）。脚本未添加这些命令时同样按上述默认值运行：每次脚本开始执行前（含内置连点脚本）会先把 native 参数重置为这组默认值，再由自定义脚本内显式添加的参数命令覆盖，因此上一份脚本遗留的设置不会影响下一份脚本。
- **组合条件（`params.condition`）**：`if` / `ifElse` / `while` 的条件统一表示为条件组树：条件组 `{ "logic": "and" | "or", "items": [...] }`，`items` 可包含条件叶子（字段与旧版扁平条件相同，如 `leftSource`、`operator`、`rightSource` 等）或继续嵌套条件组，实现「且 / 或」任意组合与嵌套（例如 `(1 == 1 且 2 == 2) 或 3 != 3`）。
  - 参数弹窗改为树形编辑器：每个条件组有标题（根为「条件组合」，嵌套为「条件组」）、`满足全部（且）/ 满足任一（或）` 切换、条目数与「条件」「条件组」「删除组」按钮（嵌套组可移除，每个组至少保留 1 项）；每个条件叶子仍是左值 / 比较方式 / 右值三栏，取色、窗口选择、脚本选择、程序选择等控件与旧版一致。条件树最大嵌套深度 32 层。
  - 执行器 `evaluateConditionNode` 按组 `logic` 求值，`and` / `or` 均短路，空 `items` 或非法的 `logic` 会在运行时报错；`return` / `break` / `continue` 在条件求值中的即时查询行为与旧版一致。循环条件的「上一条命令结果」提醒与容差默认值（颜色比较默认 10）改为递归检查整棵条件树。
  - **新建条件命令即使用树**：新插入的 `if` / `ifElse` / `while` 默认只带一个空白条件叶子：左右值来源均为「固定值」、比较方式默认 `==`，左右值文本（以及各查询命令的附加参数）留空，由用户填写；`switch` 的匹配值默认同样为固定值且留空。`commands.md` 与 `schema` 中的默认参数已同步为该形态。
  - **新打开的命令参数弹窗不回填示例数据**：新插入命令时只填入真正的默认值（下拉首项、容差/阈值默认值、等待 500~3000ms、循环等待 50~50ms、键鼠延迟等文档化默认参数），区域对象/坐标/`for` 循环变量与起止值/条件左右值等一律留空；只有编辑已有命令时才回填该命令已保存的参数。编辑旧脚本或切换即时查询命令后新出现的可见字段若无值，会按字段默认值补齐（如相似度阈值补 `85`）。
  - **旧脚本兼容**：没有 `params.condition` 的旧脚本仍按顶层扁平字段（`leftSource` 等）执行与展示；在弹窗中打开旧脚本时会自动转换为等价的条件树并补齐容差默认值，保存后只写入 `params.condition`（旧扁平条件字段被移除）；若脚本同时存在 `condition` 与旧扁平字段，运行时以 `condition` 为准，校验器给出告警；只保留当前比较方式可见的叶子字段写入 JSON。离线校验 `scriptValidate.validateConditionNode` 会递归校验每组 `logic`、非空 `items`、最大深度与每个叶子的可见必填字段及容差（0–255 整数）。
  - **图片比较条件**：`if` / `ifElse` / `while` 的条件比较方式新增「图片相等 / 图片不等 / 图片相似 / 图片不似」。左右值与其它比较方式完全一致，均使用常规的「固定值 / 即时命令结果 / 其它变量 / 上一条命令结果」（`leftSource`/`rightSource` 等字段，没有单独的图片来源字段）；比较时把左右值按图片对象解析（固定值如 `{"imgName":"img_xxx.png"}`，可直接粘贴取点窗口复制的图片对象；即时查询可选「取区域图片」等图像识别命令；变量中保存图片对象；或上一条命令结果；仍兼容旧纯文件名）。「图片相等 / 图片不等」比较两张图片尺寸是否相同且逐像素完全相同；「图片相似 / 图片不似」要求尺寸相同且归一化相关系数得分 ≥「图片相似阈值」（`imageThreshold`，0–100 整数，默认 `85`，相似类比较时显示并必填）。尺寸不同时相等 / 相似为 `false`，不等 / 不似为 `true`。执行比较时由 native 用 OpenCV 读取两张 PNG 计算，图片不存在或解码失败时报错并中止脚本；固定值不是有效图片对象（或旧纯文件名）时校验器报错。条件/变量/switch 的「即时命令结果」可选新增的「取区域图片 / 相对取区域图片 / 文字识别 / 相对文字识别 / 搜索图片位置 / 相对搜索图片位置」，参数弹窗会按所选命令显示区域、图片来源（固定值/变量）、预期图片（或变量名）、阈值与返回位置字段；相似度阈值默认 `85`。
- **注释（`comment`）**：在「编程命令」中，内容仅用于说明脚本：不执行任何操作、不修改上一条命令结果、不触发随机长等待统计，也不影响循环与 `return`。
- **return**：在「编程命令」中，标签、图标与分支命令统一使用英文 `return` 与紫色分支样式（折返箭头图标）。可选返回值来源（不返回空值 / 固定值 / 即时命令结果 / 其它变量 / 上一条命令结果）。普通脚本执行到 `return` 会立即结束整个脚本（跳过剩余命令与剩余循环）；函数脚本执行到 `return` 会结束本次调用并把值交给调用方（函数脚本被直接启动测试时同样立即正常结束）。`switch` 分支、循环体、`if` 内的 `return` 会逐层上抛。
- **启动程序（`launchProgram`）**：在「其它命令」中，填写程序或文件路径，可选启动参数与工作目录。exe/com 无参数且无工作目录时由系统 Shell 打开（等价于资源管理器双击）；exe/com 带参数或工作目录时以独立进程启动（未填工作目录时默认取程序所在目录）。非 exe 文件（`.chm`、`.pdf`、Word/Excel 文档、快捷方式、批处理、目录等）以及带参数或工作目录的文档、快捷方式与 `https://` 等 URL，统一通过 PowerShell `Start-Process` 交给系统按文件关联找到默认打开程序启动（例如 `.chm` 用系统自带的 `hh.exe` 打开；不再依赖 Electron `shell.openPath` 打开这类文件，实测它对 `.chm` 会返回 `Failed to open path`）。命令发出后立即继续执行后续命令，不等待被启动的程序退出；路径或工作目录不存在、无默认关联程序时会报错并中止脚本；参数中可用双引号包裹含空格的内容。后台窗口隐藏方式、以管理员身份启动目标程序等仍受 Windows 与目标程序自身行为约束（如在资源管理器中双击一样，UAC 提示照常出现）。
- **查询程序是否已启动（`isProgramRunning`）**：在「其它命令」中（「启动程序」之前），查询程序当前是否正在运行并返回 `true` / `false`，便于「已经启动的程序就不再重复启动」。程序参数框为可搜索下拉输入：下拉列出当前可见顶层窗口的进程名（按进程名去重，显示「进程名 — 窗口标题」，最小化带标注），选择后填入该进程名；也可手动输入 `.exe` / `.com` 路径、快捷方式（`.lnk`，取其目标 exe/com）或进程名（如 `notepad.exe`，可省略 `.exe`）。后台无可见窗口的程序不在下拉候选中，手动填写进程名即可。由主进程调用系统 `tasklist` 按进程映像名查询（不区分大小写）：只按映像名匹配，同一映像名的程序即使路径不同也视为已启动；文档、批处理、URL 等没有唯一进程名，不支持查询。路径不存在、不是可执行程序或快捷方式目标不是 exe/com 时报错并中止脚本。可在条件（if / while / ifElse）左右值、switch 匹配值以及「设置变量 / `return`」的即时查询命令中使用。
- **查询脚本是否存在（`isScriptExists`）**：在「编程命令」中（「调用其它脚本」之前），以及条件（if / while / ifElse）左右值、switch 匹配值、「设置变量 / `return`」的即时查询命令中可选。按所选脚本 ID 查询并返回 `true` / `false`；脚本被删除后返回 `false`，改名不影响结果。弹窗中保存当前脚本名仅用于摘要展示与报错文案。
- **函数脚本与调用**：脚本设置顶部新增「脚本类型」单选（普通脚本 / 函数脚本），旁边的圆圈问号可查看说明与限制。选择函数脚本时，循环次数固定为 `1`、启动延迟与循环间隔固定为 `0` 且不可编辑；左侧脚本列表中的函数脚本名称以灰色显示，与普通脚本区分。函数脚本既可以点击启动进行手动测试，也可以被其它脚本调用。
  - **设置参数（`setParam`）**：参数与「设置变量」几乎一致，用于在函数脚本中声明参数及未传入时的默认值（来源 / 固定值 / 其它变量 / 即时查询命令）。被其它脚本调用时，若调用方传入了同名参数则直接使用传入值并忽略默认值来源；未传入时按默认值来源计算。函数脚本直接启动运行时按默认值生效；在普通脚本中执行等同于设置变量。参数名规则与变量名相同，不能使用 `lastResult`。
  - **调用其它脚本（`callScript`）**：在「编程命令」中，以**运行期调用**（非宏展开）的方式执行所选函数脚本。参数弹窗会列出该函数脚本中通过「设置参数」声明的参数，可逐个选择「不传（用默认值）/ 固定值 / 其它变量 / 上一条命令结果」并赋值；未声明的参数不会传入。函数内 `return` 的值成为该调用命令的结果并写入调用方的上一条命令结果；函数未执行 `return` 时结果为 `null`。每次调用拥有独立的变量表与 `lastResult`，与调用方共享窗口基点、落点偏移、过冲修正、随机长等待等脚本级设置与同一取消信号（函数内修改这些设置会影响后续调用方命令）。只能调用脚本类型为「函数脚本」的脚本，支持函数脚本嵌套调用（最多 64 层，超限报错并中止）；被调用脚本不存在、已改为普通脚本或引用的来源变量未定义时命令报错并中止。函数内的 `break` / `continue` 若不在循环中会上抛为错误，不会穿透到调用方；停止脚本或超限会立即中断嵌套调用。
  - **引用提示**：删除脚本时，若其它脚本中存在对该脚本 ID 的调用或查询引用，确认弹窗会提示引用数量；摘要中按当前脚本列表显示最新名称，函数脚本改名后无需重新编辑引用命令。
- **脚本设置**：可修改脚本名与脚本类型，校验规则与新增脚本一致；循环次数为 `0` 表示无限循环；启动延迟默认 `3000ms`，循环间隔默认 `3000ms`。循环间隔只在两轮之间生效，循环一次时无效。函数脚本的循环次数、启动延迟、循环间隔固定为 `1 / 0 / 0` 且不可编辑；从函数脚本切回普通脚本后三项恢复可编辑（保持当前值，可再修改）。
- **导入 / 导出**：自定义脚本页右侧工具区在「取点取色」下方提供带图标的「导入 / 导出」按钮，左侧脚本列表也支持把文件直接拖入导入。
  - 「导出」会打开选择弹窗，列出全部可导出脚本，支持单选、多选与全选；**单个脚本与多个脚本统一导出为 `.zip` 备份**（文件名未带 `.zip` 时自动补上，默认以脚本名命名）。压缩包内每个脚本保存为 `<脚本ID>.json`（格式标记 `easykm-script` + 版本号），其图片对象保存为 `<脚本ID>/<图片名>.png`。CLI 的 `script export` 与控制接口的 `scripts.export` 同样统一输出 zip。
  - 「导入」可选择 `.zip` 备份，也兼容旧版单脚本 `.json` 文件（纯脚本、不含图片）；拖拽支持一次拖入多个 `.json` / `.zip`。导入前会严格校验格式版本、脚本 ID 与名称、命令白名单、文件大小/数量上限，以及压缩包内图片的文件名（`<脚本ID>/<字母数字下划线短横线>.png`）、单张大小、图片总数与图片总大小上限，任一文件非法则整次导入失败并指出具体文件与原因，不修改本地脚本。
  - 无冲突时直接导入；与本地脚本同 ID 或同名时弹出冲突列表，可选择「覆盖」（用导入内容替换本地冲突脚本；zip 备份会同步用备份中的图片替换该脚本的图片目录）、「保留两者」（保留本地脚本，导入副本自动改名为 `名称-2` 等、分配新 ID，图片一并写入新脚本目录，最长 32 字符）或「取消」，选择应用于本次导入的全部冲突脚本。
  - 导入写入失败会自动回滚已改动文件与图片目录；脚本运行或录制设置期间禁止导入，导出为只读操作不受运行状态限制。脚本内保存的是屏幕坐标与按键设置，跨机器/分辨率导入后不会自动换算点位。
- **运行约束**：空脚本不能启动；函数脚本同样可以直接启动用于测试；脚本运行期间禁止新增、删除、编辑、拖拽、录制和修改设置。每次脚本实际开始执行后（启动倒计时结束）受「最长脚本运行时间」限制，超过设置页配置的时长会自动停止并提示「脚本已超限停止」（默认 24 小时，设为 0 表示不限制；内置连点脚本的持续时间仍单独生效）。
- **选中生命周期**：页面按钮与设置页动态快捷键共用后台选中项。离开自定义脚本页只清空选中，不停止正在运行的脚本。

命令参数弹窗中的按键通过真实按键捕获获得 Windows 虚拟键码，支持 Ctrl / Alt / Shift / Win 等修饰键。录制产生的左右修饰键会统一为通用 VK：Shift=`16`、Ctrl=`17`、Alt=`18`；执行器也兼容旧脚本中的左右专用 VK `160–165`。

### 录制脚本

- 自定义脚本页的「新增 / 录制」按钮组可打开录制弹窗，脚本名校验规则与新增脚本一致。
- 「录制命令」可选「全部」「仅键盘」「仅鼠标」「仅鼠标（但不含移动）」；最后一项只过滤鼠标移动事件，其余鼠标按键/滚轮与所有键盘事件照常录制。
- 录到的鼠标移动统一写回「移动鼠标到」命令；录制结束后可像普通脚本一样编辑。
- 点击「开始录制」或按录制启动快捷键（默认 `Ctrl+Alt+F5`）后进入 3 秒倒计时，随后窗口隐藏并开始录制；录制过程中按录制停止快捷键（默认 `Ctrl+Alt+F6`）停止。
- 录制结束、窗口恢复后自动生成脚本并选中，生成命令与普通脚本一致，可继续编辑、拖拽和删除。
- 未录制到有效操作时不生成脚本；录制与脚本运行互斥。
- 录制器使用 C++ 层的 `WH_KEYBOARD_LL` / `WH_MOUSE_LL` 全局钩子，过滤注入事件、按键自动重复和录制热键；鼠标移动按屏幕坐标位置约每 `120ms` 采样。
- 录制以管理员身份运行的窗口时，EasyKM 自身也需要以管理员权限运行，否则可能捕获不到键鼠事件，详见「已知限制」。
- 录制脚本只生成 `keyDown` / `keyUp`、`mouseDown` / `mouseUp`、`mouseWheel`、`moveMouseTo` 和 `wait`，不会生成无法从真实事件中判断意图的“点击”命令。「仅鼠标（但不含移动）」只保留鼠标按键与滚轮事件，不录鼠标移动，也不录按键事件。
- 录到鼠标移动时，脚本开头会插入三条参数命令：`设置鼠标移动延迟`（`4~4ms`）、`设置鼠标移动速度`（`7`）、`设置鼠标移动模式`（`3` 极速），用于把移动类命令从遗留的全局设置中隔离出来、尽量贴近录制时的原始节奏（按键、鼠标按键与滚轮命令本身不读取移动参数，只有「移动鼠标到」等移动命令受影响）。速度 `7` 是 SDK 默认值，且极速模式本身不读取速度等级，因此不会改变轨迹节奏；`4~4ms` 是命令层允许的最小延迟下限；没有鼠标移动的录制不会添加这些命令。
- 按键与鼠标事件之间的时间差会如实转换为 `wait`，因此能够保留操作节奏。

## 本机 CLI、控制接口与 Agent Skill

为了让脚本化工具（包括 Agent）在不依赖界面点击、也不需要 Computer Use 类插件的情况下使用 EasyKM，3.6.0 提供**统一以 `EasyKM.exe` 开头的命令行**与仅供本机访问的控制接口，并附带一份可交给任意 Agent 阅读的 `skills/easykm` 使用手册（Skill）。

### 为什么统一用 `EasyKM.exe` 而不是 `easymkm-native.exe`

`easymkm-native.exe` 是主进程通过标准输入输出 JSON-RPC 驱动的内部 C++ 子进程（键鼠后端、取色、窗口枚举、录制钩子），其协议不是给人或 Agent 用的 CLI，也不应该被直接调用；直接操作它会绕过主进程的脚本/设置/录制互斥、错误处理与清理逻辑。因此所有命令行都从 Electron 入口 `EasyKM.exe` 进入：主进程识别到子命令后进入 **CLI 模式**（不创建窗口、托盘、全局热键，也不启动 native 引擎），由 `src/main/cli.js` 解析参数并通过本机控制接口转发给**正在运行的 GUI 实例**，然后退出。这样既统一了入口，又保证 CLI 与界面走同一套业务逻辑和状态。

- 打包版：`out\EasyKM-win32-x64\EasyKM.exe <命令>`；安装版：`%LOCALAPPDATA%\EasyKM\EasyKM.exe <命令>`（Squirrel 根入口会把参数转发给最新的 `app-<版本>\EasyKM.exe`）。
- 开发模式：`electron . <命令>` 或 `electron . --cli <命令>`（第二个参数是应用路径会被跳过；`--cli` 可强制进入 CLI 模式）。
- 分流规则：跳过 Electron/应用路径后，首个参数是已知命令词（`help`、`version`、`doctor`、`validate`、`schema`、`app`、`script`、`record`、`settings`、`pixel`、`cursor`、`screen`、`windows`、`picker`、`logs`、`dialog`）或显式 `--cli` 时走 CLI；否则按原有方式启动 GUI（`--hidden` 仍表示静默驻留托盘）。
- 所有数据命令向 stdout 输出单个 JSON 对象（`help` 为文本）；stderr 可能混有 Chromium 缓存/GPU 日志，不是命令错误。退出码：`0` 成功、`1` 业务失败、`2` 应用未运行/控制接口不可用、`3` 用法错误。无法读取 stdout 的环境可加 `--result-file <绝对路径>` 把同一份输出写入文件。

```text
EasyKM.exe doctor                          # 环境与连接自检（离线可运行）
EasyKM.exe app start --hidden              # 启动后台 GUI 实例并等待控制接口就绪
EasyKM.exe app status                      # 运行态、选中脚本、录制、后端、lastRun、控制端口
EasyKM.exe script list
EasyKM.exe script get <ID或名称>           # 完整脚本记录
EasyKM.exe script create <名称> --file draft.json
EasyKM.exe validate draft.json             # 离线校验脚本 JSON（无需运行实例）
EasyKM.exe script update <ID> --file draft.json
EasyKM.exe script select <ID>              # 或 script start <ID/名称/内置类型>
EasyKM.exe script start
EasyKM.exe script stop
EasyKM.exe script export <ID> --out C:\abs\path\a.zip
EasyKM.exe script import C:\abs\a.json --decision keep-both
EasyKM.exe record start <名称> [--mode all|keyboard|mouse|mouseNoMove] [--delay 3000|--now]
EasyKM.exe record stop
EasyKM.exe settings get | settings set <键名> <值>
EasyKM.exe pixel 960 540 | cursor | screen
EasyKM.exe windows list | windows info <hwnd> | windows action <hwnd> activate|move|minimize|maximize|restore|close [x y]
EasyKM.exe picker open
EasyKM.exe logs [--after <序号>] [--limit N]
EasyKM.exe dialog list | dialog respond <id> [--ok|--cancel] [--value 文本] [--response JSON]
```

完整参数、返回字段与错误码见 `skills/easykm/references/cli.md`。要点：

- **本机控制接口**（`src/main/controlServer.js`）：GUI 启动后在 `127.0.0.1` 随机端口监听（不监听局域网），每个实例生成 32 字节随机令牌写入 `<userData>\control.json`（`protocol:1`、`pid`、`port`、`token`、`version`、`startedAt`，权限 0600）；请求需带 `Authorization: Bearer <token>`。`POST /api/rpc {op,payload}` 分发到 `controlHandler.js`，`GET /api/health` 用于就绪探测。进程退出时删除自己写入的控制文件；不沿用日志服务的 `0.0.0.0` 无鉴权方式。CLI 只读取该文件并调用，不直接改 GUI 状态。控制文件含令牌，不要外传或写进日志。
- **CLI 覆盖的能力**：应用状态/显示隐藏/打开设置窗/退出/管理员重启请求/启动等待就绪；脚本列表、详情、创建、更新、删除、选中、内置连点参数、启动停止、导入导出与冲突决策；录制开始/停止/状态；设置读取与逐项写入（热键、隐藏窗口、最长运行时间、启动日志、日志端口、视图、自启动、后端、脚本目录）；固定点取色、鼠标坐标、虚拟桌面尺寸；窗口列表/详情/激活/移动/最小化/最大化/还原/关闭；打开取点取色窗口；运行日志读取；脚本弹窗列表与响应。脚本列表或选中项被 CLI 修改后会广播 `scripts:changed` / `selection:changed`，打开着的界面同步刷新。
- **仍需 GUI（或人 / Computer Use 辅助）的能力**：取点取色窗口内的截屏快照、放大镜、整体视图点选、方向键微调准星、目标窗口选择面板与窗口控制按钮；主窗口/设置窗口/录制弹窗/参数弹窗的界面交互（等价操作多数已有 CLI，如改脚本用 `script update`、改设置用 `settings set`）；编辑器内拖拽排序、右键菜单、撤回/重做与命令级联插入；UAC 授权确认框（CLI 可发起请求，无法替用户点同意）；托盘菜单点击、安装/升级/卸载流程；日志服务网页的渲染展示（CLI 只返回 JSON 数据）。`picker open` 只负责打开窗口，不驱动其界面交互。
- **能力边界不变**：控制接口只暴露 EasyKM 已有能力，不提供进程注入、读内存、改封包或任意命令执行；脚本里的 `launchProgram` 仍是脚本作者显式写出的命令。图像识别（按区域取图、Windows 内置离线 OCR、OpenCV 区域模板匹配、图片比较）仅作为脚本命令在脚本运行时由 native 在本机执行，CLI 本身不新增图像识别 op；CLI 的写操作同样受「脚本运行中禁止编辑脚本/改设置」「录制与运行互斥」等约束。
- **测试隔离**：设置环境变量 `EASYKM_USER_DATA_DIR=<目录>` 可把 userData 重定向到隔离目录（正常启动不设置时行为不变）；在隔离模式下，单实例协调只在隔离目录内互斥，不会关闭机器上正在运行的正式实例（`singleInstance.coordinateIsolatedStartup`）。CLI 可用 `--user-data-dir <目录>` 指定同一目录；测试完 `app quit --user-data-dir <目录>`。测试实例仍会创建托盘图标与全局热键注册尝试，正式实例运行时部分热键可能被占用而回退，建议无正式实例占用时再测热键相关功能。

### Agent Skill（`skills/easykm`）

`skills/easykm` 是以 EasyKM 使用手册为内容的 Skill，用于让任意能读文件并执行命令的 Agent 学会操作本机的 EasyKM（不绑定特定 Agent 框架）：

- `SKILL.md`：入口与总览——何时使用、定位 CLI、安全边界（脚本会发送真实键鼠输入，运行前需确认）、从体检到编写/校验/运行/排错的完整工作流、能力边界表与常见错误处理。
- `references/cli.md`：全部 CLI 子命令、选项、输出字段、退出码、控制接口 op 对照表。
- `references/commands.md`：58 种脚本命令的字段、类型、必填、可见条件与默认参数（**自动生成**，勿手改）。
- `references/script-authoring.md`：脚本 JSON 格式、坐标/颜色约定、条件与分支/循环、函数脚本与 `callScript`/`return`、弹窗模板、常见写法与校验清单。
- `scripts/check-install.mjs`：跨平台 Node 自检脚本，自动定位 `EasyKM.exe` 并调用 `doctor` 输出 JSON（`node skills/easykm/scripts/check-install.mjs [--exe <路径>] [--user-data-dir <目录>]`）。

使用方式：把整个 `skills/easykm` 目录交给 Agent（放入其 skills 目录，或直接让 Agent 阅读 `SKILL.md`），Agent 按手册调用 `EasyKM.exe` 即可；若 Agent 无法执行命令，只能读取文件，也可用其中的规范指导用户操作或生成草稿。Skill 与 README 均不写入具体程序/游戏名，只描述通用的固定点取色与坐标操作方式。

维护注意：修改 `src/renderer/functions/commandCatalog.js` 的命令或字段后，必须执行 `node scripts/export-command-schema.mjs` 重新生成 `src/main/commandCatalog.generated.json` 与 `skills/easykm/references/commands.md`；否则离线校验、`schema` 与 Skill 文档会落后于界面命令目录。生成的 schema 会把移动/取色的变体命令（`moveMouseRelativeToBase`、`moveMouseRelative`、`getRelativePixelColor`）展开为独立类型，保证校验不误报。

## 安装与自动更新

Windows 安装包由 `@electron-forge/maker-squirrel` 生成，底层是 Squirrel.Windows，天然支持覆盖安装升级。

### 覆盖安装更新

用新版本 `Setup.exe` 覆盖安装旧版本不需要先卸载。自包含「安装器检测」的版本起，运行中的 EasyKM 会自动退出，不再要求用户先手动关闭：

- 应用运行期间低频（约每秒）检查是否存在 `EasyKM*Setup.exe` 安装器进程，一旦发现立即走正常退出流程（停止脚本与录制、释放按键、关闭 native 子进程、释放单实例锁）。
- 该机制不依赖 Squirrel 的强杀：普通权限实例可以自行退出；以管理员身份运行的实例在检测到普通权限的 `Setup.exe` 后同样会主动退出，不会出现“普通权限安装器关不掉管理员实例”的问题；zip 免安装版实例也能被安装器启动时一并关闭。
- 启动时若 `Setup.exe` 已在运行，首次检查立即命中并退出。
- Squirrel 的 `Update.exe --install .` 本身只会结束安装目录（`%LOCALAPPDATA%\EasyKM`）内普通权限的进程，随后创建新的 `app-<版本>` 目录并更新快捷方式与卸载注册表项。

前提与注意点：

- 只改 `package.json` 的 `version`；`name` / `productName` 必须保持不变（默认 `EasyKM`），否则会被当成另一个应用，装成两套。
- 不含安装器检测的旧版本（3.4.0 及更早）没有自动退出逻辑，升级到本版本前仍需先从托盘菜单退出一次；升级到本版本后，后续覆盖安装即可自动处理。
- 若旧实例无响应或处于更高权限且无法关闭，自动流程会失败/超时并提示先手动退出正在运行的 EasyKM；管理员实例可自行检测 Setup 并退出，正常场景无需手动处理。
- 用户设置存放在 `%APPDATA%\EasyKM\settings.json`，脚本存放在 `%APPDATA%\EasyKM\scripts\`，都不在安装目录里，升级不会丢。
- `extraResource` 里的 `easymkm-native.exe`、`gbild64.dll`、`icon.png` 都在版本化目录中，会随升级一起替换。
- 发给用户的是 `Setup.exe`；`maker-zip` 生成的 zip 是免安装版，不会替换已安装的 Squirrel 应用，但 zip 版与安装版共用同一脚本目录。
- 安装包未签名时仍会触发 SmartScreen「发布者未知」，这与更新机制无关。

### 应用内后台自动更新

如果希望用户不用手动下载安装包，需要额外配置更新源：

1. `npm run make` 后，从 `out/make/squirrel.windows/x64/` 取出 `RELEASES`、`*.nupkg`、`*-delta.nupkg`、`Setup.exe`，放到一个固定 URL，例如 `https://example.com/updates/win32/x64/`。旧版本的 nupkg 不要删，增量包依赖它们；`RELEASES` 不要被 CDN 缓存。
2. 在 `forge.config.js` 的 maker-squirrel 配置里加上 `remoteReleases`，让 maker 下载上一次的 `RELEASES` 以生成增量包：

```js
{
  name: '@electron-forge/maker-squirrel',
  config: {
    remoteReleases: 'https://example.com/updates/win32/x64/',
  },
}
```

3. 安装 `update-electron-app`，并只在打包环境下启用：

```bash
npm install update-electron-app
```

```js
if (app.isPackaged) {
  const { updateElectronApp, UpdateSourceType } = require('update-electron-app')
  updateElectronApp({
    updateSource: {
      type: UpdateSourceType.StaticStorage,
      baseUrl: 'https://example.com/updates/win32/x64',
    },
  })
}
```

它会启动时检查更新、后台下载，下载完成后弹出原生对话框让用户重启。项目里已有 `electron-squirrel-startup`，Squirrel 的安装/更新/卸载事件不需要额外处理。首次运行时 Squirrel 会短暂锁文件，前几秒不要检查更新；必要时延迟 10 秒再调用。

如果项目有公开 GitHub 仓库，也可以把上述文件作为 Release 资产上传，然后改用 `require('update-electron-app')({ repo: 'owner/repo' })`。

## 运行机制

```
Electron 主进程启动
  → spawn easymkm-native.exe（stdin/stdout 管道）
  → C++ 主进程 spawn 自身 --probe（独立探针进程）：
      探针 LoadLibrary("gbild64.dll") + opendevice(0) + isconnected()
      → 输出 {"ok":true,"hardware":true/false} 后退出
  → 主进程据探针结果选择后端：
      探针成功且有硬件 → 主进程才 LoadLibrary，走 gbil 后端
      探针崩溃/失败/超时/无硬件 → 静默降级 Win32 后端（stderr 记原因）
  → C++ 输出首行 {"event":"ready","backend":"..."}，主进程消费后开始接受命令
  → JS 发 {"id":1,"method":"movemouseto","params":{"x":500,"y":500}}
  → C++ 回 {"id":1,"ok":true,"result":0}
  → Electron 退出时发 shutdown 命令，C++ 调 closedevice() 后退出
```

### 为什么用动态加载 + 探针（静默降级的关键）

早期版本用 `gbil.h` + 静态链接 `gbild64.lib`。这种方式下，DLL 由 Windows 加载器在**进程入口点之前**加载：只要目标机器上 `gbild64.dll` 的 `DllMain` 初始化失败（例如未签名 + UPX 加壳的 DLL 被 Defender/CFG 拦截，异常 `0xc0000409`），进程会在 `main()` 执行前崩溃，根本没机会降级 Win32。表现就是 CMD 直接闪退、Electron 收到 `ready=false`。

现在的做法：

1. **`gbil_api.h/.cpp`** 不再 include `gbil.h`、不链 `gbild64.lib`，改用 `LoadLibrary` + `GetProcAddress` 解析全部函数指针。exe 的静态依赖里**没有 `gbild64.dll`**（可用 `dumpbin /DEPENDENTS` 验证）。
2. **`--probe` 探针**：主进程先 spawn 一个自身副本去执行危险的 `LoadLibrary`。探针崩溃只死探针，主进程通过退出码/输出判断；探针带 5 秒超时，避免卡死。
3. 只有探针确认 DLL 可安全加载且有硬件，主进程才真正 `LoadLibrary` 并用 gbil 后端；否则一律 Win32。对 Electron/前端完全透明，仍是同一个 `ready` 事件和同一套 API。
4. **主进程必须自己再调用一次 `opendevice(0)`**：探针里的 `opendevice(0)` 发生在探针进程的地址空间，探针退出即失效。主进程加载 DLL 后若只建后端而不打开设备，`ready` 仍是 `true`、后端显示 `gbil`，但所有键鼠操作都无效（设备未打开）。退出时在 gbil 分支调 `closedevice()`。

> `gbild64.dll` 仍需随包分发（放 `Resources/`），供正常机器使用；只是不再作为 exe 的静态依赖。

### 渲染进程调用方式

渲染层已迁移为 Vue3 + vue-router，页面只通过下列 `window.easykm` API 与主进程交互：

- 参数保存：`configureScript(kind, params)`
- 脚本选中：`setSelectedScript(kind)`，`kind` 为 `null` 表示清空
- 启动／停止：`startSelected()` / `stopCurrent()`
- 设置：`getSettings()` / `setHotkeys(recordStartHotkey, recordStopHotkey, startHotkey, stopHotkey)` / `setBackend(backend)`
- 录制：`setRecordingModalActive(active)` / `startRecording(name)` / `stopRecording()`
- 窗口：`resizeWindow(width, height)`
- 主进程推送：`onNavigateSettings()` / `onScriptRunningChanged()` / `onStartRejected()` / `onRecordingStartHotkey()` / `onRecordingStarted()` / `onRecordingFinished()`

### 基础脚本 API

基础脚本由「配置参数 → 选中脚本 → 启动／停止」三步组成，旧版直接启停的 `spamMouseClick` / `spamKeyPress` 接口已移除：

```js
await window.easykm.configureScript('spamMouseClick', {
  mouseButton: 1, intervalMs: 500, delayMs: 3000, durationMs: 5000,
})
await window.easykm.setSelectedScript('spamMouseClick')
const r = await window.easykm.startSelected()
```

参数：

- `mouseButton`：`1` 左键、`2` 右键、`3` 中键、`4` 滚轮上、`5` 滚轮下，默认 `1`；
- `key`：字符串走 `pressandreleasekeybyname`，数字或纯数字字符串走 `pressandreleasekeybyvalue`，默认 `A`；
- `intervalMs`：每次触发的间隔，默认 `500`；
- `delayMs`：脚本启动前的延迟，默认 `3000`；
- `durationMs`：运行时间，`0` 表示不限制；大于 `0` 时在 `delayMs` 结束后再运行 `durationMs` 自动停止，默认 `5000`。

主进程还维护一个“当前选中脚本”变量，应用启动时为 `null`（没有选中脚本），只有进入鼠标连点页或键盘连点页才会选中对应脚本；退出连点页会清空选中，但不会停止正在运行的脚本。

全局快捷键由 Electron 主进程的 `globalShortcut` 注册，**不需要在 C++ 子进程里实现**：

- 录制启动快捷键（默认 `Ctrl+Alt+F5`，可在设置页修改）：仅在录制弹窗打开时生效，触发 3 秒倒计时；
- 录制停止快捷键（默认 `Ctrl+Alt+F6`，可在设置页修改）：仅在录制过程中生效；
- 脚本启动快捷键（默认 `Ctrl+Alt+F7`，可在设置页修改）：启动当前选中脚本；
- 脚本停止快捷键（默认 `Ctrl+Alt+F8`，可在设置页修改）：停止当前脚本；
- 取点取色截屏快捷键（默认 `Ctrl+Alt+F9`，可在设置页修改）：仅在取点取色窗口打开时注册生效。

快捷键支持 **至少一个修饰键 + 主键** 的组合键：修饰键可从 `Ctrl`、`Alt`、`Shift` 中选 1–3 个叠加（不提供 Win 键，减少系统占用冲突），主键支持 `F1`–`F12`、`A`–`Z`、`0`–`9`，规范化为 `Ctrl+Alt+F7` 这样的顺序写法（`Control`/`ctl`/`Option` 等别名与大小写会被归一化）。同时继续兼容旧的单个 `F1`–`F12` 快捷键；字母/数字主键必须至少带一个修饰键，避免单字母/数字全局热键拦截正常输入。设置页用「修饰键按钮（可多选）+ 主键下拉」编辑，修改即保存生效。

设置页的快捷键、「运行时隐藏窗口」、「最长脚本运行时间」、「启动日志」与「日志端口」均为**修改即保存**（不再提供「应用快捷键」「保存运行设置」「保存」等按钮）：快捷键控件或输入框变更后立即走与原先按钮相同的保存、热键重注册、日志服务启停或端口重绑逻辑（保存期间控件短暂禁用避免并发点击）；开启/关闭「运行时隐藏窗口」或「启动日志」立即保存，失败会提示并恢复实际值。设置页用分隔线按「快捷键 / 运行 / 日志 / 系统」分组相关设置项。修改快捷键失败（格式错误、重复或被其它程序占用）时，提示错误并**保留修改前的快捷键与设置**，不会把其它快捷键一并重置为默认值。

「最长脚本运行时间」默认 24 小时，可在设置页按小时修改（支持小数，设为 0 表示不限制），修改后立即保存；脚本运行中不允许修改。超限时脚本自动停止并弹出「脚本已超限停止」提示。若以后的设置项确实需要显式按钮确认，再单独提供按钮。

快捷键在 `app.whenReady()` 后注册，应用退出时自动注销。五个快捷键按规范化后的写法必须互不重复；若自定义快捷键已被其它程序占用或不可用，`register()` 会返回 `false`，设置页会提示并保留原快捷键。录制启动/停止键按状态动态注册，避免平时无意义拦截；录制期间这两个快捷键的按键事件（组合键时包含其修饰键）会在录制事件流中被整体剔除，不会写入脚本。启动时若保存的快捷键无法注册，才会回退到默认快捷键。

当前脚本为 `null`（如首页）时，启动快捷键不会运行任何脚本，界面会弹出提示要求先进入鼠标连点页、键盘连点页或选择自定义脚本。停止快捷键不受选中状态影响。

启动成功时返回 `{ ok: true, started: true, kind, ...config }`；无选中脚本时返回 `{ ok: true, started: false, reason: 'no script selected' }` 并弹出提示；停止时返回 `{ ok: true, stopped: true/false }`。启动新脚本会先停止当前正在运行的脚本；主进程退出时也会自动停止。当前脚本用 `setTimeout` 异步循环，不阻塞 Electron 主进程，因此不需要单独线程。

## 暴露的命令

硬件相关命令（opendevice / isconnected / closedevice / getmodel / setspeed 等）**只在 C++ 内部处理，不对 Electron 暴露**。

### 键鼠操作类

| 类别 | 命令 |
|---|---|
| 键盘按键 | `presskeybyname`, `presskeybyvalue`, `releasekeybyname`, `releasekeybyvalue`, `pressandreleasekeybyname`, `pressandreleasekeybyvalue`, `iskeypressedbyname`, `iskeypressedbyvalue`, `releaseallkey`, `inputstring` |
| 键盘状态 | `getcapslock`, `getnumlock` |
| 鼠标按键 | `pressmousebutton`, `releasemousebutton`, `pressandreleasemousebutton`, `ismousebuttonpressed`, `releaseallmousebutton` |
| 鼠标移动 | `movemouseto`, `movemouserelative`, `getmousex`, `getmousey`, `setmouseposition`, `movemousewheel` |
| 键盘参数 | `setcasesensitive`, `setpresskeydelay`, `setinputstringintervaltime` |
| 鼠标参数 | `setpressmousebuttondelay`, `setmousemovementdelay`, `setmousemovementspeed`, `setmousemovementmode` |

`setmousemovementmode`（脚本命令「设置鼠标移动模式」）作用于绝对定位 `movemouseto`（包括「移动鼠标到」与「相对基点移动鼠标」，后者最终也调用 `movemouseto`），取值为 1 直线（默认）、2 贝塞尔曲线、3 极速，越界值无效。SDK 文档对 `movemouseto` 的定义是「通过多次调用相对移动实现，**有轨迹**」，模式 3「极速」是「以最快速度移动到目标坐标」，仍是分步轨迹，不是不带轨迹的瞬移。对 SDK 3.0 动态库解包反汇编后确认：三种模式是三套独立实现，且每次相对移动按轴限幅 ±127；模式 1 按最长轴分档计算单步位移并受速度等级缩放，模式 2 在起终点矩形内取随机控制点做二次贝塞尔（de Casteljau 两层、每层向零截断；步数约为最长轴 / 19.2，并有最少步数档位，循环包含起点共 steps+1 个采样点），模式 3 步数为 `ceil(最长轴 / 127)`，速度等级对模式 2/3 不生效。该设置**无记忆**：每次软件启动都会回到默认值，脚本需要哪种模式应在开头显式设置一次。Win32 后端按上述反汇编结论实现同样的步数、轨迹与限幅，不再采用固定步数或固定弯曲方向；相邻步之间按 `mind`~`maxd` 随机取延时（上界取不到）。该导出与 SDK 其它函数一样是**必需项**，不再做可选/旧版兼容；缺少该导出的动态库不会被当作有效 gbil 后端。另实测 gbil SDK 的 mode2（贝塞尔曲线）在纯水平或纯垂直绝对移动（任一轴计数差为 0）时会在 DLL 内部发生整数除零崩溃（`0xC0000094`）；gbil 后端在 mode2 下遇到某轴零位移时会把该轴临时偏移 1 个计数，让 SDK 走一条极接近直线的弧线，随后仍由物理坐标闭环收尾到原目标点，脚本不会因此中断，轨迹与落点语义保持不变。
| 录制控制 | `startRecording`, `stopRecording` |

主进程调用 `startRecording`（`excludedVks` 传空数组，录制启动/停止快捷键由主进程在事件流中整体排除，兼容组合键的修饰键）；录制开始后 C++ 会持续输出 `{"event":"record", ...}` 主动事件，主进程转换为脚本 AST。主进程录制参数还包括 `mode`（`all` / `keyboard` / `mouse` / `mouseNoMove`，对应弹窗里的「录制命令」）；录到的鼠标移动统一写成 `moveMouseTo`。录制控制与键鼠后端无关，硬件在位或 Win32 降级时均可使用。

参数说明：
- `byname` 类命令的 `key` 为字符串，如 `"a"`, `"enter"`, `"ctrl"`, `"f1"`。两个后端支持同一套别名：`return→enter`、`escape→esc`、`del→delete`、`control/lctrl→ctrl`、`lshift→shift`、`lalt→alt`、`lwin/rwin→win`、`plus/minus/dot/comma→+/−/./,`。gbil 只有通用 Win 键，左右 Win（含 `byvalue` 的 `91`/`92`）都会映射到它；`byvalue` 类命令的 `key` 为整数（`presskeybyvalue` 在 Win32 后端按虚拟键码 VK 解释）
- 鼠标按键 `mbtn`：1=左键，2=右键，3=中键。gbil SDK 的原生编号是 1=左键、2=中键、3=右键，因此 gbil 后端在调用 SDK 前会把中键与右键互换（包括 `ismousebuttonpressed`）；4/5 作为界面里的滚轮上/滚轮下，在分派层统一转成一次滚轮事件（滚轮没有按下/释放阶段，查询状态恒为 0），不会传给 SDK 变成侧键。上层脚本与脚本文件不需要区分后端
- 滚轮 `z`：正数向上，负数向下（Win32 后端每格换算为 120）
- 参数类命令的 `mind`/`maxd` 单位为毫秒，两个后端都在分派层钳制为 `mind>=0`、`maxd>=mind`，非法范围不会让 gbil 后端直接失败；脚本命令层要求 `setMouseMovementDelay` 为 `mind>=4`、`maxd>=mind` 的整数（与参数弹窗最小值 4 一致，见下）
- `setcasesensitive` 按布尔语义处理，任意非 0 值等价于 `1`；它只影响 `inputstring` 的字符大小写，不影响键名解析，`"A"` 与 `"a"` 始终表示同一个按键
- `iskeypressedbyname` / `iskeypressedbyvalue` 两个后端都读取 Windows 全局按键状态（硬件 HID 事件也会更新该状态），不再让 gbil 只查询硬件自身状态
- 三个延时设置命令（`setpresskeydelay`、`setinputstringintervaltime`、`setpressmousebuttondelay`）与 `setmousemovementdelay` 一样：`mind`/`maxd` 存为区间，实际使用时按 `mind + rand() % (maxd - mind)` **随机取值**（上界取不到；`mind == maxd` 时取固定值）。两个后端语义一致；Win32 不再对区间取平均值。SDK 文档默认值分别为 `30~100ms`、`60~200ms`、`30~100ms`；Win32 后端初始值与之对齐，自定义脚本每次运行前也会由脚本层重置到这组默认值（移动延迟 `4~8ms`、速度 `7`、模式 `1`），未添加相应命令时即使用文档默认值。
- `setmousemovementdelay` 的 `mind`/`maxd` 是两次移动之间的**随机延时区间**（SDK 默认 4~8ms，无记忆）：两个后端都在区间内随机取值，Win32 每步取一次随机值。**脚本命令层要求 `mind>=4` 的整数区间**（参数弹窗最小值为 4），新建命令默认 `4~8`，录制脚本开头显式写入 `4~4` 以免回放被遗留设置拖慢；Surface 实测 gbil **模式 2（贝塞尔曲线）**在 `0~0`（3/3）、`0~1`（3/3）、`0~2`（2/3）会越界折返，`mind>=1`、`0~4`、`0~8` 及以上、`4~20`、`4~40`、`4~100` 均无越界；根因是最小延时允许为 0 时 `Sleep(0)` 让相对上报来不及消化（不是最大延时上限问题），因此命令层统一限制最小延迟不低于 4ms。原生 RPC 层仍接受 0，方便底层对照测试。
- `setmousemovementspeed` 的 `speedvalue` 取 `1-10`（默认 `7`，等级越高越快），其他值返回 `0`；反汇编确认该值**只作用于直线模式**（模式 1）的单步位移，贝塞尔与极速模式不读取它，也不影响相对移动。
- **Win32 移动时长对齐**：gbil 的绝对移动每步有 HID 上报的固有耗时（Surface Book 实测 800px、delay=0 时直线 speed1 约 690~710ms、speed7 约 150ms、贝塞尔约 400~500ms、极速约 125ms），Win32 通过 `SendInput` 绝对移动（虚拟桌面归一化坐标，必要时回退 `SetCursorPos`）逐点移动光标，因此按模式注入每步固有耗时并用同一随机延时：直线随步幅变化（每步约 3.4~5.1ms，步幅越大越慢），贝塞尔约 10ms/步，极速约 16ms/步，收尾约 8ms。固有耗时用高精度可等待定时器等待——普通 `Sleep(3~5ms)` 在默认 15.6ms 时钟粒度的机器上会被放大到约 16ms（Surface 实测 Win32 慢约 3 倍）；延时部分仍走普通 `Sleep`，与 gbil 的延时行为一致。实测相同设置下两后端总耗时接近（Surface，模式 2 delay 4~8：Win32 约 1.07~1.18s，gbil 约 1.20s）。步数与轨迹公式按 DLL 反汇编标定：直线按最长轴分档并乘 `speed/10`（横轴主导及斜向 speed 1~10 有效，纵轴主导仅 1~5），贝塞尔按 `ceil(最长轴/19.2)` 并在起终点矩形内随机取控制点做二次贝塞尔（de Casteljau 两层、向零截断，循环 i=0..steps），极速按 `ceil(最长轴/127)`。
- `setmouseposition` 仅保留在原生 API 层（脚本命令已合并入 `movemouseto`），与 SDK 文档口径一致：单接口设备效果等同 `movemouseto`；多接口设备按被控端是否支持绝对鼠标，分别采用复位到 `(0,0)` 后再移动或瞬间绝对定位。调用后鼠标当前位置即为设定位置。

## API 测试结论（2026-12-04）

测试分三层理解：

1. **协议层**：JSON 能否被解析、`dispatch()` 能否分派、响应 id/ok/result 是否正确、非法命令是否返回规范错误。
2. **后端返回层**：两个后端的方法是否都返回 `ok:true`，返回值是否在合理范围。
3. **物理效果层**：鼠标是否真的移动/点击、键盘输入是否真的进入目标窗口。这一层受执行环境影响最大，不能只看 `ok:true`。

### 协议层

- 29 个暴露命令全部能进入 `dispatch()` 并返回 JSON-RPC 响应。
- 非法 JSON（例如误把提示文字 `press key` 当成命令输入）返回：
  ```json
  {"id":null,"ok":false,"error":"invalid json: ..."}
  ```
  不会导致进程崩溃或后续响应错位。
- `shutdown` 返回 `{"id":N,"ok":true,"result":true}`，随后进程以退出码 `0` 结束；使用硬件后端时会执行 `closedevice()`。
- C++ 首行 `{"event":"ready","backend":"..."}` 是事件消息，不是 RPC 响应；主进程必须先消费它，否则后续 id 会错位。

### gbil 后端（硬件在位）

| 范围 | 结果 |
|---|---|
| 17 个安全命令（状态查询、按键/鼠标状态查询、参数设置、释放全部按键/鼠标键） | 全部 `ok:true`，坐标、锁键状态、按键状态返回值合理，参数设置返回 `1` |
| 鼠标绝对移动 `movemouseto` / `setmouseposition` | 有效；定点复测中 `movemouseto(400,300)` 从 `(686,623)` 精确到达目标，`setmouseposition(500,400)` 精确到达 |
| 鼠标点击 `pressmousebutton` / `releasemousebutton` / `pressandreleasemousebutton` | 有效 |
| 鼠标滚轮 `movemousewheel` | 有效 |
| `movemouserelative(50,50)` | **立即生效**：实测 SDK 与系统坐标都从 `(400,300)` 变为 `(450,350)`，没有缓存或延迟；文档也描述为“瞬间移动、无轨迹” |
| `movemouserelative` + `movemouseto` / `setmouseposition` | 实测均落到目标坐标 `(500,400)`，不叠加之前的相对位移；文档与实测一致，不存在“相对位移缓存到下一次绝对定位”的行为 |
| 键盘命令（按下/释放/输入字符串） | 全量测试 143 次调用全部 `ok:true`，字符真实进入记事本；定点复测确认 `setcasesensitive(1)` 时 `inputstring("AbC")` 输出 `AbC`，`setcasesensitive(0)` 时输出小写；`enter` / `Enter` / `byvalue 13` 三种形式都能产生 `\r\n` |

### Win32 后端（硬件拔出，静默降级）

进程启动日志为：

```text
[easymkm-native] backend: win32 (no hardware, silently degraded)
```

| 范围 | 结果 |
|---|---|
| 全量测试 | 29 个 API 全部覆盖，`MISSING_METHODS: []`；61 次调用全部 `ok:true`，`shutdown` 后退出码 `0`。返回值归一化已验证：`pressandrelease*` / `pressandreleasemousebutton` 返回 `2`，`inputstring("HELLO")` 返回 `10`，`movemouseto` / `setmouseposition` 成功返回 `1` |
| 鼠标绝对移动、相对移动、位置设置 | 与 gbil 实测语义一致：`movemouseto(400,300)`、`movemouserelative(50,50)` 得到 `(450,350)`、`setmouseposition(500,400)` 均精确到达，不叠加、不缓存 |
| 鼠标点击与滚轮 | 有效；按下/释放状态查询分别为 `1`/`0` |
| 键盘输入 | 由用户在自己的终端亲自验证通过：记事本内容为 `'as\r\nhHELLO\r\nwiN_OK\r\nGBIL_FULL_OK'`，与 Win32 预期 `'as\nhHELLO\nwiN_OK\nGBIL_FULL_OK'` 仅差 `\r\n` 换行符；`inputstring` 在 `setcasesensitive(1)` 下保留大小写 |

结论：**协议层、文档核对与硬件实测一致：相对移动立即生效，`movemouseto` / `setmouseposition` 都不消费相对位移缓存。** gbil 键盘物理效果已在用户本机确认，Win32 键盘此前也已由用户验证通过。两个后端的基本鼠键语义一致；参数耗时与轨迹行为的差异及 `2.1.1` 的对齐方式见下节。

> 参数范围补充：`setmousemovementspeed` 的合法值是 `1-10`（默认 `7`），早前探测脚本误用 `100` 得到 `0` 属于正常返回，不是后端故障。脚本已改为 `7`，Win32 后端也已按相同范围校验。

> 大小写补充：`setcasesensitive(1)` 表示区分大小写、输入时忽略 CapsLock 并用 Shift 配合；`0` 表示字母取决于 CapsLock 状态。早前全量测试出现全小写是测试脚本设成 `0` 且 CapsLock 关闭所致，不是 SDK 故障。Win32 的 `inputstring` 已按同一语义处理：`1` 保留原大小写，`0` 把字母转成小写。

> 返回值归一化：两个后端的 `result` 已统一。成功时 `pressandrelease*` / `pressandreleasemousebutton` 返回 `2`，`inputstring` 返回约 `2 × 字符数`，`movemouseto` / `movemouserelative` / `setmouseposition` 返回 `1`（内部轨迹步数不再对外暴露）；状态查询返回 `0/1` 或坐标，参数设置返回 `1`，失败返回 `0`。前端不再需要区分后端。

> 本轮 gbil 实测时硬件已插入；拔出后重启 exe 会走 Win32 后端。后端只在启动时检测一次，运行中插拔不会自动切换。

### 2.1.1 后端行为对齐

`2.1.1` 修复了 Win32 备用后端与 gbil 在参数语义和轨迹耗时上的差异：

- **相对移动**：`movemouserelative` 立即生效，不再应用 `setmousemovementdelay`；速度等级仍只作用于绝对移动。
- **按键延迟**：单独按下/释放不等待；`pressandreleasekey*` 只在按下与释放之间应用一次 `setpresskeydelay`（按区间随机取值）。
- **鼠标按键延迟**：单独按下/释放不等待；`pressandreleasemousebutton` 只在按下与释放之间应用一次 `setpressmousebuttondelay`（按区间随机取值）；`inputstring` 每个字符按下-释放间用一次 `setpresskeydelay`、字符之间用一次 `setinputstringintervaltime`。
- **输入字符串**：`inputstring` 逐字符应用按键延迟和字符串间隔，与 gbil 的叠加方式一致。
- **绝对移动轨迹**：Win32 按 SDK 反汇编结论复刻三种模式：直线模式按最长轴分档并受速度等级缩放，贝塞尔模式按 `最长轴/19.2` 计步并在矩形内取随机控制点做二次贝塞尔（与 gbil 相同的 de Casteljau 两层截断公式），极速模式每步最多 127px；单步位移按轴限幅 ±127，步间按移动延时随机 Sleep。Win32 移动光标使用 `SendInput` 绝对事件而不是 `SetCursorPos`：`SetCursorPos` 虽然能改变光标坐标，但不会向应用投递鼠标移动输入，画图等按住鼠标记录轨迹的应用收不到中间点，只会画出起点到终点的直线；改用 `SendInput` 后轨迹在画图类应用中可见。轨迹形状与耗时同类，随机控制点与硬件随机数不同，不保证逐帧完全一致。

画圆脚本自身的 `wait` 合计约 `3238ms`。对齐前 gbil 总耗时约 `3795ms`、Win32 约 `3252ms`；差异主要来自 gbil 的绝对移动轨迹耗时。`2.1.1` 最终回归中 gbil 总耗时约 `3800ms`、Win32 约 `3856ms`，差距约 `56ms`（约 1.5%）；Win32 在保留可感知轨迹的同时继续使用 `SendInput`/`SetCursorPos` 实现。

### 2026-12-20 后端语义对齐（续）

进一步修复了以下不一致，均已用 JSON-RPC + 系统按键状态独立轮询回归：

- **鼠标键编号**：gbil SDK 的 `2=中键、3=右键` 在后端入口互换为 EasyKM 的 `2=右键、3=中键`，右键命令不再触发中键。
- **键名别名**：`return/escape/del/control/lctrl/lshift/lalt/lwin/rwin/plus/minus/dot/comma` 等别名统一映射到两个 SDK 都能识别的形式；`lwin/rwin` 在 gbil 上映射为通用 Win 键（SDK 不支持右 Win 专用键）。两个后端共用 `keyNames.h`，`"A"` 与 `"a"` 始终等价。
- **按键状态查询**：gbil 不再只查硬件自身状态，改为与 Win32 一样读取 Windows 全局按键状态。
- **滚轮键号 4/5**：在分派层统一转成一次滚轮事件，不再让 gbil 误触侧键、Win32 静默无效；滚轮没有按下/释放阶段，查询状态恒为 0。
- **延时参数**：非法范围在两个后端统一钳制为 `mind>=0`、`maxd>=mind`，不再一个返回 1、一个返回 0。
- **移动返回值**：轨迹步数属于后端内部实现，对外统一为成功 `1` / 失败 `0`，避免 `lastResult` 因后端不同而变化；落点仍保持精确一致。

## 调试

### 调试模型：两个角色、三种进程

任何调试都有两个角色，先分清才不会混淆：

| 角色 | 是什么 | 本项目中的实例 |
|---|---|---|
| **被调试进程（debuggee）** | 真正干活的应用程序进程 | Electron 主进程、渲染进程、`easymkm-native.exe` |
| **调试器（debugger）** | VS Code 中的独立工具组件，只观察和控制，不执行业务逻辑 | Node 调试器、Chrome 调试器、C++ 调试器 |

调试器不会复制出一个新的被调试进程。类似浏览器 F12：DevTools 是调试器，网页是被调试对象，网页不会因为打开 DevTools 就多加载一份。

本项目有 3 个被调试进程，对应 3 种调试器。原因是**不同运行时说不同的调试协议**，调试器必须懂对方协议才能对话：

| 被调试进程 | 内部运行时 | 调试协议 | 连接通道 | 调试配置（`launch.json`） |
|---|---|---|---|---|
| Electron 主进程 | Node.js | V8 Inspector | 端口 **9229** | `Main`（`type: node`） |
| 渲染进程 | Chromium | Chrome DevTools Protocol | 端口 **9222** | `Renderer`（`type: chrome`） |
| C++ 子进程 | 原生 Windows 程序 | Windows 调试 API | 进程 **PID** | `Native (attach)`（`type: cppvsdbg`） |

`type` 字段决定用哪个调试器，调试器决定能和谁对话，三者不能混用。

**launch 与 attach 的区别**：

- **launch**：调试器亲自把程序启动起来，按 F5 后程序从无到有，直接在断点处停下。
- **attach**：程序已经在运行，调试器事后连上去。

本项目的 `Main` / `Renderer` 配置是 `request: "attach"` 加 `preLaunchTask: forge:start:debug`——先由 Forge 任务启动 Electron（间接 launch），再由调试器 attach 到 9229/9222。`Native (attach)` 是纯 attach。

### Electron 调试

`Main + Renderer`（compound）：同时调试主进程与渲染进程，通过 `forge:start:debug` 任务启动。两者都有可交互的调试控制台：

- **渲染进程控制台**：Chrome DevTools 风格，可直接执行 JS 改页面，例如 `document.body.style.background = 'black'`。
- **主进程控制台**：Node 风格，可执行 JS 调用 Electron API 或操作变量。

这类控制台本质是 **REPL**（交互式运行环境），能执行任意语句、调用函数、修改程序状态。

### C++ 调试（attach 方式）

C++ exe 是 Electron 的子进程，**没有独立的 launch 配置**（避免两个 exe 同时控制设备冲突）。调试时需要「先启动、再附加」。

**关键前提：必须用 Debug 构建**。Release 构建（默认 `npm run build:native`）不带调试符号（无 PDB），断点打在源码上永远不会命中——调试器无法把源码行号映射到 exe 的机器码。Debug 构建带 `/Zi` 符号并生成 PDB，才能断点调试。

两种构建的区别：

| 命令 | 构建类型 | 输出目录 | 调试符号 | 用途 |
|---|---|---|---|---|
| `npm run build:native` | Release | `src/native/build/` | 无 | 日常运行、打包 |
| `npm run build:native:debug` | Debug | `src/native/build-debug/` | 有（PDB） | 断点调试 |

主进程在开发模式下会在 `build-debug/` 与 `build/` 中**选择修改时间较新的构建**，日志会打印 `[native] using DEBUG|RELEASE build: <路径> (mtime ...)`；因此只重编一边也不会误用旧版。要确保 C++ 断点可用，请在启动前运行 `npm run build:native:debug`（它通常比 Release 新）。打包时始终使用 Release 产物，Debug 目录不会被打进包。

调试步骤：

1. **确认前置条件**：已安装 VS Code 的 C/C++ 扩展（`ms-vscode.cpptools`），且已执行过 **`npm run build:native:debug`** 生成带符号的 exe（这一步不能省，否则断点无效）。
2. **启动 Electron**：终端运行 `npm run start`，它会拉起最新构建的 `easymkm-native.exe`（通常为 Debug 版）。看到日志 `[native] using DEBUG build: ...` 和 `[native] ready, backend = ...` 说明带符号的 C++ 进程已就绪；若显示 `using RELEASE build`，说明 Debug 构建比 Release 旧，请重新执行 `npm run build:native:debug`。
3. **附加调试器**：在 VS Code 左侧「运行和调试」面板的配置下拉框中选择 **`Native (attach)`**，按 F5。
4. **选择进程**：弹出的「附加到进程」窗口顶部有一个搜索框（提示"进程名或 PID"）。**必须先在这里输入 `easymkm`**，列表会过滤出 `easymkm-native.exe`，选中它回车。
   - 不要直接翻列表找——进程按首字母排序，`easymkm-native.exe` 排在很后面。
   - 如果没选中任何进程就关闭窗口，会报「无法选择进程」错误，重新执行第 3、4 步即可。
   - 如果搜 `easymkm` 完全没有结果，说明 C++ 进程已退出，需要重新启动调试会话。
5. **打断点并触发**：在 `main.cpp` 的 `dispatch()` 或 `backend_gbil.cpp` / `backend_win32.cpp` 的命令实现处打断点（行号左侧点击出现红点）。C++ 进程长驻在 `while (std::getline(std::cin, line))` 等待命令；在应用里进入鼠标连点页并点击「启动」，脚本会持续调用 `pressandreleasemousebutton`，命令经 IPC 传到 C++，命中断点后暂停。

> **如果下拉框里找不到 `Native (attach)`**：`.vscode/launch.json` 的改动有时不会被 VS Code 立即识别。按 `Ctrl+Shift+P` → 输入 `Developer: Reload Window` 回车，重新加载窗口后即可看到。这个配置依赖 C/C++ 扩展提供的 `cppvsdbg` 调试器类型，扩展未安装时配置不会显示。

> **附加后的行为**：断点命中时整个 C++ 进程暂停，Electron 发来的命令排队等待。F10 逐行、F11 进入函数、F5 继续运行。调试结束不要直接点停止后继续用应用——退出 Electron 时会由主进程发 shutdown 让 C++ 端执行 `closedevice()`。

#### C++ 调试控制台能输入什么（与 JS 的关键区别）

C++ 的调试控制台**不是 REPL**，只是表达式求值器：

| 对比项 | JS 调试控制台 | C++ 调试控制台 |
|---|---|---|
| 本质 | REPL，可执行任意代码 | 表达式求值器，只能"读"当前暂停位置可访问的表达式 |
| 修改程序状态 | 可以（`document.body.style...`） | 基本不能，不能执行任意语句、不能改内存 |
| 调用函数 | 可以（`fetch()`、`app.quit()`） | 默认禁止调用任意函数 |
| 典型用法 | 改样式、调接口、试代码片段 | 打印变量、简单计算 |

所以 C++ 调试靠的是**断点 + 单步 + 看变量**，不是在控制台里敲命令改行为。程序暂停在 `dispatch()` 时，控制台可输入查看表达式：

| 输入 | 结果 |
|---|---|
| `method` | 显示当前方法名，如 `"movemouseto"` |
| `params` | 显示参数 JSON 对象 |
| `params.at("x").get<int>()` | 显示参数值 `500` |
| `g_backend->name()` | 显示 `"gbil"` 或 `"win32"` |

更直观的方式是用「变量」面板和鼠标悬停查看变量值。

#### 不启动 Electron 单独调试 C++

只想验证 C++ 逻辑时，可以绕过 Electron，直接开一个终端和 exe 对话：

```bash
G:\JavaScript\EasyKM\src\native\build\easymkm-native.exe
```

启动后每行输入一条 JSON 命令并回车：

```json
{"id":1,"method":"getmousex","params":{}}
{"id":2,"method":"movemouseto","params":{"x":500,"y":500}}
{"id":3,"method":"shutdown","params":{}}
```

此时可在 `main.cpp` 打断点，用终端命令触发。注意：不要和 Electron 同时运行这个 exe，两个进程会同时控制设备产生冲突。

### 常见调试故障

| 现象 | 原因 | 处理 |
|---|---|---|
| 下拉框没有 `Native (attach)` | VS Code 未刷新 launch.json，或缺少 C/C++ 扩展 | `Ctrl+Shift+P` → `Developer: Reload Window`；确认已装 `ms-vscode.cpptools` |
| 「无法选择进程」 | 进程选择器未选中任何进程就关闭 | 重新执行附加步骤，在搜索框输入 `easymkm` 后选中进程 |
| `Could not connect to debug target at http://localhost:9222` | Forge 后台任务残留：Electron 已退出但 forge 进程还在，VS Code 误以为任务仍在运行，不再重新启动 | 按 `Shift+F5` 停止所有调试会话 → 终端面板终止 `forge:start:debug` 任务（垃圾桶图标）→ 重新 F5。关键是不能跳过终止任务这一步 |
| 断点打在 `.cpp` 上但从不命中，程序正常运行 | exe 是 Release 构建，没有 PDB 调试符号，调试器无法把源码行号映射到机器码 | 改用 `npm run build:native:debug` 生成带符号的 Debug 构建，确认日志出现 `[native] using DEBUG build` 后再附加 |
| 链接阶段报 `ld.exe: cannot find /nologo`、`cannot find kernel32.lib` | CMake 探测链接器时从系统 PATH 找到了 MinGW 的 `ld.exe`（本机 PATH 含 `D:\MinGW\...\mingw64\bin`），而不是 MSVC 的 `link.exe`；MinGW 链接器不认 MSVC 参数 | 两个 preset 已显式指定 `CMAKE_LINKER`/`CMAKE_AR`/`CMAKE_RC_COMPILER`/`CMAKE_MT` 为 MSVC 路径；`build.ps1` 的 configure 带 `--fresh` 强制刷新缓存，避免旧 cache 里残留 MinGW 路径。若换 MSVC 版本需同步更新这些路径 |
| `CMake Error: No preset specified for --preset` | `build.ps1` 文件编码/换行符损坏（常见于用无 BOM 的 UTF-8 或混合 CRLF/LF 保存含中文的 ps1），Windows PowerShell 5.1 解析脚本出错 | 脚本已改为 UTF-8 with BOM + 纯英文注释 + LF 换行；若再次出现，检查文件编码是否被编辑器改成无 BOM |
| `ninja: no work to do.` | 源文件无变化，增量构建无需重编译 | 正常成功；修改 `.cpp`/`.h` 后重建才会更新 exe 时间戳 |

## DPI 感知与坐标约定（2026-12-19）

`easymkm-native.exe` 在 `main()` 的最开头调用 `SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)`（失败时依次回退 `DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE` 和 `SetProcessDPIAware()`）声明 **Per-Monitor V2 DPI 感知**，必须早于任何窗口、DC、系统度量或钩子调用。Electron 主进程自身有 DPI 感知，但子进程不继承，必须单独声明。

> 为什么不用 manifest：曾尝试用 `.rc` 资源或链接器 `/MANIFESTINPUT` 嵌入自定义 manifest，但 CMake 会为 MSVC 自动生成并嵌入默认 manifest，与自定义 manifest 冲突（`CVT1100: 资源重复`；Debug 增量链接还会报 `LNK1220`），因此改用入口处运行时调用，Debug/Release 行为一致且无需额外的 RC 资源。

### 为什么要声明
若 native 进程没有 DPI 感知，Windows 会对 125%/150%/200% 等缩放执行坐标虚拟化，导致：

- `GetSystemMetrics(SM_CXVIRTUALSCREEN)` 返回逻辑尺寸（例：物理 3000×2000、200% 时返回 1500×1000），`BitBlt` 只复制左上角 1500×1000 个物理像素，即“只截到屏幕左上四分之一”；截出的比例仍是 3:2，整体视图看起来正常但内容缺失。
- `SetCursorPos` / `GetCursorPos` 走虚拟化逻辑坐标：Win32 后端“移动到 750,500”实际落到物理 (1500,1000)（屏幕正中）。
- gbil 硬件 SDK 的绝对定位实际是“读当前光标坐标 → 算差值 → 分批发相对计数”的开环实现；Windows 10 1709 起系统会按显示器缩放倍率放大相对鼠标输入，高缩放下会严重过冲（详见下节）。
- `GetPixel`、定格位图按物理像素读取，而鼠标坐标是逻辑坐标，取点取色颜色错位；录制钩子坐标与 gbil 回放坐标也可能不一致。

### 统一后的约定
- native 侧（截屏、定格位图、放大镜、整体视图、`getPixelColor`、`getCursorPos`、Win32/gbil 鼠标移动、录制钩子）全部使用**物理像素坐标系**；坐标原点为虚拟桌面左上角（副屏在主屏左侧时可能为负）。
- 系统缩放不再影响脚本坐标语义：3000×2000、200% 屏幕上，截屏为完整 3000×2000，屏幕正中央坐标是 `(1500,1000)`；两种鼠标后端落点一致。
- Electron 窗口层（主窗口居中、BrowserWindow 尺寸、渲染层布局）仍使用 DIP；不要把它与 native/脚本坐标混用。取色窗口未截屏时的占位比例已改为走 native `getvirtualscreen`（物理虚拟桌面尺寸），失败时才回退 Electron 显示信息。

### 高缩放下的 gbil 鼠标移动（2026-12-20）
Windows 10 1709 起，系统会按**光标所在显示器的缩放倍率**放大相对鼠标输入：200% 时硬件每上报 1 个计数，光标移动 2 个物理像素。gbil SDK 的 `movemouseto` / `setmouseposition` 反汇编确认是开环实现——调用 `GetCursorPos` 读当前坐标，算出与目标的差值，再按“1 计数 = 1 像素”分批发相对计数（不会在循环里回读坐标）。native 声明 Per-Monitor V2 后 `GetCursorPos` 返回物理像素，差值本身已经翻倍，随后又被系统按缩放再放大一次，所以在 200% 屏幕上即使目标只差几百像素也会严重过冲，甚至冲到屏幕边缘 `(0,0)` 或负坐标；而 Win32 后端直接用 `SetCursorPos`，不受相对输入放大影响，表现正常。

`src/native/src/backend_gbil.cpp` 的对应处理：
- **倍率计算**：`mouseInputScaleAt()` 用 `shcore!GetDpiForMonitor(MDT_EFFECTIVE_DPI)` 取光标所在显示器的 DPI / 96，失败回退 `GetDeviceCaps(LOGPIXELSX)`；≤1 时保持原样直接转发。
- **绝对定位**：`movemouseto`（`setmouseposition` 也走它）把目标换算成“计数坐标” `p + round((target - p) / scale)` 传给 gbil，保留 gbil 的轨迹/速度/延迟；结束后 `settleToPhysicalTarget` 按物理坐标闭环收尾——先等待异步 HID 上报落定，再按残差补发相对计数，最后用 `SetCursorPos` 精确落点并核验短时间后没有滞后上报把光标带走。**闭环收尾不只在 `scale > 1` 时执行**：即使 100% 缩放，指针速度或“提高指针精确度”设置也会使开环相对计数落点偏离，因此 100% 缩放同样按物理坐标闭环修正。
- **相对移动**：`movemouserelative` 的物理位移同样除以 `scale` 后下发；发完后和绝对定位一样，以 `p + (x, y)`（钳制到虚拟桌面边界）为物理目标调用 `settleToPhysicalTarget` 闭环收尾。系统开启“提高指针精确度”（鼠标加速）时会按速度曲线放大相对计数，导致相对位移超出目标，因此也必须闭环。这里会短暂过冲再补差（极端情况下由 `SetCursorPos` 收尾），调用耗时比 Win32 直接用 `SetCursorPos` 更长。
- **异步时序坑**：gbil 的相对移动会很快返回，光标随后才落定（单次相对调用约 2ms 返回、10~100ms 内到位；绝对定位的轨迹约每 10ms 上报一步）。闭环等待必须“位置连续稳定 50ms”后再采样；如果像最初版本那样 `Sleep(2)` 就回读，会在上一批上报还在途中时误判误差并补发计数，反而把光标带偏。`SetCursorPos` 之后还要再等 25ms 复核一次，防止队列里滞后的相对上报把光标带走。

### 修改 DPI/坐标相关代码时的注意点
1. **旧脚本坐标会变**：在非 100% 缩放屏幕上用 3.4.0 及更早版本录制或手写的旧脚本，如果当时按 Win32 逻辑坐标保存（例如 200% 下用 750,500 表示屏幕中心），升级到物理坐标后需要重新录制或按缩放倍率换算；100% 缩放环境不受影响。
2. **Win32 移动轨迹时长变长**：`movemouseto` / `setmouseposition` 的步数按距离计算，坐标变为物理像素后，200% 下相同屏幕比例的距离步数约翻倍，耗时会比旧 Win32 逻辑坐标行为更长；这是与 gbil 物理坐标对齐后的正常结果。
3. **两版 native 都要重编**：DPI 感知调用随源码编译进 exe，改动后必须同时重新生成 `src/native/build`（Release）和 `src/native/build-debug`（Debug）；开发模式会加载两者中修改时间较新的 exe（`initEasyKM.js` 打印 `using DEBUG/RELEASE build`），未重编的另一版会因时间较旧被忽略；打包始终使用 Release 版。若改用 manifest 方案，注意 CMake 自动生成的默认 manifest 可能导致 `CVT1100` 资源重复或 Debug 链接 `LNK1220`，不要同时用 `.rc` 嵌入 `RT_MANIFEST`。
4. **混合缩放多屏要复测**：例如主屏 150% + 副屏 100%、副屏位于主屏左侧带负原点，应确认 `getvirtualscreen` / `freezescreen` 返回完整并集、整体视图点击定位与放大镜取色一致。
5. **不要给 native 加回基于 Electron DIP 的坐标换算**：native 与 Electron 的坐标空间相互独立；取色窗口需要屏幕大小时统一走 native `getvirtualscreen`，渲染层只消费其返回的宽高。
6. **保持不变的限制**：独占全屏 / DirectX / DRM 画面仍可能取不到真实像素；gbil 对负坐标的限制仍是独立问题，不会因 DPI 修改消失。
7. **运行中修改系统缩放**：Per-Monitor V2 会处理 DPI 变化，但若修改后行为异常，先确认运行的是重新编译后的 exe，再重启应用复测。
8. **探针模式禁止污染 stdout**：`--probe` 的输出只有一行 JSON，父进程还会把子进程 stderr 单独重定向到 `NUL`；入口处任何诊断日志在探针模式下必须静默。曾因 DPI 级别日志写到 stderr、而探针把 stderr 合并进 stdout 管道，导致 `json::parse` 失败，即使硬件在位也被误判为 `dllOk=false/hardware=false` 并静默降级 Win32。排查此类“硬件检测不到”问题时，先运行 `easymkm-native.exe --probe 2>&1` 确认输出是否为纯 JSON。
9. **不要删掉 gbil 的缩放换算与闭环收尾**：直接转发 `gbilApi().movemouseto(x, y)` 在 200% 缩放下会复现冲向左上/负坐标的问题；`movemouserelative` 也必须除倍率并做闭环收尾——系统开启“提高指针精确度”时相对计数会被加速放大，去掉闭环会偏。相对移动的闭环可能短暂过冲/补差，调用耗时比 Win32 的 `SetCursorPos` 长；若脚本对耗时敏感，可改用 `移动鼠标到` 绝对定位（精确但有轨迹延时）。若把 `setmouseposition` 改回 gbil 原生函数，要确认它同样受相对输入放大影响并补测。

## 已知限制

1. **Win32 参数类命令为近似模拟**：延迟用 `Sleep`、速度用步长缩放，与专用硬件的行为不完全一致。
2. **`gbil.h` 编码**：使用 UTF-8-BOM 版（来自老项目 `34292fc`），消除 MSVC 的 C4828 警告。
3. **构建脚本路径写死**：`build.ps1` 中 VS 安装路径、`CMakePresets.json` 中 `VCPKG_ROOT` 为固定值，换环境需修改。
4. **硬件检测时机**：仅在 exe 启动时检测一次；运行中插拔设备不会自动切换后端，需重启应用。
5. **ready 事件**：C++ 首行输出为事件消息而非 RPC 响应，主进程必须先消费它，否则响应错位。
6. **鼠标定位语义**：`movemouserelative` 立即移动，`movemouseto` / `setmouseposition` 直接落到目标坐标，三者都没有相对位移缓存；两个后端行为一致、落点均为物理像素。非 100% 缩放下 gbil 后端会把物理位移/目标按光标所在显示器倍率换算成相对计数后下发。注意 Windows 指针加速开启时相对计数会被放大：gbil 的相对移动现在用 `settleToPhysicalTarget` 闭环收尾（调用较 Win32 慢，可能短暂过冲），绝对定位的 gbil 轨迹也带闭环，落点精确。
7. **录制粒度**：录制只保留物理键鼠事件和屏幕坐标采样，不保留鼠标中间轨迹；左右修饰键统一为 Shift/Ctrl/Alt 通用 VK，无法区分左右键。注入事件和录制热键不会进入脚本。
8. **录制高权限窗口需要管理员权限**：录制依赖 `WH_KEYBOARD_LL` / `WH_MOUSE_LL` 全局钩子，受 Windows UIPI（用户界面特权隔离）约束。以普通权限运行时，无法接收完整性级别更高的窗口（例如以管理员身份运行的程序）的键鼠事件，表现为录制启动成功但捕捉不到操作、生成的脚本为空。以管理员身份启动 EasyKM 后即可正常录制这类窗口。打包版每次进程启动时通过 `whoami /groups` 检测完整性级别，非管理员启动会在主窗口弹出「当前以普通权限运行」提示并可选「以管理员模式重启」（取消 UAC 则保持现状；开发模式不弹提示，沿用启动开发环境的权限）；为不影响标准用户，不强制以管理员身份启动，也没有在打包清单中声明 `requireAdministrator`，录制弹窗中仍会给出风险提示。
9. **非 100% 缩放下的旧脚本**：自 v3.4.x 起 native 声明 Per-Monitor V2 DPI 感知，全部坐标统一为物理像素；此前在缩放屏幕上按逻辑坐标保存的旧脚本可能偏移，需要重新录制或换算。详见「DPI 感知与坐标约定」。
10. **长耗时命令与停止（cancel）**：native RPC 默认不再设置 5 秒请求超时——鼠标轨迹的耗时由「设置鼠标移动延迟」决定（例如最大值 800ms × 几十步可持续数十秒），固定超时会在命令正常执行时误报 `native request timeout`，脚本已报错但 native 仍在移动。native 的 stdin 改由独立读取线程处理：主线程执行长命令时，`cancel` 请求仍会被立即读取、响应并唤醒等待，因此按停止快捷键（默认 F8）或启动新脚本时能马上中断进行中的操作；`cancel` 按 stdin 到达顺序编号，只作用于它之前发出的命令，随后的 `releaseallkey` / `releaseallmousebutton` 清理请求不受影响。Win32 后端的移动/按键/字符串输入在步间等待中检查取消，停止后光标停在当前位置并跳过落到目标；gbil 后端的 SDK 是单次阻塞调用，无法打断 DLL 内部的逐步上报，`cancel` 在其返回后生效（不再做闭环收尾），因此硬件后端下停止一个极大延迟的移动可能要等当前这次移动结束。Surface 实测（win32、延迟 800ms）：发送 cancel 后约 2~3ms 返回，光标停在原地不再移动。
11. **混合缩放多屏 / 系统缩放运行中调整**：需在 100%/150%/200% 混合 DPI、副屏负坐标下复测取色与鼠标定位；独占全屏 / DirectX / DRM 取不到真实像素和 gbil 负坐标限制仍然存在。
12. **功能边界**：当前提供键鼠输入模拟、固定点与区域取色、按指定区域获取画面 / 模板匹配 / 文字识别（Windows 内置离线 OCR）以及基于窗口枚举的坐标/窗口控制；不提供全屏无差别图像扫描、进程注入、读取内存或修改网络封包等功能。图像识别仅在脚本显式调用相关命令、且限定在用户指定区域内执行（取区域图片、文字识别、搜索图片位置及其相对变体）；区域截图走屏幕像素（`BitBlt`），独占全屏 / DirectX / DRM 画面可能截到黑屏或取不到真实内容；OCR 依赖系统已安装的 OCR 语言包，缺少时命令明确报错；模板匹配通过静态链接进 native 的 OpenCV 在本机完成，不联网、不加载目标进程。图片对象与脚本一同保存在脚本目录中，导出 zip 会包含被脚本目录收录的图片。
