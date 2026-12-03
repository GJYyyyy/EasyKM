# EasyKM

基于 Electron 的键鼠自动化工具。C++ 层封装硬件 SDK 与 Win32 备用实现，Electron 负责界面与进程管理。

## 项目结构

```
src/
├── main.js              Electron 主进程：启动/管理 C++ 子进程、IPC 桥接
├── preload.js           向渲染进程暴露 window.easykm API
├── renderer/            界面（演示代码）
└── native/              C++ 子进程
    ├── CMakeLists.txt
    ├── CMakePresets.json
    ├── build.ps1         环境注入 + 构建脚本
    ├── vcpkg.json        fmt + nlohmann-json
    ├── gbil/             第三方键鼠 SDK（gbil.h 为 UTF-8-BOM 编码）
    ├── src/              backend 抽象 / gbil 后端 / Win32 后端 / JSON-RPC 主循环
    └── build/            编译产物（已 gitignore）
```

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

打包时 `forge.config.js` 的 `extraResource` 会把 `easymkm-native.exe`、`gbild64.dll`、`fmt.dll` 放到 `Resources/` 根目录，主进程通过 `process.resourcesPath` 定位。三个文件缺一不可（缺 `fmt.dll` 会导致 C++ 进程启动失败，exit code `0xC0000135`）。

## 运行机制

```
Electron 主进程启动
  → spawn easymkm-native.exe（stdin/stdout 管道）
  → C++ 启动时自动检测硬件：
      opendevice(0)==1 且 isconnected()!=0 → gbil 后端
      否则 → Win32 SendInput 后端（静默降级，stderr 打印日志）
  → C++ 输出首行 {"event":"ready","backend":"..."}，主进程消费后开始接受命令
  → JS 发 {"id":1,"method":"movemouseto","params":{"x":500,"y":500}}
  → C++ 回 {"id":1,"ok":true,"result":0}
  → Electron 退出时发 shutdown 命令，C++ 调 closedevice() 后退出
```

### 渲染进程调用方式

```js
const r = await window.easykm.invoke('movemouseto', { x: 500, y: 500 })
// r = { ok: true, result: 0 }
const s = await window.easykm.status()
// s = { running: true, ready: true }
```

当前 `src/renderer/` 的两个按钮仅为演示（alert），未接真实调用。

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
| 鼠标参数 | `setpressmousebuttondelay`, `setmousemovementdelay`, `setmousemovementspeed` |

参数说明：
- `byname` 类命令的 `key` 为字符串，如 `"a"`, `"enter"`, `"ctrl"`, `"f1"`（Win32 后端支持常见键名映射）
- `byvalue` 类命令的 `key` 为整数（`presskeybyvalue` 在 Win32 后端按虚拟键码 VK 解释）
- 鼠标按键 `mbtn`：1=左键，2=右键，3=中键
- 滚轮 `z`：正数向上，负数向下（Win32 后端每格换算为 120）
- 参数类命令的 `mind`/`maxd` 单位为毫秒；`setmousemovementspeed` 约定 100=常速、200=两倍速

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

主进程在开发模式下会**优先使用 Debug 构建**（若 `build-debug/` 存在），日志会打印 `[native] using DEBUG build (symbols available)`；否则回退到 Release。打包时始终使用 Release 产物，Debug 目录不会被打进包。

调试步骤：

1. **确认前置条件**：已安装 VS Code 的 C/C++ 扩展（`ms-vscode.cpptools`），且已执行过 **`npm run build:native:debug`** 生成带符号的 exe（这一步不能省，否则断点无效）。
2. **启动 Electron**：终端运行 `npm run start`，它会自动拉起 Debug 版 `easymkm-native.exe`。看到日志 `[native] using DEBUG build` 和 `[native] ready, backend = ...` 说明带符号的 C++ 进程已就绪。
3. **附加调试器**：在 VS Code 左侧「运行和调试」面板的配置下拉框中选择 **`Native (attach)`**，按 F5。
4. **选择进程**：弹出的「附加到进程」窗口顶部有一个搜索框（提示"进程名或 PID"）。**必须先在这里输入 `easymkm`**，列表会过滤出 `easymkm-native.exe`，选中它回车。
   - 不要直接翻列表找——进程按首字母排序，`easymkm-native.exe` 排在很后面。
   - 如果没选中任何进程就关闭窗口，会报「无法选择进程」错误，重新执行第 3、4 步即可。
   - 如果搜 `easymkm` 完全没有结果，说明 C++ 进程已退出，需要重新启动调试会话。
5. **打断点并触发**：在 `main.cpp` 的 `dispatch()` 或 `backend_gbil.cpp` / `backend_win32.cpp` 的命令实现处打断点（行号左侧点击出现红点）。C++ 进程长驻在 `while (std::getline(std::cin, line))` 等待命令，此时在渲染进程控制台调用 `window.easykm.invoke('movemouseto', {x:500, y:500})`，命令经 IPC 传到 C++，命中断点后暂停。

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

## 已知限制

1. **Win32 参数类命令为近似模拟**：延迟用 `Sleep`、速度用步长缩放，与专用硬件的行为不完全一致。
2. **`gbil.h` 编码**：使用 UTF-8-BOM 版（来自老项目 `34292fc`），消除 MSVC 的 C4828 警告。
3. **构建脚本路径写死**：`build.ps1` 中 VS 安装路径、`CMakePresets.json` 中 `VCPKG_ROOT` 为固定值，换环境需修改。
4. **硬件检测时机**：仅在 exe 启动时检测一次；运行中插拔设备不会自动切换后端，需重启应用。
5. **ready 事件**：C++ 首行输出为事件消息而非 RPC 响应，主进程必须先消费它，否则响应错位。
