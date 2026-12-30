---
name: easykm
description: 使用 EasyKM 的本机命令行（EasyKM.exe 子命令）操作正在运行的 EasyKM 键鼠自动化应用：检查状态、创建/校验/修改/导入导出自动化脚本、启动与停止脚本、读写信设置、获取屏幕/像素/鼠标坐标与窗口信息、查看运行日志、响应脚本弹窗。当任务涉及编写或修改 EasyKM 脚本、控制 EasyKM 运行、读取固定点像素颜色或窗口几何信息时使用；不用于非 EasyKM 的通用桌面自动化。
---

# EasyKM 使用手册（Agent Skill）

EasyKM 是 Windows 上的键鼠自动化工具：用户在界面里编写「脚本」（固定点取色、条件判断、循环、键鼠输入、启动程序、弹窗等命令），由 EasyKM 执行真实的键盘鼠标输入。

本 Skill 让 Agent 通过 **EasyKM 自带的本机 CLI** 完成绝大部分操作，不需要屏幕识别或 Computer Use 插件。**界面专属交互**（取色窗口内的截屏放大镜、整体视图点选、编辑器拖拽等）仍由人完成，详见下方「能力边界」。

## 0. 快速接入（每次会话先做）

1. 找到可执行文件（任一）：
   - 已安装版本：`%LOCALAPPDATA%\EasyKM\EasyKM.exe`（安装根入口，参数会转发给 `app-<版本>\EasyKM.exe`），或直接取 `%LOCALAPPDATA%\EasyKM\app-*\EasyKM.exe` 中版本号最高的一个。
   - 本仓库打包产物：`<repo>\out\EasyKM-win32-x64\EasyKM.exe`。
   - 若用户给了 `EASYKM_USER_DATA_DIR` 或 `--user-data-dir`，所有命令都带上同一个 `--user-data-dir <目录>`。
2. 运行 `EasyKM.exe doctor`：
   - 返回 `"ok": true` 且 `"ready": true` 表示 CLI 可用、EasyKM 已在运行且控制接口连通。
   - `"ready": false, "running": false`：先执行 `EasyKM.exe app start --hidden`（启动后台实例并等待就绪），再执行 `doctor` 或 `app status`。
   - `EasyKM.exe help` 没有输出 JSON 或直接弹出窗口：该安装版本过旧、不含 CLI（需要包含本机控制接口的 3.6.0 及以上构建）。改用仓库打包产物或请用户重新打包/安装。
3. 记住调用约定（下文示例用 `EKM` 代表“可执行文件 + 必要参数”）：
   - Windows PowerShell：`& "C:\...\EasyKM.exe" <命令> ...`
   - cmd / 脚本：`"C:\...\EasyKM.exe" <命令> ...`
   - bash：`"/c/.../EasyKM.exe" <命令> ...`
   - 数据命令向 **stdout 输出单个 JSON 对象**；stderr 里的 Chromium 缓存/GPU 英文日志不是错误，忽略。
   - 退出码：`0` 成功；`1` 业务失败（读 JSON 的 `ok:false`、`code`、`error`）；`2` 应用未运行/控制接口不可用（`NOT_RUNNING`/`UNAUTHORIZED`/`PROTOCOL`）；`3` 参数用法错误（`USAGE`）。
   - 需要把结果另存文件时用全局选项 `--result-file <绝对路径>`（同时仍输出到 stdout）；`--out` 只属于 `script export`。

## 1. 安全与操作边界（必须遵守）

- **脚本会发送真实键鼠输入**，影响当前桌面的活动窗口和鼠标位置。对含点击、按键、移动、滚轮、启动程序、弹窗确认的脚本执行 `script start` 前，向用户说明将做什么并确认；用户已明确要求运行时才直接运行。不要为了“试一下”而运行来源不明或会盲点盲敲的脚本。
- 可安全先做的：`script validate`、`script get`、`script list`、`schema`、`pixel`、`cursor`、`screen`、`windows list/info`、`logs`、`settings get` 等只读命令。
- 不要读取、打印或传递 `%APPDATA%\EasyKM\control.json` 中的 `token`；控制接口只在本机 `127.0.0.1` 随机端口工作。不要自行拼接 HTTP 请求或伪造控制文件。
- 录制（`record start`）会采集用户的真实键鼠操作，可能录入敏感输入；未得到用户明确指示不要开始录制。
- CLI 本身只提供固定点取色（`pixel`）和窗口几何信息；按区域取图、文字识别（默认 Windows 内置离线 OCR，可在设置页切换为 Tesseract 5）、搜索图片位置（默认 OpenCV 模板匹配，可切换为自研 NCC 粗到精算法）与图片比较（引擎同上）只作为**脚本命令**在脚本运行时由 EasyKM 在本机执行（仅限用户指定区域，不注入其它进程、不读内存、不改封包），CLI 不直接提供图像识别 op。也不提供进程注入/内存读取/封包修改。
- 脚本运行中禁止编辑/删除/导入脚本和改动设置（返回 `ok:false` 说明运行中）。需要修改先 `script stop` 并等 `app status` 的 `scriptRunning` 为 `false`。
- 不要自动 `app quit` 用户正在使用的 EasyKM；除非用户要求或会话上下文表明可以。测试脚本/设置时优先用隔离 profile：`--user-data-dir <临时目录>` + `app start --hidden`，用完后 `app quit --user-data-dir <临时目录>`。隔离 profile 只在自身目录内做单实例互斥，不会关闭正式实例。
- 保持用户已有脚本与设置：不确定时先 `script get <id>` 并备份（`script export`）；修改只提交需要改动的字段或完整校验过的内容。

## 2. 标准工作流

### A. 查看状态与日志
```powershell
EKM app status                 # 运行态、选中脚本、录制、后端、窗口、lastRun、update、控制端口
EKM doctor                     # 环境 + 连接自检
EKM logs --limit 50            # 最近日志（kind/method/text）；--after <seq> 增量拉取
```
`app status` 关键字段：`running`、`scriptRunning`、`selected`（字符串内置类型或 `{type:"custom",id}`）、`recording`、`lastRun:{status,error,finishedAt}`（`success`/`error`/`stopped`/`timeout`）、`window`、`backends`、`settings`、`log.urls`、`update:{supported,reason,currentVersion,status,error,releaseName,lastCheckedAt}`（`supported=false` 时不能应用内更新；`status` 含 `idle/checking/downloading/downloaded/up-to-date/error/installing/unsupported`）。

### B. 管理脚本
```powershell
EKM script list
EKM script get <ID或精确名称>
EKM script create <名称> [--file 路径 | --data JSON | --stdin]
EKM script update <ID或名称> [--name 新名称] [--file 路径 | --data JSON | --stdin]
EKM script delete <ID或名称>
EKM script select <ID或名称|spamMouseClick|spamKeyPress|none>
EKM script export <ID|名称...> --out C:\abs\path\file.zip [--zip]
EKM script import C:\abs\a.json [C:\abs\b.zip ...] [--decision overwrite|keep-both|skip]
EKM script import-commit <importId> --decision overwrite|keep-both|skip
```
- 脚本可用 ID 或**精确名称**引用；重名时 `script get/select/update` 会报错并要求改用 ID，长期保存请使用 ID。
- 新建脚本用 `script create <名称>`（空脚本），随后用 `script update <ID> --file <文件>` 写入命令；或直接 `script create <名称> --file <文件>` 一步创建带内容脚本。
- `--file` 接受原生脚本记录 `{id,name,createdAt,updatedAt,settings,commands}`（**推荐，与应用内保存格式一致**），也兼容旧版导出文档 `{format:"easykm-script",version:1,script:{...}}`。`script create` 会分配新 `id`，`script update` 保留原 `id/createdAt`。`--data '{"name":...}'` 传内联 JSON；`--stdin` 从标准输入读同样格式。
- 更新会先取当前记录、合并 `settings/commands/name` 后做完整校验；校验失败返回 `code:"VALIDATION"` 且 `errors:[{path,message}]`，不会落盘。
- 导入冲突：无 `--decision` 时返回 `ok:false, code:"NEEDS_DECISION", importId, conflicts`；带 `--decision` 重新 `script import` 或 `script import-commit <importId> --decision ...` 完成。
- 手动编辑脚本目录下的 `<脚本ID>.json` 后应用界面会自动实时刷新（无需重启）；JSON 语法错误或结构非法（脚本 ID 与文件名不一致、`commands` 非数组、未知命令类型等）时，该脚本以损坏占位出现在 `script list`（`broken:true`、`brokenError`、`commands:[]`），`script get/update/export` 与启动报「脚本文件已损坏」，列表与编辑区禁用编辑/启动/导出（仍可删除）；修复文件后自动恢复。
- 内置连点脚本：`spamMouseClick`（鼠标连点）、`spamKeyPress`（键盘连点），用 `script configure <类型> --data '{"intervalMs":500,...}'` 改参数。

### C. 编写 / 修改自动化脚本（核心）
> **从用户对话生成 JSON 脚本时，必须先读 `references/script-json-generation.md`。** 该文件是 AI 生成脚本的强制规范：文件外壳、命令节点、分支子块位置、字段类型与 JSON 文本转义、从对话抽取需求的步骤、完整示例与交付前校验清单都在其中。不要凭记忆猜命令或字段名；本节的流程与它配合使用。
1. 读 `references/script-json-generation.md`（**AI 生成脚本必读**）、`references/script-authoring.md`（格式、分支/循环写法、组合条件树 `params.condition`、`disabled` 禁用命令、函数脚本与调用、区域/图片对象、图像识别命令、可用变量、校验规则）和 `references/commands.md`（全部 59 种命令的字段、类型、必填与可见条件）。也可随时运行 `EKM schema <命令类型>` 取机器可读的字段定义（`if`/`ifElse`/`while` 的默认参数为条件树结构）。
2. 把完整脚本写成 JSON 草稿文件（建议放临时目录，绝对路径），采用与应用内保存一致的**原生脚本记录格式**（根字段 `id/name/createdAt/updatedAt/settings/commands`，不要 `format/version/script` 嵌套，详见 `references/script-json-generation.md`）。文件必须是合法 JSON：无注释、无尾随逗号、UTF-8；分支子命令块放在命令节点顶层而不是 `params` 内；区域/颜色/坐标/图片对象写成 JSON 文本字符串。
3. 离线校验并迭代到通过：
   ```powershell
   EKM validate C:\abs\draft.json
   ```
   返回 `ok`、`errors`（带 `path` 如 `$.script.commands[2].params.minMs`）、`warnings`、`summary`（命令数、类型统计）。`errors` 非空必须修完；`warnings`（如缺 `id`、未知字段、空脚本）按需处理。
4. 写入 EasyKM：
   ```powershell
   EKM script create <名称> --file C:\abs\draft.json    # 新脚本
   EKM script update <ID> --file C:\abs\draft.json      # 覆盖已有脚本内容（保留 id/createdAt）
   ```
   响应含 `script.id`、`warnings`、`summary`。只改名称可用 `script update <ID> --name 新名称`。
5. 导出备份/迁移用 `script export`（统一输出 `.zip`，包含 `<脚本ID>.json` 与 `<脚本ID>/<图片名>.png`；单个脚本也是 zip；旧版单脚本 `.json` 仍可导入，但不含图片）。

### D. 运行、监控与交互
```powershell
EKM script select <ID>          # 选中脚本（script start 会直接启动该 ID/名称，select 可选）
EKM script start <ID或名称|spamMouseClick|spamKeyPress>
EKM script start                # 启动当前选中脚本
EKM script stop                 # 停止当前运行脚本（未运行返回 stopped:false）
EKM app status                  # 轮询 scriptRunning / lastRun
EKM logs --after <seq> --limit 100
```
- `script start` 成功返回 `{ok:true, started:true, kind, scriptId?, name?, delayMs}`；没有选中脚本或录制中会返回 `{ok:false, started:false, reason, error}`。
- 脚本运行到 `showInfo/showConfirm/showInput` 会暂停并等待弹窗响应：
  ```powershell
  EKM dialog list
  EKM dialog respond <id> --ok --value "文本"     # 确认/返回输入值
  EKM dialog respond <id> --cancel               # 取消（布尔类弹窗等价于否）
  EKM dialog respond <id> --response '{"ok":true,"value":"文本"}'
  ```
  脚本执行完后 `app status` 的 `lastRun.status` 为 `success`/`error`/`stopped`/`timeout`，`lastRun.error` 为失败原因。
- 脚本运行期间主进程拒绝修改脚本/设置（`ok:false`），先 `script stop`。
- 录制：
  ```powershell
  EKM record start <新脚本名称> [--mode all|keyboard|mouse|mouseNoMove] [--delay 3000 | --now]
  EKM record status
  EKM record stop
  ```
  `record start` 先进入倒计时（默认 3 秒，主窗口会显示倒计时），期间用户操作将被记录；`record stop` 若有命令则创建脚本并选中，返回 `{created:true, script}`。空录制返回 `created:false`。不要替用户开始/停止录制，除非用户明确要求。

### E. 设置读写
```powershell
EKM settings get
EKM settings set maxRuntimeHours 12
EKM settings set hideWindowOnRun true
EKM settings set commandViewMode compact
EKM settings set backend win32            # 或 gbil；写入用户偏好并立即切换，脚本运行中不可改
EKM settings set ocrEngine tesseract      # 文字识别引擎：windows（默认）| tesseract；运行中不可改
EKM settings set imageMatchEngine native  # 图片识别引擎：opencv（默认）| native；运行中不可改
EKM settings set logEnabled true          # 开启本地 HTTP 日志服务（每次启动默认关闭）
EKM settings set logEnabled false         # 立即关闭并释放端口
EKM settings set logPort 4468             # 仅在日志开启时立即重绑端口（被占用自动顺延）；关闭时仅保存端口
EKM settings set autoStart true           # 仅打包版可用
EKM settings set scriptsDir "D:\EasyKM\scripts"   # 绝对路径，迁移现有脚本
EKM settings set scriptsDir ""            # 恢复默认目录
EKM settings set recordStartHotkey "Ctrl+Alt+F5"   # 组合快捷键，脚本运行/录制中不可改
EKM settings set hotkeys '{"recordStart":"Ctrl+Alt+F5","recordStop":"Ctrl+Alt+F6","start":"Ctrl+Alt+F7","stop":"Ctrl+Alt+F8","pickerToggle":"Ctrl+Alt+F9"}'
```
- `settings get` 额外返回 `installLocation:{currentDir,exeDir,versionDir,isPackaged,isSquirrel,canMigrate,reason}`，用于查看安装位置；迁移安装目录（仅 Setup 安装版）和脚本结束后的 gbil 切换确认框只能在设置页 / 主窗口 GUI 操作。
- 运行后端会随 gbil 硬件插拔自动协调：无脚本运行时拔出自动降级 Win32、偏好为 `gbil` 时插入自动升回 gbil（手动选过 `win32` 则保持）；脚本运行期间一般不切换，但若正用 gbil 跑脚本时硬件被拔出，脚本会暂停并在主窗口弹窗询问「切换到 Win32 并继续 / 停止脚本」（切到 Win32 后从下一条命令继续，偏好不变，只能 GUI 回答）；脚本结束后若硬件在位且当前为 Win32 会弹出确认框询问是否切换到 gbil。`settings set backend` 设置的是用户偏好，自动切换不会改写它。
值按 JSON 解析（数字、布尔、对象），解析失败按字符串。`settings set` 返回 `{ok:true, settings}`；快捷键语法：1–3 个修饰键（Ctrl/Alt/Shift）+ 主键（F1–F12、A–Z、0–9），也兼容单个 F1–F12。热键被占用/非法时返回 `ok:false` 并保留原快捷键（不回退默认）。

### F. 屏幕、像素、鼠标、窗口（只读感知能力）
```powershell
EKM pixel 960 540             # 屏幕物理像素颜色 {x,y,color:{r,g,b,a}}
EKM cursor                    # 当前鼠标坐标（与 pixel 同一坐标空间）
EKM screen                    # 虚拟桌面 {width,height,originX,originY}（可能为负原点）
EKM windows list              # 顶层窗口：[{hwnd,title,processName,className,pid,rect,minimized,maximized}]
EKM windows info <hwnd>
EKM windows action <hwnd> activate
EKM windows action <hwnd> move 0 0
EKM windows action <hwnd> minimize|maximize|restore|close
EKM picker open               # 打开取点取色窗口（窗口内截屏/放大镜仍需人操作）
```
坐标统一为物理像素；`windows info/action` 的 `rect` 是窗口可见外框。

## 3. 能力边界：CLI 可控 vs 仍需 GUI / 人工（或 Computer Use）

| 能力 | CLI（本机控制接口） | 说明 |
| --- | --- | --- |
| 应用状态/显示/隐藏/打开设置窗/退出/请求管理员重启 | ✅ `app status/show/hide/open-settings/quit/restart-admin` | UAC 授权确认框仍需人在桌面点击 |
| 启动应用并等待就绪 | ✅ `app start [--hidden] [--wait ms]` | 已在运行返回 `alreadyRunning:true` |
| 脚本列表/详情/创建/更新/删除/选中/导入/导出 | ✅ `script ...` | 运行中禁止写操作 |
| 内置连点脚本参数 | ✅ `script configure` | |
| 脚本离线校验/命令 schema | ✅ `validate` / `schema` | 不依赖运行实例 |
| 启停并选中脚本、查询上次运行结果 | ✅ `script start/stop/run` + `app status` | 结果通过 `lastRun` 轮询；完成弹窗是 GUI 提示，不阻塞脚本 |
| 录制开始/停止/状态 | ✅ `record start/stop/status` | 录制内容来自真实键鼠输入，需用户在桌面操作 |
| 设置读取/修改（热键、后端、隐藏窗口、最长运行、启动日志、日志端口、文字识别引擎、图片识别引擎、视图、自启、脚本目录） | ✅ `settings get/set` | 自启仅打包版；日志每次启动默认关闭；脚本运行/录制中部分设置禁止修改 |
| 固定点取色、鼠标坐标、虚拟桌面尺寸 | ✅ `pixel` / `cursor` / `screen` | 仅单点颜色，不含图像识别 |
| 按区域取图、文字识别（Windows 内置 OCR 或 Tesseract 5）、搜索图片位置（OpenCV 或自研算法）、图片相等/相似比较 | ⚠️ 仅作为脚本命令 | 在脚本运行时由 GUI 进程调用 native 执行，限定在用户指定区域内；CLI 无对应 op。图片对象需由取点取色窗口「取区域取图片」生成或随 zip 导入；缺少图片、语言包或所选引擎不可用时命令报错并中止脚本（不自动回退另一引擎） |
| 窗口列表/详情/激活/移动/最小化/最大化/还原/关闭 | ✅ `windows ...` | 窗口几何来自原生窗口枚举 |
| 打开取点取色窗口 | ✅ `picker open` | 仅打开窗口 |
| 取色窗口内截屏快照、放大镜、整体视图点选、方向键微调准星、选择目标窗口、窗口控制面板按钮 | ❌ 只能 GUI 操作 | 这是界面专属交互；需要时请用户操作或用 Computer Use 辅助 |
| 主窗口/设置窗/录制弹窗/参数弹窗/脚本完成提示等界面交互 | ❌ 只能 GUI（等价能力多数可由 CLI 直接完成） | 例如改脚本设置/参数用 `script update`，改设置用 `settings set` |
| 编辑器内拖拽排序、右键菜单、撤回/重做、命令级联插入、变量名搜索、命令序号多选与「操作」菜单（复制/禁用/启用/删除）、分支子块折叠 | ❌ 只能 GUI | CLI 用完整脚本 `update` 或 JSON 编辑替代（禁用即给命令节点加 `"disabled": true`），无单条命令级撤销 |
| 脚本等待中的 `showInfo/showConfirm/showInput` 弹窗 | ✅ `dialog list/respond` | 也允许人在 GUI 里点 |
| 以管理员身份重启（UAC 授权） | ⚠️ 请求可由 CLI 发起，确认需 GUI/桌面 | 取消或失败时当前实例继续运行 |
| 运行日志查看 | ✅ `logs`（JSON） | 网页实时日志面板用浏览器访问 `log.urls`，CLI 不渲染页面 |
| 应用内更新（检查、重启安装、免安装版打开发布页） | ❌ 仅 GUI；`app status` 可读取 `update` 状态 | 入口在设置页「更新」与托盘「重启并更新」（仅下载完成后出现）；仅通过 Setup.exe 安装的版本支持，检查失败不影响使用；脚本运行/录制中不能重启安装 |
| 安装/升级/卸载/Squirrel 事件、托盘菜单点击 | ❌ 无 CLI | 托盘菜单项对应操作多数有 CLI 等价命令（启动/停止/录制/设置/退出）；应用内更新入口仅 GUI |
| 安装位置查看 | ✅ `settings get` 的 `installLocation` | 仅 Setup 安装版支持应用内迁移；目录选择与迁移/重启只能在设置页「安装位置」操作，CLI 无迁移命令；免安装版直接移动文件夹 |
| 反馈与建议（应用内表单 → 系统浏览器打开预填 GitHub Issue） | ❌ 仅 GUI | 托盘「反馈与建议」或设置页按钮打开；需用户登录 GitHub 并手动提交，CLI 无对应命令 |
| 进程注入/读内存/改封包/后台窗口定向消息/全屏无差别图像扫描 | ❌ 不提供 | 产品边界（`KNOWN_LIMITS` 见 README）；不要承诺 |

## 4. 常见错误与处理

| 现象 | 含义 / 处理 |
| --- | --- |
| 退出码 2，`code:"NOT_RUNNING"` | 应用没运行或控制文件失效：`app start --hidden` 后再试；若仍失败看 `doctor`（确认用了同一个 `--user-data-dir`） |
| `code:"UNAUTHORIZED"` | `control.json` 已过期/实例重启中：重启 EasyKM 后重试；不要手改 token |
| `code:"START_TIMEOUT"` | 启动等待超时：查看是否有 UAC 提示或单实例冲突（同机器已有正式实例或旧实例占锁，且你未使用隔离目录）；不要重复强杀用户实例 |
| `code:"VALIDATION"` | 离线/合并校验失败：按 `errors[].path` 修改草稿文件再 `validate` |
| `code:"NEEDS_DECISION"` | 导入同名冲突：`script import-commit <importId> --decision overwrite|keep-both|skip` |
| `ok:false`“脚本运行中不能…” | 先 `script stop`，轮询 `app status` 直到 `scriptRunning:false` |
| `script start` 返回 `started:false, reason:"no script selected"` | 没有选中脚本：`script select <ID>` 或 `script start <ID|名称>` |
| 命令无输出/直接弹出主窗口 | 该版本无 CLI 或参数不是已知子命令（未知首参数按正常 GUI 启动）；用 `EasyKM.exe help` 确认版本，或加 `--cli` 强制 |

## 5. 参考文件

- `references/cli.md`：全部命令、子命令、选项、返回字段与示例。
- `references/commands.md`：59 种脚本命令的字段表（由 `node scripts/export-command-schema.mjs` 自动生成，勿手改）。
- `references/script-json-generation.md`：**从对话生成 JSON 脚本的 AI 必读规范**——文件外壳、命令节点与分支块位置、字段类型与 JSON 文本转义、需求抽取步骤、完整示例、校验与交付清单。
- `references/script-authoring.md`：脚本 JSON 结构、嵌套块、条件表达式、坐标/颜色/区域/图片对象、图像识别命令、函数脚本与调用、常见写法与校验规则。
- `scripts/check-install.mjs`：跨平台 Node 自检脚本（定位 `EasyKM.exe` 并调用 `doctor`）：`node scripts/check-install.mjs [--exe <路径>] [--user-data-dir <目录>]`。
- `SKILL-standalone.md`：上述 5 份文档的**单文件合并版**（`node scripts/build-standalone.mjs` 生成），供只能手动上传单个文件、无法按需读取关联文件的聊天式 AI 使用；Agent 使用分层版即可。
