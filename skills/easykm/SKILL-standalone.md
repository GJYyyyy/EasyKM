# EasyKM 单文件使用手册（供不支持自动读取关联文件的聊天式 AI 使用）

> 本文件由 `node scripts/build-standalone.mjs` 合并 `SKILL.md` 与 `references/` 下全部说明文档自动生成，请勿手工修改。
> 支持自动按需读取文件的 Agent（如 Claude Code、WorkBuddy）请使用分层版 `SKILL.md` + `references/`，避免一次加载全部内容。
> **从用户对话生成脚本文件时，必须以本文件的「从对话生成 JSON 脚本规范」为准，输出应用内保存的原生脚本记录 JSON**（根字段 `id/name/createdAt/updatedAt/settings/commands`，不要 `format/version/script` 嵌套）。

---

## 附录 A：主手册（SKILL.md）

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

---

## 附录 B：从对话生成 JSON 脚本规范（script-json-generation.md）

# 从对话生成 EasyKM JSON 脚本规范（AI 必读）

本文件面向需要根据用户对话编写 EasyKM 脚本的 Agent。目标是：读完后能把自然语言需求落成**可校验、可导入的 JSON 脚本文件**，而不是只给伪代码或聊天里的片段。

## 0. 读取顺序与硬性要求

在写任何脚本前，按顺序读取：

1. 本文件：外壳、字段、类型、流程和交付要求。
2. `references/script-authoring.md`：脚本语义、条件树、坐标/颜色/区域/图片对象、函数脚本等详细说明。
3. 涉及具体命令时，查 `references/commands.md`，或运行 `EasyKM.exe schema <命令类型>` 获取当前版本的真实字段定义（推荐，避免旧文档与实现不一致）。

硬性要求：

- **不要凭记忆猜字段名、命令类型或选项值**。命令类型必须来自 `commands.md` / `schema`，字段必须符合该命令的 `visibleWhenAll` 可见条件。
- **必须生成真实 JSON 文件**（UTF-8、无注释、无尾随逗号、无 Markdown 代码围栏），写入用户指定的路径；用户未指定时写入临时目录并在回复中给出绝对路径。
- **必须执行 `EasyKM.exe validate <文件>`**，直到 `errors` 为空；把 `warnings` 中不合理的字段修正。无法执行 CLI 时，也要按本规范自查并把草稿交给用户校验。
- **不要擅自启动脚本**。生成、修改、校验完成即可；`script start` 会发送真实键鼠输入，必须先征得用户明确同意。
- 需求缺少关键信息（坐标、按键、窗口标题、循环次数、图片对象等）时先向用户确认，不要编造坐标或图片文件名。用户允许时可以用 `comment` 命令留下待填写说明，并在回复中明确标出未完成项。

## 1. 文件外壳（必须与应用内保存格式一致）

**生成原生脚本记录 JSON**：根字段直接是 `id`、`name`、`createdAt`、`updatedAt`、`settings`、`commands`，不要包 `format`/`version`/`script`。这与 EasyKM 界面保存的 `<脚本ID>.json` 完全一致，`validate`、`script create --file`、`script update --file` 都直接接受。

```json
{
  "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "name": "示例脚本",
  "createdAt": 1798650000000,
  "updatedAt": 1798650000000,
  "settings": {
    "scriptType": "normal",
    "loopCount": 1,
    "delayMs": 3000,
    "intervalMs": 3000
  },
  "commands": []
}
```

- `id`：脚本 ID，只能包含字母、数字、下划线、短横线（`^[A-Za-z0-9_-]+$`）；生成一个新的 UUID（如 `a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d`）即可。注意：`script create --file` 会忽略草稿里的 `id` 并分配新 ID；若要把文件直接放进脚本目录，文件名必须与 `id` 相同（`<id>.json`）。修改已有脚本用 `script update <ID> --file`，并保留原 `id` 与 `createdAt`。
- `createdAt` / `updatedAt`：Unix 毫秒时间戳**数字**（如 `1798650000000`，不要用字符串或 ISO 文本）；生成时取当前时间，两者可相同。
- `name`：1–32 个字符，只允许中文、字母、数字、空格、`_`、`-`，不能使用 Windows 保留名（CON/PRN/AUX/NUL/COM1…/LPT1…）。
- `settings.scriptType`：普通脚本用 `normal`，函数脚本用 `function`（函数脚本 `loopCount/delayMs/intervalMs` 运行期固定为 `1/0/0`）。
- 不要生成 `format`、`version`、`script` 嵌套外壳；那是旧版导出/导入的兼容格式，不是应用内脚本文件格式。
- 只接受合法 JSON：双引号、无注释、无尾随逗号；Windows 路径在 JSON 中写双反斜杠，例如 `"C:\\Windows\\System32\\notepad.exe"`。
- 不存在「JSON 注释」语法；脚本内说明用 `comment` 命令：`{ "type": "comment", "params": { "text": "说明文字" } }`。

## 2. 命令节点与块结构

每条命令都是对象：

```json
{
  "id": "cmd_1798650000000_ab12cd",
  "type": "命令类型",
  "params": { "字段名": "值" },
  "disabled": false
}
```

- `id` 建议按 `cmd_<毫秒时间戳>_<6位随机字母数字>` 为每条命令生成（只在 `^[A-Za-z0-9_-]+$` 内即合法），以与应用内保存的脚本完全一致；`disabled` 可省略，写 `true` 表示跳过该命令（分支命令整棵子块跳过）。
- `params` 只放该命令的字段；未知字段会在 `warnings` 里提示并在运行时被忽略，所以字段名必须从 `commands.md`/`schema` 核对。
- **分支命令的子命令块和 `params` 平级，不要塞进 `params`：**

| 命令 | 子命令块字段 |
| --- | --- |
| `if` | `thenCommands` |
| `ifElse` | `thenCommands`、`elseCommands` |
| `while`、`for` | `bodyCommands` |
| `switch` | `cases: [{ value, commands }]`、可选 `defaultCommands` |

例如：

```json
{
  "type": "ifElse",
  "params": { "condition": { "logic": "and", "items": [] } },
  "thenCommands": [],
  "elseCommands": []
}
```

（上面只是结构示意，实际 `items` 至少要有一项合法条件。）

## 3. 从对话抽取脚本的步骤

1. **列出动作与顺序**：用户要做什么（移动/点击/按键/输入/等待/判断/循环/取色/识图/启动程序），是否有重复、条件分支或提前结束。
2. **确认关键参数**：屏幕坐标（物理像素）、目标窗口标题、按键、点击键、延时范围、循环次数、变量名、预期颜色/区域/图片对象、程序路径。缺少时必须询问。
3. **按命令能力选型**：只使用 `commands.md` 中存在的命令；查询当前屏幕/鼠标/窗口可用 `getMouseX/getMouseY/screen/windows list` 等命令辅助，但建议先询问用户或在安全只读环境获取。
4. **填写可见字段**：先选 `*Source`（如 `coordSource`、`source`、`regionSource`、`imageSource`、`leftSource`），再只填该来源对应的字段；不要同时保留多个来源的字段。
5. **写文件 → 校验 → 修正**：运行 `EKM validate <文件>`，根据 `errors[].path` 定位并修复；校验通过后交付文件路径。若用户要求写入 EasyKM，再用 `script create/update --file`。

## 4. 字段类型与 JSON 文本陷阱

| 类型 | 写法 | 注意 |
| --- | --- | --- |
| `number` | JSON 数字，如 `500` | 注意 `min/max/precision`；`wait` 用 `minMs`/`maxMs`，不要用旧字段 `durationMs` |
| `key` | Windows 虚拟键码整数 | `A=65`…`Z=90`，`0=48`…`9=57`，`Enter=13`，`Esc=27`，`Space=32`，`Tab=9`，`F1=112`…`F12=123`；不是字符串 `"A"` |
| `mouseButton` | `1` 左键、`2` 右键、`3` 中键 | 字段通常叫 `mbtn` |
| `select` | 选项字符串 | 只能取 `options[].value`，例如 `coordSource: "literal"`、`regionSource: "coord"` |
| 区域对象 / 坐标对象 / 颜色对象 / 图片对象（`text`/`image` 字段） | **JSON 字符串**（双重编码） | JSON 文件里必须转义成字符串，例如 `"rightLiteral": "{\"r\":255,\"g\":0,\"b\":0,\"a\":255}"`、`"regionObject": "{\"x1\":10,\"y1\":20,\"x2\":100,\"y2\":80}"`、`"image": "{\"imgName\":\"img_xxx.png\"}"` |
| `variable` | 字符串 | 变量名规则：`^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$`，不能叫 `lastResult` |
| `scriptSelect` | 字符串 | 目标是脚本 **ID**，不是名称；函数脚本需先创建取得 ID 再填写调用方 |

图片对象 `{"imgName":"img_xxx.png"}` 必须对应真实存在的 PNG（脚本图片目录或临时目录）；不能凭空编造图片文件名，除非用户提供了图片对象或让用户先用取点取色窗口生成。

## 5. 条件与分支写法

条件树固定为 `{ "logic": "and" | "or", "items": [...] }`，叶子直接写比较字段，不要使用已废弃的顶层扁平条件。示例（相对取色并判断红色）：

```json
{
  "type": "ifElse",
  "params": {
    "condition": {
      "logic": "and",
      "items": [
        {
          "leftSource": "command",
          "leftCommand": "getRelativePixelColor",
          "leftCoordSource": "literal",
          "leftCoordX": 320,
          "leftCoordY": 240,
          "operator": "colorSimilar",
          "tolerance": 20,
          "rightSource": "literal",
          "rightLiteral": "{\"r\":255,\"g\":0,\"b\":0,\"a\":255}"
        }
      ]
    }
  },
  "thenCommands": [
    { "type": "comment", "params": { "text": "条件成立" } }
  ],
  "elseCommands": [
    { "type": "comment", "params": { "text": "条件不成立" } }
  ]
}
```

- 查询条件（`leftSource:"command"`）使用带前缀的查询参数：`leftCommand`、`leftCoordX/leftCoordY/leftCoordVariable/leftCoordSource`、`leftRegionSource/leftRegionObject/…`、`leftImageSource/leftImage/leftImageVariable/leftThreshold/…`；`right*`、`expression*` 同理。
- 比较运算符取自 schema：`==`、`!=`、`===`、`!==`、`>`、`>=`、`<`、`<=`、`isTrue`、`isFalse`、`contains`、颜色 `colorSimilar/colorNotSimilar/colorEquals/colorNotEquals`、坐标 `pointEquals/pointNotEquals`、图片 `imageEquals/imageNotEquals/imageSimilar/imageNotSimilar`（图片相似还需 `imageThreshold`，默认 85）。
- 旧兼容字段仅用于读取旧脚本；新生成脚本统一写 `params.condition`，`while` 的 `loopWaitMinMs`/`loopWaitMaxMs` 与 `condition` 并列放在 `params` 顶层。

## 6. 完整示例（可直接校验）

```json
{
  "id": "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
  "name": "示例-条件点击",
  "createdAt": 1798650000000,
  "updatedAt": 1798650000000,
  "settings": {
    "scriptType": "normal",
    "loopCount": 1,
    "delayMs": 3000,
    "intervalMs": 3000
  },
  "commands": [
    { "id": "cmd_1798650000001_a1b2c3", "type": "setBaseCoord", "params": { "coordSource": "literal", "x": 100, "y": 50 } },
    { "id": "cmd_1798650000002_d4e5f6", "type": "wait", "params": { "minMs": 200, "maxMs": 400 } },
    {
      "id": "cmd_1798650000003_g7h8i9",
      "type": "ifElse",
      "params": {
        "condition": {
          "logic": "and",
          "items": [
            {
              "leftSource": "command",
              "leftCommand": "getRelativePixelColor",
              "leftCoordSource": "literal",
              "leftCoordX": 320,
              "leftCoordY": 240,
              "operator": "colorSimilar",
              "tolerance": 20,
              "rightSource": "literal",
              "rightLiteral": "{\"r\":255,\"g\":0,\"b\":0,\"a\":255}"
            }
          ]
        }
      },
      "thenCommands": [
        { "id": "cmd_1798650000004_j0k1l2", "type": "moveMouseRelativeToBase", "params": { "coordSource": "literal", "x": 320, "y": 240 } },
        { "id": "cmd_1798650000005_m3n4o5", "type": "mouseClick", "params": { "mbtn": 1 } }
      ],
      "elseCommands": [
        { "id": "cmd_1798650000006_p6q7r8", "type": "comment", "params": { "text": "颜色不匹配，跳过点击" } }
      ]
    },
    { "id": "cmd_1798650000007_s9t0u1", "type": "wait", "params": { "minMs": 80, "maxMs": 220 } }
  ]
}
```

## 7. 循环、变量与函数脚本

- 固定次数循环用 `for`（`name/start/end/step/loopWaitMinMs/loopWaitMaxMs` + `bodyCommands`）；条件循环用 `while`（`condition` + 可选 `loopWaitMinMs/loopWaitMaxMs` + `bodyCommands`）。每轮等待默认 `0~0`，长时间循环应显式设置等待或确保退出条件会变化。
- 变量：`setVariable` 的 `source` 与字段必须配套：
  - `source:"literal"` + `literal`（对象值也写 JSON 文本，例如颜色/坐标对象）
  - `source:"variable"` + `variable`
  - `source:"command"` + `command` + 对应查询参数（如 `getPixelColor` + `coordSource/coordX/coordY`）
  - `source:"lastResult"`（无需额外字段）
- 函数脚本（`settings.scriptType:"function"`）：入口用 `setParam` 声明参数默认值，`return` 返回结果；调用方用 `callScript`，`scriptId` 填函数脚本的**真实 ID**（先创建函数脚本取得 ID，再生成/更新调用方）。`args[].source` 支持 `unset/literal/variable/lastResult`。

## 8. 安全与校验清单

提交前按顺序自查：

1. 文件是原生脚本记录 JSON：根字段含 `id`、`name`、`createdAt`、`updatedAt`、`settings`、`commands`；无 `format`/`version`/`script` 嵌套；命令节点带 `id`。
2. `EKM validate <文件>` 返回 `ok:true`；`errors` 为空，`warnings` 中未知字段已处理。
3. 所有分支块（`thenCommands/elseCommands/bodyCommands/cases[].commands/defaultCommands`）位于命令节点顶层，不在 `params` 内。
4. 可见字段齐全且没有同时保留互斥来源字段；坐标是整数物理像素；颜色/区域/图片对象是合法 JSON 文本字符串。
5. 循环有退出条件或固定次数；循环体/每轮等待避免无等待空转。
6. 含取色/相对坐标的脚本已先设置窗口基点 `setBaseCoord`；相对命令使用窗口内坐标。
7. 需要图片对象的命令已确认图片文件存在；需要 Tesseract/Windows OCR 或识图引擎的脚本不假设另一引擎会自动回退。
8. 脚本含真实键鼠输入/启动程序/弹窗时，回复中说明将执行的动作；不要未经用户确认就运行脚本。

---

## 附录 C：脚本编写指南（script-authoring.md）

# EasyKM 脚本编写指南

> 如果是根据用户对话生成新脚本（尤其是 AI Agent），先读 `script-json-generation.md`（AI 生成 JSON 脚本的强制规范与完整示例），再配合本文件与 `commands.md`/`schema` 使用。

本文件说明脚本 JSON 的格式、字段约定、流程控制与函数脚本写法。全部命令的逐字段表见 `commands.md`；机器可读 schema 用 `EasyKM.exe schema [命令类型]` 查询。

## 1. 文件形态

EasyKM 接受两种 JSON，**生成与交付脚本一律用第 1 种（应用内保存格式）**：

1. **原生脚本记录**（`script list/get` 与脚本目录 `<脚本ID>.json` 的格式，推荐）：
```json
{
  "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "name": "草稿名称",
  "createdAt": 1798650000000,
  "updatedAt": 1798650000000,
  "settings": { "scriptType": "normal", "loopCount": 1, "delayMs": 3000, "intervalMs": 3000 },
  "commands": []
}
```
- `id` 只允许字母、数字、下划线、短横线（`^[A-Za-z0-9_-]+$`）；`createdAt`/`updatedAt` 是 Unix 毫秒时间戳数字。命令节点同样建议带 `id`（`cmd_<毫秒时间戳>_<6位随机字符>`）。
- `script create --file` 会忽略草稿里的 `id` 并分配新 ID；`script update` 保留原 `id` 与 `createdAt`。直接把文件放进脚本目录时，文件名必须与 `id` 相同（`<id>.json`）。

2. **导出文档**（旧版导出/导入兼容格式，仅用于读取历史文件，新生成脚本不要使用）：
```json
{
  "format": "easykm-script",
  "version": 1,
  "script": {
    "name": "旧版导出名称",
    "settings": { "scriptType": "normal", "loopCount": 1, "delayMs": 1000, "intervalMs": 500 },
    "commands": []
  }
}
```

`validate` 与 `script create/update --file` 同时接受上述两种形态；`script export` 现统一输出 `.zip` 备份（内含 `<脚本ID>.json` 与 `<脚本ID>/<图片名>.png`），旧版导出的单脚本 `.json` 仍可导入。

写入流程：写草稿文件 → `EasyKM.exe validate <文件>` 直到 `errors` 为空 → `script create <名称> --file <文件>` 或 `script update <ID> --file <文件>`。

## 2. 脚本设置 `settings`

| 字段 | 取值 | 默认 | 说明 |
| --- | --- | --- | --- |
| `scriptType` | `"normal"` / `"function"` | `normal` | 函数脚本供其它脚本用 `callScript` 调用，也可直接启动测试 |
| `loopCount` | 非负整数 | `1` | 整个脚本命令列表重复执行的轮数；`0` 不执行。函数脚本固定为 `1` |
| `delayMs` | 非负数字（毫秒） | `3000` | 启动脚本前等待。函数脚本固定为 `0` |
| `intervalMs` | 非负数字（毫秒） | `3000` | 两轮循环之间的等待。函数脚本固定为 `0` |

函数脚本的 `loopCount/delayMs/intervalMs` 运行期会被强制为 `1/0/0`；草稿里写成别的值校验只给 warning。

脚本名称规则：1–32 个字符，只能包含中文、字母、数字、空格、`_`、`-`，不能是 Windows 保留名（CON/PRN/AUX/NUL/COM1…/LPT1…）。

## 3. 命令节点

```json
{ "id": "可选-字母数字下划线短横线", "type": "命令类型", "params": { ... }, "disabled": false }
```
- `id` 可省略：保存/写入时 EasyKM 会给缺失或非法的 `id` 生成 UUID，命令之间不按 `id` 互相引用。
- `type` 必须是 `commands.md` 中列出的类型之一（`schema` 可查全部 59 种）。
- `params` 只放该命令定义里的字段；未知字段不报错但会在 `warnings` 中提示，运行时被忽略。
- `disabled`（可选布尔值）：`true` 表示该命令被禁用，运行时执行器直接跳过它（分支类命令连同其整棵子块一起跳过），不改变 `lastResult`、不计入随机长等待的命令数统计。省略或 `false` 表示正常执行（界面保存时清除禁用会直接删去该字段）。校验器只要求它是布尔值；界面中「操作 → 禁用 / 启用」就是设置/清除该字段。
- **可见条件**：`commands.md` 的「可见条件」列或 schema 的 `visibleWhenAll` 决定某字段何时必填。例如 `moveMouseTo` 的 `x/y` 仅在 `coordSource=literal`（或省略，默认即 literal）时需要；`coordSource=variable` 时需要 `coordVariable`；`coordSource=object` 时需要 `coordObject`。校验器只检查当前可见的必填字段。
- 字段类型速查：
  - `number`：数字（`precision:0` 要求整数），注意 `min`/`max`。
  - `key`：Windows 虚拟键码正整数（`A`=65 … `Z`=90；功能键 F1=112…）。按键捕获界面显示字符，脚本 JSON 用虚拟键码。
  - `mouseButton`：1=左键、2=右键、3=中键。
  - `select`：只能取 schema 中 `options[].value` 之一（字符串）。
  - `image`：图片对象 JSON 文本 `{"imgName":"img_xxx.png"}`（文件名仅允许 `[A-Za-z0-9_-]+\.png`），也可粘贴取点取色窗口复制的图片对象；为兼容旧脚本仍接受纯文件名 `img_xxx.png`。对应图片必须能在当前脚本图片目录（`<脚本目录>/<脚本ID>/`）或临时图片目录中找到；取点取色窗口「取区域取图片」点「复制」会生成临时图片并复制图片对象 JSON，保存脚本时被引用到的临时图片会自动移入脚本目录。
  - 带 `regionObject` 标记的 `text` 字段（区域对象）：值是 JSON 文本 `{"x1":100,"y1":200,"x2":299,"y2":259}`，四个字段必须为整数（界面保存时会规范化为 x1≤x2、y1≤y2）。
  - `variable`：变量名，规则为 `^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$`（支持中文；首字符不能是数字，数字只允许 ASCII `0-9`），且不能是内置名 `lastResult`。`设置参数`、`for` 计数变量、各取值来源变量、取色/坐标变量及函数调用参数名均使用同一规则。
  - `text` / `textarea`：字符串（`textarea` 支持多行）。
  - `programSelect`：程序路径或进程名（`isProgramRunning` 的程序字段使用），字符串；界面下拉会列出当前可见顶层窗口的进程名（按进程名去重，选择后写入进程名），仍可手动输入 `.exe`/`.com` 路径、`.lnk` 快捷方式或进程名。后台无窗口程序不在下拉中，请手动输入进程名。
  - `scriptSelect`：目标脚本的**脚本 ID**（字符串形式，不是名称）；草稿里可先用占位符，创建函数脚本后再填真实 ID。
  - `windowSelect`：目标窗口的标题（脚本运行时按标题匹配）。
  - `warning` 类型字段（如 `loopLastResultWarning`）可忽略。

## 4. 坐标、颜色、区域与图片

- 所有坐标均为**物理像素**，与 `EasyKM.exe screen` 返回的虚拟桌面（`originX/originY` 可为负）同一坐标系；`EasyKM.exe cursor` / `pixel` 也用同一坐标系。
- 区域对象：`{"x1":100,"y1":200,"x2":299,"y2":259}`（整数物理像素，含两端点，宽=x2-x1+1）。图像识别类命令统一用以下参数选择区域：
  - `regionSource:"region"`（默认）→ `regionObject` 为区域对象 JSON 文本（可粘贴取点取色窗口「取区域取图片」模式复制的「屏幕区域对象」或「窗口内区域对象」）；
  - `regionSource:"variable"` → `regionVariable` 为变量名，变量值须为区域对象（若为字符串会按 JSON 解析）；
  - `regionSource:"coord"` → `regionX1`/`regionY1`/`regionX2`/`regionY2` 四个整数坐标（x1>x2 或 y1>y2 时按范围规范化）。
  - 相对命令（`getRelativeRegionImage`、`ocrRelativeText`、`findRelativeImageLocation`）的区域为**窗口内坐标**，实际屏幕区域 = 已设置的窗口基点 + 区域对象；未设置基点时报错中止。
- 图片对象：格式为 `{"imgName":"img_xxx.png"}`（脚本参数中为 JSON 文本，运行期解析为 `{imgName}` 对象；`getRegionImage` 的 `lastResult`、取色窗口复制内容、图片字段保存值都使用该格式；旧纯文件名 `img_xxx.png` 仍可读取，界面编辑保存时自动规范为图片对象 JSON）。取点取色窗口「取区域取图片」点「复制」会生成临时 PNG（`userData\temp-images\`）并复制图片对象 JSON（同一选区多次点击只保存一张临时图）；脚本保存（新建/更新）时，扫描脚本命令/条件/变量等参数中出现的图片对象（含嵌套条件与即时查询参数），把对应临时图片自动移入 `<脚本目录>/<脚本ID>/`，同时删除该脚本图片目录里没有被当前脚本引用的永久图片（防止垃圾文件堆积；只按脚本内写明的图片对象判断引用）。删除脚本会删整个目录，切换脚本目录会随 JSON 一并迁移，应用启动/退出时清空临时目录；运行时先找脚本目录再找临时目录，找不到时命令报错中止。`script export` 的 zip 会带上 `<脚本ID>/<图片名>.png`。设置变量/设置参数的固定值粘贴图片对象 JSON 时类型提示显示「图片对象」（区域对象显示「区域对象」）。
- 图像识别命令（分组「图像识别」）：
  - `getRegionImage` / `getRelativeRegionImage`（取区域图片 / 相对取区域图片）：按区域截取当前画面，保存为临时 PNG 图片对象，图片对象 `{"imgName":"img_xxx.png"}` 写入 `lastResult`。用于后续与预期图片比较或作为其它图片命令输入。区域非法或截屏失败时中止。
  - `ocrText` / `ocrRelativeText`（文字识别 / 相对文字识别）：默认使用 Windows 内置离线 OCR（`Windows.Media.Ocr`），可在设置中将 `ocrEngine` 切换为随程序分发的 Tesseract 5（离线，语言包 `chi_sim+eng`）。把区域内识别到的文字按行用 `\n` 连接写入 `lastResult`；无文字时结果为 `null`；缺少所选引擎依赖（OCR 语言包 / Tesseract 语言包缺失）、区域超限或截屏失败时报错中止，**不自动改用另一引擎**。相对版需先 `setBaseCoord`。
  - `findImageLocation` / `findRelativeImageLocation`（搜索图片位置 / 相对搜索图片位置）：参数 `imageSource`（`literal` 固定值（默认）/ `variable` 变量）。固定值时 `image` 为预期图片对象 JSON 文本 `{"imgName":"img_xxx.png"}`（兼容旧纯文件名）；变量时 `imageVariable` 为变量名，变量值须为图片对象（兼容旧纯文件名），此时 `image` 可省略。另有区域字段、`threshold`（0–100 整数，默认 85）、`position`（`topLeft` 左上角坐标默认 / `center` 中心坐标）。默认用 OpenCV 模板匹配在区域内找图，可在设置中将 `imageMatchEngine` 切换为自研算法（NCC；纯色模板用归一化平方差；大区域降采样粗搜索 + 原分辨率精定位，结果可能略有差异）。按自上而下、自左而右顺序返回达到阈值的最靠前位置 `{x,y}` 写入 `lastResult`；屏幕版返回屏幕坐标，相对版返回窗口内坐标（需先 `setBaseCoord`）；找不到时结果为 `null`（不中止）；预期图片大于区域、图片不存在、变量未定义或不是图片对象、区域非法、截屏失败或所选引擎不可用时报错中止（不自动回退）。
  - 图片比较条件（`imageEquals` / `imageNotEquals` / `imageSimilar` / `imageNotSimilar`）：图片尺寸相同且逐像素完全一致时为相等；相似度得分为同尺寸归一化相关系数 ×100（尺寸不同为 0）。默认由 OpenCV 计算，设置 `imageMatchEngine=native` 时改用自研 NCC 实现（阈值规则不变）。
- 取色命令：
  - `getPixelColor`：屏幕坐标取色；`coordSource` 为 `"literal"`（填 `coordX`/`coordY`）或 `"variable"`（填 `coordVariable`，变量值为 `{x,y}` 整数对象）。
  - `getRelativePixelColor`：窗口内坐标取色；读取位置 = 已设置的窗口基点 + 窗口内坐标，必须先用 `setBaseCoord` 设置基点，否则运行报错中止。
  - 取色结果是颜色对象 `{r,g,b,a}`（0–255 整数，a 通常 255），同时写入上一条命令结果 `lastResult`。
- 鼠标移动命令：
  - `moveMouseTo`：移动到屏幕坐标；`coordSource` 为 `literal`（`x`/`y`）、`variable`（`coordVariable`）或 `object`（`coordObject` 为 JSON 文本 `{"x":100,"y":200}`）。
  - `moveMouseRelativeToBase`：相对窗口基点移动；参数同上，坐标为**窗口内坐标**，需先 `setBaseCoord`。
  - `moveMouseRelative`：相对当前鼠标位移，瞬时完成、没有轨迹（不受移动速度/模式影响）；`coordSource` 同样支持 literal/variable/object。
- 窗口基点：
  - `setBaseCoord`：设置本次运行期间的窗口基点（无记忆，每次运行需设置一次）。`coordSource` 为 `literal`（`x`/`y`）、`variable`（`coordVariable` 指向含 `{x,y}` 的变量）或 `object`（`coordObject` 为 JSON 文本，可粘贴取点取色窗口的「窗口基点坐标对象」）。必须为整数坐标。
  - `getWindowBase`：按窗口标题取目标窗口可见外框左上角坐标 `{x,y}`；常配合 `setVariable`（`source:"command"`,`command:"getWindowBase"`,`windowName:"标题"`）把基点存入变量。
- 颜色比较写在条件（`if`/`ifElse`/`while`）或 `switch` 中：
  - 左值用取色命令：`leftSource:"command"`、`leftCommand:"getPixelColor"`（或 `getRelativePixelColor`），再按 `leftCoordSource` 填 `leftCoordX/leftCoordY` 或 `leftCoordVariable`。
  - 右值为固定颜色时：`rightSource:"literal"`，`rightLiteral` 是 **JSON 文本颜色对象**，例如 `"{\"r\":255,\"g\":0,\"b\":0,\"a\":255}"`（写进 JSON 后即字符串 `'{"r":255,"g":0,"b":0,"a":255}'`）。写成 `"#ff0000"` 校验能过，但运行期颜色比较会因不是颜色对象而报错。
  - 运算符：
    - `colorSimilar` / `colorNotSimilar`：R/G/B 三通道绝对差均 ≤ `tolerance`（0–255 整数）且 alpha 相等时为相似。
    - `colorEquals` / `colorNotEquals`：四个字段完全相等（要求两侧都是颜色对象）。
    - `pointEquals` / `pointNotEquals`：要求两侧都是 `{x,y}` 坐标对象并逐字段相等。
    - `imageEquals` / `imageNotEquals`：图片相等 / 图片不等。左右值与其它比较方式完全一样（`leftSource`/`rightSource` 可为 `literal` 固定值、`command` 即时命令结果、`variable` 其它变量、`lastResult` 上一条命令结果），比较时把左右值按图片对象解析（固定值如 `leftLiteral:"{\"imgName\":\"img_a.png\"}"`，可粘贴取色窗口复制的图片对象；`rightVariable:"imgVar"` 变量值为图片对象；`leftSource:"lastResult"` 接在 `getRegionImage` 之后；旧纯文件名 `img_a.png` 仍兼容）。尺寸相同且逐像素完全相同时相等；尺寸不同视为不相等。
    - `imageSimilar` / `imageNotSimilar`：图片相似 / 图片不似。左右值字段同上，另需 `imageThreshold`（0–100 整数，默认 85，校验器要求整数）；尺寸相同且归一化相关系数得分 ≥ 阈值时为相似，尺寸不同视为不相似。
    - `==` / `!=`：宽松相等（数字与数字字符串、布尔可互转；颜色/坐标对象按字段比较；对象与标量不等）。`===` / `!==` 是严格相等（不做类型转换）。
    - `>`、`>=`、`<`、`<=`：数值比较（非数字返回 false）。
    - `isTrue` / `isFalse`：单目判断左值真假，此时不需要填 `rightSource` 等右值字段。
    - `contains`：字符串包含或数组包含。
- 颜色/坐标/区域/图片对象可以存入变量：`setVariable` / `setParam` 的 `literal` 是 JSON 文本，对象必须是合法颜色 `{r,g,b,a}`、坐标 `{x,y}`、区域 `{x1,y1,x2,y2}` 或图片 `{"imgName":"img_xxx.png"}`，否则运行时报错（`literal` 写 `{"imgName":"img_xxx.png"}` 即识别为图片对象）。比较/移动时 `lastResult` 或变量可直接作为来源；命令行摘要中悬停蓝色图片对象值可预览图片。

## 5. 流程控制

### 条件 `if` / `ifElse` / `while`（组合条件树）
条件写在 `params.condition` 中，是一个可嵌套的 AND / OR 条件树：
- 条件组：`{ "logic": "and" | "or", "items": [ 条件叶子或子条件组, ... ] }`；`and` 表示全部成立（且），`or` 表示任一成立（或），求值均短路；每组至少 1 项，嵌套最多 32 层。
- 条件叶子：字段与旧版扁平条件相同（`leftSource`、`leftLiteral`/`leftVariable`/`leftCommand`…、`operator`、`tolerance`、`rightSource`、`rightLiteral`…），按比较方式只保留可见字段。

```json
{
  "type": "ifElse",
  "params": {
    "condition": {
      "logic": "or",
      "items": [
        {
          "logic": "and",
          "items": [
            { "leftSource": "literal", "leftLiteral": "1", "operator": "==", "rightSource": "literal", "rightLiteral": "1" },
            { "leftSource": "literal", "leftLiteral": "2", "operator": "==", "rightSource": "literal", "rightLiteral": "2" }
          ]
        },
        { "leftSource": "lastResult", "operator": "!=", "rightSource": "literal", "rightLiteral": "3" }
      ]
    }
  },
  "thenCommands": [ { "type": "comment", "params": { "text": "条件成立" } } ],
  "elseCommands": [ { "type": "comment", "params": { "text": "条件不成立" } } ]
}
```
等价于 `(1 == 1 且 2 == 2) 或 lastResult != 3`。取色条件叶子示例：
```json
{
  "leftSource": "command", "leftCommand": "getPixelColor",
  "leftCoordSource": "literal", "leftCoordX": 100, "leftCoordY": 200,
  "operator": "colorSimilar", "tolerance": 20,
  "rightSource": "literal", "rightLiteral": "{\"r\":255,\"g\":0,\"b\":0,\"a\":255}"
}
```
- **旧脚本兼容**：`params` 顶层没有 `condition`、直接写旧版扁平字段（`leftSource` 等）的脚本仍可校验与执行；界面弹窗打开时会转换为等价条件树并补齐容差默认值，保存后只写 `params.condition` 并删除旧扁平字段。若同一命令同时写了 `condition` 与旧扁平字段，运行时以 `condition` 为准，`validate` 会给出 warning（建议删除旧字段）。
- **默认参数**：新建 `if`/`ifElse`/`while` 的 `condition` 只含一个空白条件叶子：`leftSource:"literal"`、`operator:"=="`、`rightSource:"literal"`，左右值文本留空由用户填写；`while` 的 `loopWaitMinMs`/`loopWaitMaxMs` 默认 50/50 仍在 `params` 顶层，与 `condition` 并列。`switch` 的 `expressionSource` 默认 `literal` 且匹配值留空。
- 条件从 `lastResult` 取值：`leftSource:"lastResult"`。
- 条件内用 `leftSource:"command"`（或 `rightSource:"command"` / `expressionSource:"command"`）直接执行只读即时查询（`getMouseX/getMouseY/getCapsLock/getNumLock/isKeyPressed/isMouseButtonPressed/getPixelColor/getRelativePixelColor/getRegionImage/getRelativeRegionImage/ocrText/ocrRelativeText/findImageLocation/findRelativeImageLocation/isScriptExists/isProgramRunning/getWindowBase`），不会改变 `lastResult`。查询参数使用对应前缀字段：取区域/OCR/找图用 `leftRegionSource/leftRegionObject/leftRegionX1..leftRegionY2/leftRegionVariable`（相对命令先设置窗口基点）；找图另有 `leftImageSource`（`literal` 固定值默认 / `variable` 变量）、`leftImage`（固定值时的预期图片对象 `{"imgName":"img_xxx.png"}`）、`leftImageVariable`（变量时的图片变量名，变量值须为图片对象）、`leftThreshold`（默认 85）、`leftPosition`（`topLeft`/`center`）。`right*`、`expression*` 同理。
- 图片比较条件叶子示例（左值取「取区域图片」的 `lastResult` 图片对象，右值为固定值图片对象，相似阈值 85）：
```json
{
  "leftSource": "lastResult", "operator": "imageSimilar", "imageThreshold": 85,
  "rightSource": "literal", "rightLiteral": "{\"imgName\":\"img_xxx.png\"}"
}
```
  左右值字段与普通条件完全一致，不再使用特殊图片来源字段；旧纯文件名 `img_xxx.png` 仍兼容；尺寸不同或对应图片不存在时的行为见第 4 节。
- 空 `items`、非法的 `logic`（不是 `and`/`or`）或超过深度都会在校验时报错；运行时同样报错并中止脚本。

### 分支 `switch`
```json
{
  "type": "switch",
  "params": {
    "expressionSource": "lastResult",
    "expressionLiteral": ""
  },
  "cases": [
    { "value": "0", "commands": [ { "type": "comment", "params": { "text": "命中 0" } } ] },
    { "value": "1", "commands": [ { "type": "break" } ] }
  ],
  "defaultCommands": [ { "type": "comment", "params": { "text": "默认分支" } } ]
}
```
- `expressionSource`：`literal`（`expressionLiteral`）/`command`（`expressionCommand` + 对应参数）/`variable`（`expressionVariable`）/`lastResult`。
- `cases[].value` 为字符串或数字，自上而下按宽松相等匹配；命中执行 `cases[].commands` 后跳出整个 `switch`（不穿透，无需为防穿透手写 `break`）。`defaultCommands` 可省略。`cases` 内可使用 `break`（只跳出 switch 或最内层循环）。

### 循环 `while` / `for`
```json
{
  "type": "while",
  "params": {
    "condition": {
      "logic": "and",
      "items": [
        { "leftSource": "variable", "leftVariable": "count", "operator": "<", "rightSource": "literal", "rightLiteral": "3" }
      ]
    },
    "loopWaitMinMs": 100, "loopWaitMaxMs": 300
  },
  "bodyCommands": [ { "type": "wait", "params": { "minMs": 100, "maxMs": 200 } } ]
}
```
- `while`：每轮先判断 `condition` 条件树（写法同 `if`），成立才执行 `bodyCommands`；`loopWaitMinMs`/`loopWaitMaxMs` 是每轮**条件成立后、执行循环体前**的随机等待（默认 50~50，0 表示不等待；旧脚本缺失时按 0 处理）。没有 `condition` 的旧 `while` 按顶层扁平字段求值。
- `for`：`params: { name, start, end, step, loopWaitMinMs, loopWaitMaxMs }`。`step` 不能为 0；`start` 包含、`end` 不包含；`step>0` 递增，`step<0` 递减；计数变量写入变量表，可在 `bodyCommands` 中引用（如作为条件左值 `leftVariable:"i"`）。
- `break`：结束最内层循环；`continue`：跳过本轮剩余命令进入下一轮（只能在循环体内使用）。
- `return`：立即结束整个普通脚本，或结束函数脚本调用并向调用方返回一个值。
  - `params.source`：`none`（不返回值，调用方得到 null）、`literal`（`literal` 固定值）、`variable`（`variable` 变量名）、`command`（即时查询命令及参数）、`lastResult`。
  - 普通脚本顶层 `return` 视为正常结束（`lastRun.status:"success"`），剩余命令与循环都不再执行。

## 6. 函数脚本与调用

函数脚本是 `settings.scriptType = "function"` 的独立脚本文件，只能通过 `callScript` 被其它脚本调用，也可在界面/CLI 直接启动测试。每次调用拥有独立变量表与 `lastResult`，不穿透循环 `break/continue`，错误向调用方传播；嵌套调用最多 64 层。

```json
{
  "id": "c3d4e5f6-a7b8-4c9d-0e1f-2a3b4c5d6e7f",
  "name": "示例函数-加一",
  "createdAt": 1798650000000,
  "updatedAt": 1798650000000,
  "settings": { "scriptType": "function", "loopCount": 1, "delayMs": 0, "intervalMs": 0 },
  "commands": [
    { "id": "cmd_1798650000011_a1b2c3", "type": "setParam", "params": { "source": "literal", "name": "n", "literal": "0" } },
    { "id": "cmd_1798650000012_d4e5f6", "type": "return", "params": { "source": "variable", "variable": "n" } }
  ]
}
```
- `setParam` 在函数脚本开头声明参数及默认值（字段与 `setVariable` 相同：`name` + `source` 及对应字段）。调用方传入同名参数时忽略默认值；未传时使用默认值来源；函数被直接启动时也按默认值生效。
- 调用方用 `callScript`：
```json
{
  "type": "callScript",
  "params": {
    "scriptId": "<替换为函数脚本ID>",
    "args": [
      { "name": "n", "source": "literal", "literal": "5" },
      { "name": "other", "source": "variable", "variable": "someVar" }
    ]
  }
}
```
  - `args[].source`：`unset`（不传，等同缺省）/`literal`（`literal` 为固定值，对象需为颜色或坐标 JSON）/`variable`（`variable` 为调用方变量名，必须已定义）/`lastResult`（传调用方上一条命令结果）。
  - 只接收被调脚本 `setParam` 声明过的参数名，其它忽略。调用结果写入调用方的 `lastResult`（函数未执行 `return` 时为 `null`）。函数脚本必须是 `scriptType:"function"`，否则运行时报错。

## 7. 常见写法与建议

### 7.1 等待与节奏（随机化）
- 用 `wait`（`minMs`/`maxMs`，每次执行重新随机，含两端）代替固定等待；`minMs == maxMs` 为固定等待。旧字段 `durationMs` 仅兼容旧脚本（校验会告警，保存时迁移）。
- 键鼠脚本开头按需设置节奏类命令（均**无记忆**，每次运行都要设置）：
  - `setMouseMovementDelay { mind, maxd }`（`mind>=4`，录制脚本默认 4~4，普通默认 4~8）
  - `setMouseMovementSpeed { speedvalue }`（1–10）
  - `setMouseMovementMode { mode }`（1 直线 / 2 贝塞尔 / 3 极速）
  - `setMouseJitter { radius }`（落点圆内随机偏移半径；0 精确）
  - `setMouseOvershoot { enabled, minPx, maxPx }`（过冲回拉；enabled 1/0）
  - `setKeyDelay { mind, maxd }`、`setMouseButtonDelay { mind, maxd }`、`setInputStringInterval { mind, maxd }`
- 长时间运行的脚本建议在循环外设置一次 `setRandomLongRest`（按时间或按命令数随机触发一次 3~8 分钟长等待，可被停止）：
```json
{
  "type": "setRandomLongRest",
  "params": {
    "triggerMode": "time",
    "restMinMinutes": 3, "restMaxMinutes": 8,
    "timeMinMinutes": 15, "timeMaxMinutes": 45
  }
}
```
按命令数触发用 `triggerMode:"commands"` + `commandMin`/`commandMax`（只统计鼠标/键盘操作类命令）。

### 7.1.1 随机数（randomNumber）
`randomNumber` 在 `[minValue, maxValue]` 闭区间内均匀随机生成数值并写入 `lastResult`，每次执行重新取值；`decimals` 为小数位数（0 整数，1–10 小数）。新建默认 `minValue: 0, maxValue: 10, decimals: 0`。按 `10^decimals` 整数刻度取样后除以倍率还原，返回的 `0.3` 与条件固定值 `"0.3"` 用 `==` / `===` 比较都相等；在该小数位数下范围内无可用值（如 `0.11~0.19` 且 `decimals: 1`）会报错中止。

```json
[
  { "type": "randomNumber", "params": { "minValue": 0, "maxValue": 1, "decimals": 1 } },
  { "type": "setVariable", "params": { "source": "lastResult", "name": "roll", "literal": "" } },
  {
    "type": "if",
    "params": { "condition": { "logic": "and", "items": [
      { "leftSource": "variable", "leftVariable": "roll", "operator": "==", "rightSource": "literal", "rightLiteral": "0.3" }
    ] } },
    "thenCommands": [ { "type": "comment", "params": { "text": "命中 0.3" } } ]
  }
]
```
紧挨着判断命令时也可把判断左值来源设为 `lastResult`（注意 `if` 求值后会改写 `lastResult`，需要多次比较时先用 `setVariable` 保存）。

### 7.2 状态判断 + 分支 + 操作（骨架示例）
```json
{
  "id": "d4e5f6a7-b8c9-4d0e-1f2a-3b4c5d6e7f80",
  "name": "状态判断骨架",
  "createdAt": 1798650000000,
  "updatedAt": 1798650000000,
  "settings": { "scriptType": "normal", "loopCount": 1, "delayMs": 500, "intervalMs": 0 },
  "commands": [
    { "id": "cmd_1798650000021_a1b2c3", "type": "setBaseCoord", "params": { "coordSource": "literal", "x": 100, "y": 50 } },
    { "id": "cmd_1798650000022_d4e5f6", "type": "ifElse",
      "params": {
        "condition": {
          "logic": "and",
          "items": [
            {
              "leftSource": "command", "leftCommand": "getRelativePixelColor",
              "leftCoordSource": "literal", "leftCoordX": 320, "leftCoordY": 240,
              "operator": "colorSimilar", "tolerance": 20,
              "rightSource": "literal", "rightLiteral": "{\"r\":255,\"g\":0,\"b\":0,\"a\":255}"
            }
          ]
        }
      },
      "thenCommands": [
        { "id": "cmd_1798650000023_g7h8i9", "type": "moveMouseRelativeToBase", "params": { "coordSource": "literal", "x": 320, "y": 240 } },
        { "id": "cmd_1798650000024_j0k1l2", "type": "wait", "params": { "minMs": 80, "maxMs": 220 } },
        { "id": "cmd_1798650000025_m3n4o5", "type": "mouseClick", "params": { "mbtn": 1 } }
      ],
      "elseCommands": [
        { "id": "cmd_1798650000026_p6q7r8", "type": "comment", "params": { "text": "条件不满足时什么也不做" } }
      ]
    }
  ]
}
```
注意：`moveMouseRelativeToBase` 的坐标是**窗口内坐标**，`getRelativePixelColor` 的 `coordX/coordY` 也是窗口内坐标；如果先调用了 `setBaseCoord`，取色和移动都以同一个基点为原点。改基点前先确认坐标值已按新基点换算。

### 7.3 查询与变量
```json
[
  { "type": "setVariable", "params": { "source": "command", "name": "mx", "command": "getMouseX" } },
  { "type": "setVariable", "params": { "source": "variable", "name": "prevX", "variable": "mx" } },
  { "type": "setVariable", "params": { "source": "lastResult", "name": "pick", "literal": "" } }
]
```
（`setVariable` 的 `source` 与对应字段必须匹配可见条件：`literal` 用 `literal`、`variable` 用 `variable`、`command` 用 `command` 及查询参数、`lastResult` 不需要额外字段。）

### 7.4 弹窗（会暂停脚本等待响应）
```json
{ "type": "showConfirm", "params": { "message": "当前坐标 ${mx}，是否继续？" } }
```
- `showInfo`（`message`）：信息提示；`showConfirm`（`message`）：确认/取消，结果写 `lastResult`（布尔）；`showInput`（`message`、可选 `defaultValue`）：输入文本并写 `lastResult`，取消时为空。
- 消息模板支持 `${lastResult}` 与 `${变量名}` 替换（未定义的变量显示 `<未定义>`）。
- CLI 场景用 `dialog list` 查等待中的弹窗并用 `dialog respond <id> ...` 响应；人工在界面点击也有效。

### 7.5 启动/检测程序与脚本存在性
```json
[
  { "type": "isProgramRunning", "params": { "programPath": "notepad.exe" } },
  { "type": "launchProgram", "params": { "programPath": "C:\\Windows\\System32\\notepad.exe", "args": "", "workingDir": "" } },
  { "type": "isScriptExists", "params": { "scriptId": "<替换为脚本ID>" } }
]
```
- `isProgramRunning` / `isScriptExists` / `getPixelColor` 等查询命令的结果写入 `lastResult`；也可作为条件/switch 的即时查询（不写 `lastResult`）。
- `launchProgram` 类似资源管理器双击，不等待退出；支持 exe/com/快捷方式/文档/URL；带参数或工作目录时走 PowerShell `Start-Process`。

### 7.6 脚本内可用的其它能力
- `comment`：`params.text` 纯注释，不执行、不改 `lastResult`。
- 禁用命令：任意命令节点加 `"disabled": true` 即可让执行器跳过它（分支命令整棵子块跳过），不改变 `lastResult`；界面中对应「操作 → 禁用 / 启用」。适合临时停用某段命令而不用删除。
- `mouseClick` / `mouseDown` / `mouseUp` / `releaseAllMouseButtons`：字段见 `commands.md`（主按钮 `mbtn` 类型为 mouseButton）。
- `mouseWheel`：`z` 为滚轮量（正负方向见命令参考）。
- `keyPress` / `keyDown` / `keyUp` / `releaseAllKeys` / `inputString`：输入字符串命令支持变量/模板见命令参考。
- `getCapsLock` / `getNumLock` / `isKeyPressed` / `isMouseButtonPressed` / `getMouseX` / `getMouseY`。
- 设置类命令（`setCaseSensitive`、`setKeyDelay` 等）都是全局生效、无记忆，每次运行脚本需重新设置。

## 8. 校验错误定位与提交前检查清单

`EasyKM.exe validate <文件>` 的 `errors[].path` 示例：
- `$.script.commands[1].params.leftSource` → 第 2 条命令缺少可见且必填的字段（检查 `commands.md` 的可见条件列，例如 `if` 的 `leftSource` 未填）。
- `$.script.commands[2].params` → 区间类语义错误（如 `wait` 的 `minMs > maxMs`、`setMouseMovementDelay` 小于 4ms）。
- `$.script.commands[0].type` → 未知命令类型，检查 `schema` / `commands.md`。
- `$.script.name` → 名称非法。

提交前清单：
1. `validate` 返回 `ok:true`；关注 `warnings`（未知字段多是拼写错误，会静默失效）。
2. 所有脚本级/一次性设置命令（`setBaseCoord`、`setMouseMovementMode`、`setMouseJitter`、`setMouseOvershoot`、`setRandomLongRest`、`setKeyDelay` 等）已放在循环外并设好。
3. 取色条件右值颜色写成 `{"r":..,"g":..,"b":..,"a":..}` JSON 文本；`tolerance` 为 0–255 整数。
4. 坐标基点和窗口内坐标一致（多屏/负原点先用 `screen` 确认）；相对取色/相对基点移动前已 `setBaseCoord`。
5. 循环都有可行的退出条件或固定次数（`for` 的 `step` 非 0，`while` 条件依赖的变量/查询会变化），避免空转；循环体里保留 `wait` 或设置 `loopWaitMinMs/loopWaitMaxMs`。
6. 组合条件写在 `if`/`ifElse`/`while` 的 `params.condition`（`{logic:"and"|"or",items:[...]}`，叶子字段与旧版扁平条件相同）；不要同时保留旧的顶层扁平条件字段（会告警且以 `condition` 为准）。临时停用某条命令可在命令节点加 `"disabled": true`。
7. 修改已有脚本前先用 `script export` 备份；函数脚本 `callScript.scriptId` 用真实 ID（改名不影响，删除会运行时报错）。

---

## 附录 D：命令字段参考（commands.md，自动生成）

# EasyKM 命令参考（自动生成）

> 此文件由 `node scripts/export-command-schema.mjs` 从 `src/renderer/functions/commandCatalog.js` 生成，请勿手改。
> 共 59 种命令类型。字段只在满足「可见条件」时才需要填写；未列出的字段会被忽略或按默认值处理。

## 命令字段速查

每条脚本命令的结构为 `{ "id": "可选", "type": "命令类型", "params": {...} }`。
流程命令额外带嵌套命令块：`if` 用 `thenCommands`；`ifElse` 用 `thenCommands`/`elseCommands`；`while`/`for` 用 `bodyCommands`；`switch` 用 `cases: [{ value, commands }]`、可带 `defaultCommands`。
脚本级 settings 字段：`scriptType`（`normal`/`function`）、`loopCount`、`delayMs`、`intervalMs`。函数脚本固定为 `loopCount=1, delayMs=0, intervalMs=0`。

## 键盘命令（keyboard）

### `keyPress` — 点击按键

默认参数：`{"key":65}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `key` | 按键 | key | 是 |  |  |

### `keyDown` — 按下按键

默认参数：`{"key":65}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `key` | 按键 | key | 是 |  |  |

### `keyUp` — 释放按键

默认参数：`{"key":65}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `key` | 按键 | key | 是 |  |  |

### `releaseAllKeys` — 释放所有按键

### `inputString` — 输入字符串

默认参数：`{"str":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `str` | 字符串内容 | textarea | 是 |  |  |

## 鼠标命令（mouse）

### `mouseClick` — 点击鼠标键

默认参数：`{"mbtn":1}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mbtn` | 鼠标键 | mouseButton | 是 |  |  |

### `mouseDown` — 按下鼠标键

默认参数：`{"mbtn":1}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mbtn` | 鼠标键 | mouseButton | 是 |  |  |

### `mouseUp` — 释放鼠标键

默认参数：`{"mbtn":1}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mbtn` | 鼠标键 | mouseButton | 是 |  |  |

### `releaseAllMouseButtons` — 释放所有鼠标键

### `moveMouseTo` — 移动鼠标到

默认参数：`{"coordSource":"literal","x":"","y":"","coordVariable":"","coordObject":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `coordSource` | 坐标来源 | select | 是 |  | literal=单独填写 X/Y; variable=变量; object=坐标对象 |
| `x` | X 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `y` | Y 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `coordVariable` | 变量名 | variable | 是 | coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `coordObject` | 坐标对象 | text | 是 | coordSource = object | 占位：{"x": 100, "y": 200} |

### `moveMouseRelativeToBase` — 相对基点移动鼠标

默认参数：`{"coordSource":"literal","x":"","y":"","coordVariable":"","coordObject":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `coordSource` | 坐标来源 | select | 是 |  | literal=单独填写 X/Y; variable=变量; object=坐标对象 |
| `x` | X 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `y` | Y 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `coordVariable` | 变量名 | variable | 是 | coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `coordObject` | 坐标对象 | text | 是 | coordSource = object | 占位：{"x": 100, "y": 200} |

### `moveMouseRelative` — 相对鼠标移动鼠标

默认参数：`{"coordSource":"literal","x":"","y":"","coordVariable":"","coordObject":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `coordSource` | 坐标来源 | select | 是 |  | literal=单独填写 X/Y; variable=变量; object=坐标对象 |
| `x` | X 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `y` | Y 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `coordVariable` | 变量名 | variable | 是 | coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `coordObject` | 坐标对象 | text | 是 | coordSource = object | 占位：{"x": 100, "y": 200} |

### `mouseWheel` — 滚动鼠标滚轮

默认参数：`{"z":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `z` | 滚动格数（正数向上，负数向下） | number | 是 |  |  |

## 图像识别（image）

### `getPixelColor` — 取点颜色

默认参数：`{"coordSource":"literal","coordX":"","coordY":"","coordVariable":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `coordSource` | 取色坐标来源 | select | 是 |  | literal=固定坐标; variable=变量 |
| `coordX` | X 坐标 | number | 是 | coordSource = literal |  |
| `coordY` | Y 坐标 | number | 是 | coordSource = literal |  |
| `coordVariable` | 变量名 | variable | 是 | coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |

### `getRelativePixelColor` — 相对取点颜色

默认参数：`{"coordSource":"literal","coordX":"","coordY":"","coordVariable":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `coordSource` | 取色坐标来源 | select | 是 |  | literal=固定坐标; variable=变量 |
| `coordX` | X 坐标 | number | 是 | coordSource = literal |  |
| `coordY` | Y 坐标 | number | 是 | coordSource = literal |  |
| `coordVariable` | 变量名 | variable | 是 | coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |

### `getRegionImage` — 取区域图片

默认参数：`{"regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `regionSource` | 区域来源 | select | 是 |  | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |

### `getRelativeRegionImage` — 相对取区域图片

默认参数：`{"regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `regionSource` | 区域来源 | select | 是 |  | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |

### `ocrText` — 文字识别

默认参数：`{"regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `regionSource` | 区域来源 | select | 是 |  | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |

### `ocrRelativeText` — 相对文字识别

默认参数：`{"regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `regionSource` | 区域来源 | select | 是 |  | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |

### `findImageLocation` — 搜索图片位置

默认参数：`{"imageSource":"literal","image":"","imageVariable":"","regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":"","threshold":85,"position":"topLeft"}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `imageSource` | 图片来源 | select | 是 |  | literal=固定值（图片对象）; variable=变量 |
| `image` | 预期图片 | image | 是 | imageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `imageVariable` | 预期图片变量名 | variable | 是 | imageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `regionSource` | 区域来源 | select | 是 |  | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `threshold` | 相似度阈值（0-100） | number（≥0） | 是 |  |  |
| `position` | 返回位置 | select | 是 |  | topLeft=左上角坐标; center=中心坐标 |

### `findRelativeImageLocation` — 相对搜索图片位置

默认参数：`{"imageSource":"literal","image":"","imageVariable":"","regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":"","threshold":85,"position":"topLeft"}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `imageSource` | 图片来源 | select | 是 |  | literal=固定值（图片对象）; variable=变量 |
| `image` | 预期图片 | image | 是 | imageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `imageVariable` | 预期图片变量名 | variable | 是 | imageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `regionSource` | 区域来源 | select | 是 |  | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `threshold` | 相似度阈值（0-100） | number（≥0） | 是 |  |  |
| `position` | 返回位置 | select | 是 |  | topLeft=左上角坐标; center=中心坐标 |

## 其它命令（other）

### `wait` — 等待

在最小与最大等待时间之间随机取一个整数毫秒（含两端）每次执行时重新取值；两者相等时为固定等待。旧脚本中已填写等待时间的命令会按原值作为最小与最大时间。

默认参数：`{"minMs":500,"maxMs":3000}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `minMs` | 最小等待时间（毫秒） | number（≥0） | 是 |  |  |
| `maxMs` | 最大等待时间（毫秒） | number（≥0） | 是 |  |  |

### `isProgramRunning` — 查询程序是否已启动

查询对应程序当前是否正在运行（结果为 true / false），常用于“程序已启动就不再重复启动”。支持 .exe/.com 路径、快捷方式（.lnk，取其目标）或直接填写进程名（如 notepad.exe，可省略 .exe）。参数框可从下拉中选择当前打开的窗口程序（自动填入该窗口的进程名），也可手动输入；按进程映像名匹配：同一映像名的程序即使路径不同也视为已启动；文档、批处理、URL 等没有唯一进程名，不支持查询。可在条件、switch 匹配值以及「设置变量 / 返回」的即时查询命令中使用。

默认参数：`{"programPath":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `programPath` | 程序路径或进程名 | programSelect | 是 |  | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |

### `launchProgram` — 启动程序

由系统 Shell 打开程序、文件、快捷方式或网址（类似在资源管理器中双击），立即继续执行后续命令、不等待其退出。非 exe 文件（如 .chm、.pdf、Word/Excel 文档、快捷方式、批处理等）按系统文件关联用默认程序启动（例如 .chm 用 hh.exe 打开）；exe/com 带启动参数时以独立进程启动并传入参数（未填工作目录时默认取程序所在目录）；文档、快捷方式与网址带参数或工作目录时通过 PowerShell Start-Process 启动。支持用双引号包裹含空格的参数。

默认参数：`{"programPath":"","args":"","workingDir":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `programPath` | 程序或文件路径 | text | 是 |  | 占位：例如 C:\Program Files\App\app.exe、D:\文档\a.docx 或 https://example.com |
| `args` | 启动参数（可选） | text |  |  | 占位：例如 --fullscreen "D:\我的 文件.txt"；含空格的参数请用双引号 |
| `workingDir` | 工作目录（可选） | text |  |  | 占位：留空时使用程序所在目录 |

### `getCapsLock` — 查询 CapsLock 状态

### `getNumLock` — 查询 NumLock 状态

### `setCaseSensitive` — 设置大小写敏感

默认参数：`{"cs":1}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `cs` | 大小写敏感 | caseSensitive | 是 |  |  |

### `isKeyPressed` — 查询按键是否按下

默认参数：`{"key":65}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `key` | 按键 | key | 是 |  |  |

### `setKeyDelay` — 设置按键延迟

默认参数：`{"mind":30,"maxd":100}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mind` | 最小延迟（毫秒） | number（≥0） | 是 |  |  |
| `maxd` | 最大延迟（毫秒） | number（≥0） | 是 |  |  |

### `setInputStringInterval` — 设置输入字符串间隔

默认参数：`{"mind":60,"maxd":200}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mind` | 最小延迟（毫秒） | number（≥0） | 是 |  |  |
| `maxd` | 最大延迟（毫秒） | number（≥0） | 是 |  |  |

### `isMouseButtonPressed` — 查询鼠标键是否按下

默认参数：`{"mbtn":1}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mbtn` | 鼠标键 | mouseButton | 是 |  |  |

### `getMouseX` — 获取鼠标 X 坐标

### `getMouseY` — 获取鼠标 Y 坐标

### `getWindowBase` — 获取窗口基点

按窗口名查找目标窗口，返回其可见外框左上角的屏幕坐标 {x,y}（物理像素），与取点取色窗口的「窗口基点坐标对象」一致。窗口最小化时会先尝试还原，还原失败或找不到窗口则报错并中止脚本；运行时按保存的窗口标题匹配（同标题有多个时取窗口列表排序后的第一个）。

默认参数：`{"windowName":"","windowProcess":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `windowName` | 目标窗口 | windowSelect | 是 |  |  |

### `setBaseCoord` — 设置窗口基点

为整个脚本统一设置窗口基点（目标窗口可见外框左上角的屏幕坐标），供「相对基点移动鼠标」「相对取点颜色」「相对取区域图片」「相对文字识别」「相对搜索图片位置」作为坐标原点：实际位置 = 窗口基点 + 窗口内坐标。支持单独填写 X/Y、变量或对象（可直接粘贴「窗口基点坐标对象」或 getWindowBase 的结果），坐标必须为整数。未设置时执行相对类命令会报错中止。该设置无记忆，每次运行脚本默认未设置，需在脚本内设置一次。

默认参数：`{"coordSource":"literal","x":"","y":"","coordVariable":"","coordObject":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `coordSource` | 基点来源 | select | 是 |  | literal=单独填写 X/Y; variable=变量; object=坐标对象 |
| `x` | 基点 X 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `y` | 基点 Y 坐标 | number | 是 | coordSource ∈ [literal, 缺省] |  |
| `coordVariable` | 基点变量名 | variable | 是 | coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `coordObject` | 基点对象（可粘贴「窗口基点坐标对象」） | text | 是 | coordSource = object | 占位：{"x": 100, "y": 200} |

### `setMouseButtonDelay` — 设置鼠标按键延迟

默认参数：`{"mind":30,"maxd":100}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mind` | 最小延迟（毫秒） | number（≥0） | 是 |  |  |
| `maxd` | 最大延迟（毫秒） | number（≥0） | 是 |  |  |

### `setMouseMovementDelay` — 设置鼠标移动延迟

两次移动之间的随机延时区间（毫秒），最小延迟不得低于 4 毫秒（gbil 在过小延迟下可能出现时序折返）。新建命令默认 4~8，录制脚本默认写入 4~4。

默认参数：`{"mind":4,"maxd":8}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mind` | 最小延迟（毫秒） | number（≥4） | 是 |  |  |
| `maxd` | 最大延迟（毫秒） | number（≥4） | 是 |  |  |

### `setMouseMovementSpeed` — 设置鼠标移动速度

默认参数：`{"speedvalue":7}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `speedvalue` | 速度等级（1-10） | number（≥1） | 是 |  |  |

### `setMouseMovementMode` — 设置鼠标移动模式

作用于「移动鼠标到」与「相对基点移动鼠标」。直线为默认；贝塞尔曲线为弧线轨迹；极速以最少步数快速到达，仍有轨迹、仍受移动延时影响。该设置无记忆，脚本每次运行都要设置一次。

默认参数：`{"mode":1}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `mode` | 移动模式 | select | 是 |  | 1=直线; 2=贝塞尔曲线; 3=极速 |

### `setMouseJitter` — 设置鼠标落点偏移

作用于「移动鼠标到」与「相对基点移动鼠标」：0（默认）表示精确移动到目标；大于 0 时每次执行在目标为圆心、该值为半径的圆内均匀随机取一个整数偏移，落点钳制在虚拟桌面内。「相对鼠标移动鼠标」不受影响。该设置无记忆，每次运行脚本默认 0，需在脚本内设置。

默认参数：`{"radius":0}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `radius` | 落点随机偏移半径（像素） | number（≥0） | 是 |  |  |

### `setMouseOvershoot` — 设置鼠标过冲修正

对「移动鼠标到」「相对基点移动鼠标」生效，直线、贝塞尔曲线、极速三种移动模式均适用：先移动到终点后方（起点→终点延长线上）的过冲点，再回拉到目标，两段都沿用当前移动模式与移动参数。每次在最小~最大过冲距离间随机取值（不超过本次行程的一半，且受屏幕边界限制）；该设置无记忆，脚本每次运行需设置一次（未设置时不启用）。

默认参数：`{"enabled":1,"minPx":2,"maxPx":6}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `enabled` | 过冲修正 | select | 是 |  | 1=开启; 0=关闭 |
| `minPx` | 最小过冲距离（像素） | number（≥1） | 是 |  |  |
| `maxPx` | 最大过冲距离（像素） | number（≥1） | 是 |  |  |

### `setRandomLongRest` — 设置随机长等待

脚本全局设置，无记忆，每次运行默认不启用，需在脚本开头（循环外）执行一次。触发后阻塞等待一次随机休息（可随时停止）；休息结束后重新随机下一次触发时间或命令数。按命令数触发只统计鼠标/键盘操作类命令（不含查询、等待、变量、弹窗与流程控制）。

默认参数：`{"triggerMode":"time","restMinMinutes":3,"restMaxMinutes":8,"timeMinMinutes":15,"timeMaxMinutes":45,"commandMin":200,"commandMax":1000}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `triggerMode` | 触发方式 | select | 是 |  | time=按时间触发; commands=按命令数触发 |
| `restMinMinutes` | 单次休息最短时长（分钟） | number（≥1） | 是 |  |  |
| `restMaxMinutes` | 单次休息最长时长（分钟） | number（≥1） | 是 |  |  |
| `timeMinMinutes` | 最短触发间隔（分钟） | number（≥1） | 是 | triggerMode = time |  |
| `timeMaxMinutes` | 最长触发间隔（分钟） | number（≥1） | 是 | triggerMode = time |  |
| `commandMin` | 最少触发命令数 | number（≥1） | 是 | triggerMode = commands |  |
| `commandMax` | 最多触发命令数 | number（≥1） | 是 | triggerMode = commands |  |

## 编程命令（program）

### `setVariable` — 设置变量

默认参数：`{"source":"literal","name":"","literal":"","variable":"","command":"getMouseX","key":65,"mbtn":1,"coordSource":"literal","coordX":"","coordY":"","coordVariable":"","regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":"","imageSource":"literal","image":"","imageVariable":"","threshold":85,"position":"topLeft","windowName":"","scriptId":"","programPath":"","minValue":0,"maxValue":10,"decimals":0}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `source` | 来源 | select | 是 |  | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `name` | 变量名 | variable | 是 |  | 占位：输入或选择变量名，例如 xPos；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `literal` | 固定值 | text | 是 | source = literal | 占位：支持 123、true、false 或普通文本 |
| `variable` | 来源变量名 | variable | 是 | source = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `command` | 即时查询命令 | select | 是 | source = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 18 项 |
| `key` | 查询按键 | key | 是 | source = command 且 command ∈ [isKeyPressed] |  |
| `mbtn` | 查询鼠标键 | mouseButton | 是 | source = command 且 command ∈ [isMouseButtonPressed] |  |
| `coordSource` | 取色坐标来源 | select | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `coordX` | X 坐标 | number | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = literal |  |
| `coordY` | Y 坐标 | number | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = literal |  |
| `coordVariable` | 变量名 | variable | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `regionSource` | 区域来源 | select | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `imageSource` | 图片来源 | select | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `image` | 预期图片 | image | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] 且 imageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `imageVariable` | 预期图片变量名 | variable | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] 且 imageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `threshold` | 相似度阈值（0-100） | number（≥0） | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] |  |
| `position` | 返回位置 | select | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `windowName` | 目标窗口 | windowSelect | 是 | source = command 且 command = getWindowBase |  |
| `scriptId` | 要查询的脚本 | scriptSelect | 是 | source = command 且 command = isScriptExists |  |
| `programPath` | 程序路径或进程名 | programSelect | 是 | source = command 且 command = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `minValue` | 最小值（包含） | number | 是 | source = command 且 command = randomNumber |  |
| `maxValue` | 最大值（包含） | number | 是 | source = command 且 command = randomNumber |  |
| `decimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | source = command 且 command = randomNumber |  |

### `setParam` — 设置参数

在函数脚本中声明参数及未传入时的默认值：被其它脚本用「调用其它脚本」调用时，若调用方传入了同名参数则直接使用传入值并忽略这里的来源，未传入时按这里的来源得到默认值；函数脚本直接启动运行时按默认值生效，在普通脚本中执行等同于设置变量。

默认参数：`{"source":"literal","name":"","literal":"","variable":"","command":"getMouseX","key":65,"mbtn":1,"coordSource":"literal","coordX":"","coordY":"","coordVariable":"","regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":"","imageSource":"literal","image":"","imageVariable":"","threshold":85,"position":"topLeft","windowName":"","scriptId":"","programPath":"","minValue":0,"maxValue":10,"decimals":0}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `source` | 默认值来源 | select | 是 |  | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `name` | 参数名 | variable | 是 |  | 占位：输入或选择参数名，例如 count；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `literal` | 默认值（固定值） | text | 是 | source = literal | 占位：支持 123、true、false 或普通文本 |
| `variable` | 默认值来源变量名 | variable | 是 | source = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `command` | 默认值即时查询命令 | select | 是 | source = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 18 项 |
| `key` | 查询按键 | key | 是 | source = command 且 command ∈ [isKeyPressed] |  |
| `mbtn` | 查询鼠标键 | mouseButton | 是 | source = command 且 command ∈ [isMouseButtonPressed] |  |
| `coordSource` | 取色坐标来源 | select | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `coordX` | X 坐标 | number | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = literal |  |
| `coordY` | Y 坐标 | number | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = literal |  |
| `coordVariable` | 变量名 | variable | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `regionSource` | 区域来源 | select | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `imageSource` | 图片来源 | select | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `image` | 预期图片 | image | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] 且 imageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `imageVariable` | 预期图片变量名 | variable | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] 且 imageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `threshold` | 相似度阈值（0-100） | number（≥0） | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] |  |
| `position` | 返回位置 | select | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `windowName` | 目标窗口 | windowSelect | 是 | source = command 且 command = getWindowBase |  |
| `scriptId` | 要查询的脚本 | scriptSelect | 是 | source = command 且 command = isScriptExists |  |
| `programPath` | 程序路径或进程名 | programSelect | 是 | source = command 且 command = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `minValue` | 最小值（包含） | number | 是 | source = command 且 command = randomNumber |  |
| `maxValue` | 最大值（包含） | number | 是 | source = command 且 command = randomNumber |  |
| `decimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | source = command 且 command = randomNumber |  |

### `randomNumber` — 随机数

在最小值与最大值之间（含两端）均匀随机生成一个数值，结果写入上一条命令结果，每次执行重新取值。小数位数 0 表示返回整数；大于 0 时按 10 的幂缩放成整数刻度后取随机整数再还原为小数，避免浮点误差（例如小数位数为 1 时返回的 0.3 与条件里输入的固定值 0.3 用 == 或 === 比较都相等）。可先用「设置变量」（来源选上一条命令结果）保存该值，再在判断 / switch 等分支命令里比较，实现随机分支；最小值必须不大于最大值，若指定小数位数后在范围内没有任何可用数值（例如 0.11~0.19 且小数位数为 1）会报错中止。

默认参数：`{"minValue":0,"maxValue":10,"decimals":0}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `minValue` | 最小值（包含） | number | 是 |  |  |
| `maxValue` | 最大值（包含） | number | 是 |  |  |
| `decimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 |  |  |

### `isScriptExists` — 查询脚本是否存在

按所选脚本查询它当前是否仍存在于脚本列表中（结果为 true / false）。脚本按 ID 匹配：脚本被删除后返回 false，改名不影响结果。可在条件、switch 匹配值以及「设置变量 / 返回」的即时查询命令中使用。

默认参数：`{"scriptId":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `scriptId` | 要查询的脚本 | scriptSelect | 是 |  |  |

### `callScript` — 调用其它脚本

运行期调用一个函数脚本（非宏展开）：执行被调用脚本的命令，并把其「返回」命令的值作为本次命令结果（写入上一条命令结果）；未执行返回命令时结果为 null。每次调用拥有独立变量，可在参数弹窗中为函数脚本声明的参数赋值（不传的参数使用函数脚本内默认值）。仅能调用脚本类型为「函数脚本」的脚本，支持函数脚本嵌套调用（最多 64 层）；被调用脚本不存在或不是函数脚本时命令报错并中止。

默认参数：`{"scriptId":"","args":[]}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `scriptId` | 函数脚本 | scriptSelect | 是 |  |  |

### `if` — if

条件成立时执行“条件成立时命令块”。子命令块会显示在主界面的该命令下方，可继续嵌套。

默认参数：`{"condition":{"logic":"and","items":[{"leftSource":"literal","leftLiteral":"","leftVariable":"","leftCommand":"getMouseX","leftKey":65,"leftMbtn":1,"leftCoordSource":"literal","leftCoordX":"","leftCoordY":"","leftCoordVariable":"","leftRegionSource":"region","leftRegionObject":"","leftRegionX1":"","leftRegionY1":"","leftRegionX2":"","leftRegionY2":"","leftRegionVariable":"","leftImageSource":"literal","leftImage":"","leftImageVariable":"","leftThreshold":85,"leftPosition":"topLeft","leftScriptId":"","leftProgramPath":"","leftMinValue":0,"leftMaxValue":10,"leftDecimals":0,"operator":"==","tolerance":10,"imageThreshold":85,"rightSource":"literal","rightLiteral":"","rightVariable":"","rightCommand":"getMouseX","rightKey":65,"rightMbtn":1,"rightCoordSource":"literal","rightCoordX":"","rightCoordY":"","rightCoordVariable":"","rightRegionSource":"region","rightRegionObject":"","rightRegionX1":"","rightRegionY1":"","rightRegionX2":"","rightRegionY2":"","rightRegionVariable":"","rightImageSource":"literal","rightImage":"","rightImageVariable":"","rightThreshold":85,"rightPosition":"topLeft","rightScriptId":"","rightProgramPath":"","rightMinValue":0,"rightMaxValue":10,"rightDecimals":0}]}}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `leftSource` | 左值来源 | select | 是 |  | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `leftLiteral` | 左值 | text | 是 | leftSource = literal |  |
| `leftVariable` | 左值变量名 | variable | 是 | leftSource = variable | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftCommand` | 左值查询命令 | select | 是 | leftSource = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `leftKey` | 左值按键 | key | 是 | leftSource = command 且 leftCommand ∈ [isKeyPressed] |  |
| `leftMbtn` | 左值鼠标键 | mouseButton | 是 | leftSource = command 且 leftCommand ∈ [isMouseButtonPressed] |  |
| `leftCoordSource` | 取色坐标来源 | select | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `leftCoordX` | X 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = literal |  |
| `leftCoordY` | Y 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = literal |  |
| `leftCoordVariable` | 变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftRegionSource` | 区域来源 | select | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `leftRegionObject` | 区域对象 | text | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `leftRegionX1` | X1 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionY1` | Y1 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionX2` | X2 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionY2` | Y2 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionVariable` | 区域变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftImageSource` | 图片来源 | select | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `leftImage` | 预期图片 | image | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] 且 leftImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `leftImageVariable` | 预期图片变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] 且 leftImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] |  |
| `leftPosition` | 返回位置 | select | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `leftScriptId` | 要查询的脚本 | scriptSelect | 是 | leftSource = command 且 leftCommand = isScriptExists |  |
| `leftProgramPath` | 程序路径或进程名 | programSelect | 是 | leftSource = command 且 leftCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `leftMinValue` | 最小值（包含） | number | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `leftMaxValue` | 最大值（包含） | number | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `leftDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `operator` | 比较方式 | select | 是 |  | ===等于(==); !==不等于(!=); ====等于(===); !===不等于(!==); colorEquals=颜色相等; colorNotEquals=颜色不等; colorSimilar=颜色相似; colorNotSimilar=颜色不似; imageEquals=图片相等; imageNotEquals=图片不等; imageSimilar=图片相似; imageNotSimilar=图片不似; …共 21 项 |
| `tolerance` | 颜色容差 | number | 是 | operator ∈ [colorSimilar, colorNotSimilar] |  |
| `imageThreshold` | 图片相似阈值（0-100） | number（≥0） | 是 | operator ∈ [imageSimilar, imageNotSimilar] |  |
| `rightSource` | 右值来源 | select | 是 | operator ∉ [isTrue, isFalse] | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `rightLiteral` | 右值 | text | 是 | rightSource = literal 且 operator ∉ [isTrue, isFalse] |  |
| `rightVariable` | 右值变量名 | variable | 是 | rightSource = variable 且 operator ∉ [isTrue, isFalse] | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightCommand` | 右值查询命令 | select | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `rightKey` | 右值按键 | key | 是 | rightSource = command 且 rightCommand ∈ [isKeyPressed] 且 operator ∉ [isTrue, isFalse] |  |
| `rightMbtn` | 右值鼠标键 | mouseButton | 是 | rightSource = command 且 rightCommand ∈ [isMouseButtonPressed] 且 operator ∉ [isTrue, isFalse] |  |
| `rightCoordSource` | 取色坐标来源 | select | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] | literal=固定坐标; variable=变量 |
| `rightCoordX` | X 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = literal |  |
| `rightCoordY` | Y 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = literal |  |
| `rightCoordVariable` | 变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightRegionSource` | 区域来源 | select | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `rightRegionObject` | 区域对象 | text | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `rightRegionX1` | X1 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionY1` | Y1 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionX2` | X2 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionY2` | Y2 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionVariable` | 区域变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightImageSource` | 图片来源 | select | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | literal=固定值（图片对象）; variable=变量 |
| `rightImage` | 预期图片 | image | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `rightImageVariable` | 预期图片变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] |  |
| `rightPosition` | 返回位置 | select | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | topLeft=左上角坐标; center=中心坐标 |
| `rightScriptId` | 要查询的脚本 | scriptSelect | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = isScriptExists |  |
| `rightProgramPath` | 程序路径或进程名 | programSelect | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `rightMinValue` | 最小值（包含） | number | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `rightMaxValue` | 最大值（包含） | number | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `rightDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |

### `ifElse` — if else

条件成立时执行 thenCommands，否则执行 elseCommands。两个子命令块都显示在主界面该命令下方。

默认参数：`{"condition":{"logic":"and","items":[{"leftSource":"literal","leftLiteral":"","leftVariable":"","leftCommand":"getMouseX","leftKey":65,"leftMbtn":1,"leftCoordSource":"literal","leftCoordX":"","leftCoordY":"","leftCoordVariable":"","leftRegionSource":"region","leftRegionObject":"","leftRegionX1":"","leftRegionY1":"","leftRegionX2":"","leftRegionY2":"","leftRegionVariable":"","leftImageSource":"literal","leftImage":"","leftImageVariable":"","leftThreshold":85,"leftPosition":"topLeft","leftScriptId":"","leftProgramPath":"","leftMinValue":0,"leftMaxValue":10,"leftDecimals":0,"operator":"==","tolerance":10,"imageThreshold":85,"rightSource":"literal","rightLiteral":"","rightVariable":"","rightCommand":"getMouseX","rightKey":65,"rightMbtn":1,"rightCoordSource":"literal","rightCoordX":"","rightCoordY":"","rightCoordVariable":"","rightRegionSource":"region","rightRegionObject":"","rightRegionX1":"","rightRegionY1":"","rightRegionX2":"","rightRegionY2":"","rightRegionVariable":"","rightImageSource":"literal","rightImage":"","rightImageVariable":"","rightThreshold":85,"rightPosition":"topLeft","rightScriptId":"","rightProgramPath":"","rightMinValue":0,"rightMaxValue":10,"rightDecimals":0}]}}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `leftSource` | 左值来源 | select | 是 |  | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `leftLiteral` | 左值 | text | 是 | leftSource = literal |  |
| `leftVariable` | 左值变量名 | variable | 是 | leftSource = variable | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftCommand` | 左值查询命令 | select | 是 | leftSource = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `leftKey` | 左值按键 | key | 是 | leftSource = command 且 leftCommand ∈ [isKeyPressed] |  |
| `leftMbtn` | 左值鼠标键 | mouseButton | 是 | leftSource = command 且 leftCommand ∈ [isMouseButtonPressed] |  |
| `leftCoordSource` | 取色坐标来源 | select | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `leftCoordX` | X 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = literal |  |
| `leftCoordY` | Y 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = literal |  |
| `leftCoordVariable` | 变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftRegionSource` | 区域来源 | select | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `leftRegionObject` | 区域对象 | text | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `leftRegionX1` | X1 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionY1` | Y1 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionX2` | X2 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionY2` | Y2 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionVariable` | 区域变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftImageSource` | 图片来源 | select | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `leftImage` | 预期图片 | image | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] 且 leftImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `leftImageVariable` | 预期图片变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] 且 leftImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] |  |
| `leftPosition` | 返回位置 | select | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `leftScriptId` | 要查询的脚本 | scriptSelect | 是 | leftSource = command 且 leftCommand = isScriptExists |  |
| `leftProgramPath` | 程序路径或进程名 | programSelect | 是 | leftSource = command 且 leftCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `leftMinValue` | 最小值（包含） | number | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `leftMaxValue` | 最大值（包含） | number | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `leftDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `operator` | 比较方式 | select | 是 |  | ===等于(==); !==不等于(!=); ====等于(===); !===不等于(!==); colorEquals=颜色相等; colorNotEquals=颜色不等; colorSimilar=颜色相似; colorNotSimilar=颜色不似; imageEquals=图片相等; imageNotEquals=图片不等; imageSimilar=图片相似; imageNotSimilar=图片不似; …共 21 项 |
| `tolerance` | 颜色容差 | number | 是 | operator ∈ [colorSimilar, colorNotSimilar] |  |
| `imageThreshold` | 图片相似阈值（0-100） | number（≥0） | 是 | operator ∈ [imageSimilar, imageNotSimilar] |  |
| `rightSource` | 右值来源 | select | 是 | operator ∉ [isTrue, isFalse] | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `rightLiteral` | 右值 | text | 是 | rightSource = literal 且 operator ∉ [isTrue, isFalse] |  |
| `rightVariable` | 右值变量名 | variable | 是 | rightSource = variable 且 operator ∉ [isTrue, isFalse] | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightCommand` | 右值查询命令 | select | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `rightKey` | 右值按键 | key | 是 | rightSource = command 且 rightCommand ∈ [isKeyPressed] 且 operator ∉ [isTrue, isFalse] |  |
| `rightMbtn` | 右值鼠标键 | mouseButton | 是 | rightSource = command 且 rightCommand ∈ [isMouseButtonPressed] 且 operator ∉ [isTrue, isFalse] |  |
| `rightCoordSource` | 取色坐标来源 | select | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] | literal=固定坐标; variable=变量 |
| `rightCoordX` | X 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = literal |  |
| `rightCoordY` | Y 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = literal |  |
| `rightCoordVariable` | 变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightRegionSource` | 区域来源 | select | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `rightRegionObject` | 区域对象 | text | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `rightRegionX1` | X1 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionY1` | Y1 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionX2` | X2 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionY2` | Y2 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionVariable` | 区域变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightImageSource` | 图片来源 | select | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | literal=固定值（图片对象）; variable=变量 |
| `rightImage` | 预期图片 | image | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `rightImageVariable` | 预期图片变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] |  |
| `rightPosition` | 返回位置 | select | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | topLeft=左上角坐标; center=中心坐标 |
| `rightScriptId` | 要查询的脚本 | scriptSelect | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = isScriptExists |  |
| `rightProgramPath` | 程序路径或进程名 | programSelect | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `rightMinValue` | 最小值（包含） | number | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `rightMaxValue` | 最大值（包含） | number | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `rightDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |

### `switch` — switch

计算“匹配值”，从上到下按宽松相等匹配各分支，命中后执行该分支命令块并跳出 switch（不穿透）；都不匹配时执行默认分支。分支可增删，子命令块显示在主界面该命令下方，可继续嵌套。

默认参数：`{"expressionSource":"literal","expressionLiteral":"","expressionVariable":"","expressionCommand":"getMouseX","expressionKey":65,"expressionMbtn":1,"expressionCoordSource":"literal","expressionCoordX":"","expressionCoordY":"","expressionCoordVariable":"","expressionRegionSource":"region","expressionRegionObject":"","expressionRegionX1":"","expressionRegionY1":"","expressionRegionX2":"","expressionRegionY2":"","expressionRegionVariable":"","expressionImageSource":"literal","expressionImage":"","expressionImageVariable":"","expressionThreshold":85,"expressionPosition":"topLeft","expressionScriptId":"","expressionProgramPath":"","expressionMinValue":0,"expressionMaxValue":10,"expressionDecimals":0}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `expressionSource` | 匹配值来源 | select | 是 |  | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `expressionLiteral` | 匹配值 | text | 是 | expressionSource = literal |  |
| `expressionVariable` | 匹配值变量名 | variable | 是 | expressionSource = variable | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `expressionCommand` | 匹配值查询命令 | select | 是 | expressionSource = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `expressionKey` | 查询按键 | key | 是 | expressionSource = command 且 expressionCommand ∈ [isKeyPressed] |  |
| `expressionMbtn` | 查询鼠标键 | mouseButton | 是 | expressionSource = command 且 expressionCommand ∈ [isMouseButtonPressed] |  |
| `expressionCoordSource` | 取色坐标来源 | select | 是 | expressionSource = command 且 expressionCommand ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `expressionCoordX` | X 坐标 | number | 是 | expressionSource = command 且 expressionCommand ∈ [getPixelColor, getRelativePixelColor] 且 expressionCoordSource = literal |  |
| `expressionCoordY` | Y 坐标 | number | 是 | expressionSource = command 且 expressionCommand ∈ [getPixelColor, getRelativePixelColor] 且 expressionCoordSource = literal |  |
| `expressionCoordVariable` | 变量名 | variable | 是 | expressionSource = command 且 expressionCommand ∈ [getPixelColor, getRelativePixelColor] 且 expressionCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `expressionRegionSource` | 区域来源 | select | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `expressionRegionObject` | 区域对象 | text | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 expressionRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `expressionRegionX1` | X1 坐标 | number | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 expressionRegionSource = coord |  |
| `expressionRegionY1` | Y1 坐标 | number | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 expressionRegionSource = coord |  |
| `expressionRegionX2` | X2 坐标 | number | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 expressionRegionSource = coord |  |
| `expressionRegionY2` | Y2 坐标 | number | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 expressionRegionSource = coord |  |
| `expressionRegionVariable` | 区域变量名 | variable | 是 | expressionSource = command 且 expressionCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 expressionRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `expressionImageSource` | 图片来源 | select | 是 | expressionSource = command 且 expressionCommand ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `expressionImage` | 预期图片 | image | 是 | expressionSource = command 且 expressionCommand ∈ [findImageLocation, findRelativeImageLocation] 且 expressionImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `expressionImageVariable` | 预期图片变量名 | variable | 是 | expressionSource = command 且 expressionCommand ∈ [findImageLocation, findRelativeImageLocation] 且 expressionImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `expressionThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | expressionSource = command 且 expressionCommand ∈ [findImageLocation, findRelativeImageLocation] |  |
| `expressionPosition` | 返回位置 | select | 是 | expressionSource = command 且 expressionCommand ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `expressionScriptId` | 要查询的脚本 | scriptSelect | 是 | expressionSource = command 且 expressionCommand = isScriptExists |  |
| `expressionProgramPath` | 程序路径或进程名 | programSelect | 是 | expressionSource = command 且 expressionCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `expressionMinValue` | 最小值（包含） | number | 是 | expressionSource = command 且 expressionCommand = randomNumber |  |
| `expressionMaxValue` | 最大值（包含） | number | 是 | expressionSource = command 且 expressionCommand = randomNumber |  |
| `expressionDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | expressionSource = command 且 expressionCommand = randomNumber |  |

### `while` — while

每轮先判断条件，成立时执行“循环体”。需要实时查询请用“即时命令结果”；可用“跳出循环”和“继续下一轮”控制流程。每轮可设置“每次循环等待时间”（随机区间毫秒，默认 50~50，设为 0 不等待），用于防止忘记在循环体内添加等待命令导致空转阻塞；该等待在条件成立后、执行循环体前进行，不改变上一条命令结果，可被停止。

默认参数：`{"loopLastResultWarning":"","loopWaitMinMs":50,"loopWaitMaxMs":50,"condition":{"logic":"and","items":[{"leftSource":"literal","leftLiteral":"","leftVariable":"","leftCommand":"getMouseX","leftKey":65,"leftMbtn":1,"leftCoordSource":"literal","leftCoordX":"","leftCoordY":"","leftCoordVariable":"","leftRegionSource":"region","leftRegionObject":"","leftRegionX1":"","leftRegionY1":"","leftRegionX2":"","leftRegionY2":"","leftRegionVariable":"","leftImageSource":"literal","leftImage":"","leftImageVariable":"","leftThreshold":85,"leftPosition":"topLeft","leftScriptId":"","leftProgramPath":"","leftMinValue":0,"leftMaxValue":10,"leftDecimals":0,"operator":"==","tolerance":10,"imageThreshold":85,"rightSource":"literal","rightLiteral":"","rightVariable":"","rightCommand":"getMouseX","rightKey":65,"rightMbtn":1,"rightCoordSource":"literal","rightCoordX":"","rightCoordY":"","rightCoordVariable":"","rightRegionSource":"region","rightRegionObject":"","rightRegionX1":"","rightRegionY1":"","rightRegionX2":"","rightRegionY2":"","rightRegionVariable":"","rightImageSource":"literal","rightImage":"","rightImageVariable":"","rightThreshold":85,"rightPosition":"topLeft","rightScriptId":"","rightProgramPath":"","rightMinValue":0,"rightMaxValue":10,"rightDecimals":0}]}}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `leftSource` | 左值来源 | select | 是 |  | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `leftLiteral` | 左值 | text | 是 | leftSource = literal |  |
| `leftVariable` | 左值变量名 | variable | 是 | leftSource = variable | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftCommand` | 左值查询命令 | select | 是 | leftSource = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `leftKey` | 左值按键 | key | 是 | leftSource = command 且 leftCommand ∈ [isKeyPressed] |  |
| `leftMbtn` | 左值鼠标键 | mouseButton | 是 | leftSource = command 且 leftCommand ∈ [isMouseButtonPressed] |  |
| `leftCoordSource` | 取色坐标来源 | select | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `leftCoordX` | X 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = literal |  |
| `leftCoordY` | Y 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = literal |  |
| `leftCoordVariable` | 变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [getPixelColor, getRelativePixelColor] 且 leftCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftRegionSource` | 区域来源 | select | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `leftRegionObject` | 区域对象 | text | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `leftRegionX1` | X1 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionY1` | Y1 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionX2` | X2 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionY2` | Y2 坐标 | number | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = coord |  |
| `leftRegionVariable` | 区域变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 leftRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftImageSource` | 图片来源 | select | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `leftImage` | 预期图片 | image | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] 且 leftImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `leftImageVariable` | 预期图片变量名 | variable | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] 且 leftImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `leftThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] |  |
| `leftPosition` | 返回位置 | select | 是 | leftSource = command 且 leftCommand ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `leftScriptId` | 要查询的脚本 | scriptSelect | 是 | leftSource = command 且 leftCommand = isScriptExists |  |
| `leftProgramPath` | 程序路径或进程名 | programSelect | 是 | leftSource = command 且 leftCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `leftMinValue` | 最小值（包含） | number | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `leftMaxValue` | 最大值（包含） | number | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `leftDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | leftSource = command 且 leftCommand = randomNumber |  |
| `operator` | 比较方式 | select | 是 |  | ===等于(==); !==不等于(!=); ====等于(===); !===不等于(!==); colorEquals=颜色相等; colorNotEquals=颜色不等; colorSimilar=颜色相似; colorNotSimilar=颜色不似; imageEquals=图片相等; imageNotEquals=图片不等; imageSimilar=图片相似; imageNotSimilar=图片不似; …共 21 项 |
| `tolerance` | 颜色容差 | number | 是 | operator ∈ [colorSimilar, colorNotSimilar] |  |
| `imageThreshold` | 图片相似阈值（0-100） | number（≥0） | 是 | operator ∈ [imageSimilar, imageNotSimilar] |  |
| `rightSource` | 右值来源 | select | 是 | operator ∉ [isTrue, isFalse] | literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `rightLiteral` | 右值 | text | 是 | rightSource = literal 且 operator ∉ [isTrue, isFalse] |  |
| `rightVariable` | 右值变量名 | variable | 是 | rightSource = variable 且 operator ∉ [isTrue, isFalse] | 格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightCommand` | 右值查询命令 | select | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 17 项 |
| `rightKey` | 右值按键 | key | 是 | rightSource = command 且 rightCommand ∈ [isKeyPressed] 且 operator ∉ [isTrue, isFalse] |  |
| `rightMbtn` | 右值鼠标键 | mouseButton | 是 | rightSource = command 且 rightCommand ∈ [isMouseButtonPressed] 且 operator ∉ [isTrue, isFalse] |  |
| `rightCoordSource` | 取色坐标来源 | select | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] | literal=固定坐标; variable=变量 |
| `rightCoordX` | X 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = literal |  |
| `rightCoordY` | Y 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = literal |  |
| `rightCoordVariable` | 变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [getPixelColor, getRelativePixelColor] 且 operator ∉ [isTrue, isFalse] 且 rightCoordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightRegionSource` | 区域来源 | select | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `rightRegionObject` | 区域对象 | text | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `rightRegionX1` | X1 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionY1` | Y1 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionX2` | X2 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionY2` | Y2 坐标 | number | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = coord |  |
| `rightRegionVariable` | 区域变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightRegionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightImageSource` | 图片来源 | select | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | literal=固定值（图片对象）; variable=变量 |
| `rightImage` | 预期图片 | image | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightImageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `rightImageVariable` | 预期图片变量名 | variable | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] 且 rightImageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `rightThreshold` | 相似度阈值（0-100） | number（≥0） | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] |  |
| `rightPosition` | 返回位置 | select | 是 | rightSource = command 且 rightCommand ∈ [findImageLocation, findRelativeImageLocation] 且 operator ∉ [isTrue, isFalse] | topLeft=左上角坐标; center=中心坐标 |
| `rightScriptId` | 要查询的脚本 | scriptSelect | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = isScriptExists |  |
| `rightProgramPath` | 程序路径或进程名 | programSelect | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `rightMinValue` | 最小值（包含） | number | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `rightMaxValue` | 最大值（包含） | number | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `rightDecimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | rightSource = command 且 operator ∉ [isTrue, isFalse] 且 rightCommand = randomNumber |  |
| `loopLastResultWarning` |  | warning |  |  |  |
| `loopWaitMinMs` | 每次循环等待最短时间（毫秒） | number（≥0） | 是 |  |  |
| `loopWaitMaxMs` | 每次循环等待最长时间（毫秒） | number（≥0） | 是 |  |  |

### `for` — for

从起始值开始按步长递增或递减，结束值不包含。计数变量会写入变量表，可在循环体内直接引用；支持“跳出循环”和“继续下一轮”。每轮可设置“每次循环等待时间”（随机区间毫秒，默认 50~50，设为 0 不等待），在确认本轮有效后、执行循环体前等待，可被停止。

默认参数：`{"name":"","start":"","end":"","step":"","loopWaitMinMs":50,"loopWaitMaxMs":50}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `name` | 计数变量名 | variable | 是 |  | 占位：输入或选择变量名，例如 i；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `start` | 起始值（包含） | number | 是 |  |  |
| `end` | 结束值（不包含） | number | 是 |  |  |
| `step` | 步长 | number | 是 |  |  |
| `loopWaitMinMs` | 每次循环等待最短时间（毫秒） | number（≥0） | 是 |  |  |
| `loopWaitMaxMs` | 每次循环等待最长时间（毫秒） | number（≥0） | 是 |  |  |

### `break` — break

结束当前所在的最内层循环；在 switch 分支内则只跳出 switch 本身。

### `continue` — continue

跳过本轮剩余命令，立即进入下一次循环，只能在循环的命令块中使用。

### `return` — return

return：普通脚本立即结束整个脚本，跳过剩余命令与剩余循环；函数脚本结束本次调用并把返回值交给调用方（调用命令的结果即该值，写入调用方的上一条命令结果）；不选择返回值时返回空值。函数脚本被直接启动测试时等同于普通脚本立即结束。

默认参数：`{"source":"none","literal":"","variable":"","command":"getMouseX","key":65,"mbtn":1,"coordSource":"literal","coordX":"","coordY":"","coordVariable":"","regionSource":"region","regionObject":"","regionX1":"","regionY1":"","regionX2":"","regionY2":"","regionVariable":"","imageSource":"literal","image":"","imageVariable":"","threshold":85,"position":"topLeft","windowName":"","scriptId":"","programPath":"","minValue":0,"maxValue":10,"decimals":0}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `source` | 返回值来源 | select | 是 |  | none=不返回（空值）; literal=固定值; command=即时命令结果; variable=其它变量; lastResult=上一条命令结果 |
| `literal` | 返回值 | text | 是 | source = literal | 占位：支持 123、true、false 或普通文本 |
| `variable` | 返回值变量名 | variable | 是 | source = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `command` | 返回值即时查询命令 | select | 是 | source = command | getMouseX=获取鼠标 X 坐标; getMouseY=获取鼠标 Y 坐标; getCapsLock=查询 CapsLock 状态; getNumLock=查询 NumLock 状态; isKeyPressed=查询按键是否按下; isMouseButtonPressed=查询鼠标键是否按下; getPixelColor=取点颜色; getRelativePixelColor=相对取点颜色; getRegionImage=取区域图片; getRelativeRegionImage=相对取区域图片; ocrText=文字识别; ocrRelativeText=相对文字识别; …共 18 项 |
| `key` | 查询按键 | key | 是 | source = command 且 command ∈ [isKeyPressed] |  |
| `mbtn` | 查询鼠标键 | mouseButton | 是 | source = command 且 command ∈ [isMouseButtonPressed] |  |
| `coordSource` | 取色坐标来源 | select | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] | literal=固定坐标; variable=变量 |
| `coordX` | X 坐标 | number | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = literal |  |
| `coordY` | Y 坐标 | number | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = literal |  |
| `coordVariable` | 变量名 | variable | 是 | source = command 且 command ∈ [getPixelColor, getRelativePixelColor] 且 coordSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `regionSource` | 区域来源 | select | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] | region=固定区域; variable=变量; coord=单独填写 X1/Y1/X2/Y2 |
| `regionObject` | 区域对象 | text | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource ∈ [region, 缺省] | 占位：{"x1": 100, "y1": 200, "x2": 299, "y2": 259} |
| `regionX1` | X1 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionY1` | Y1 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionX2` | X2 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionY2` | Y2 坐标 | number | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = coord |  |
| `regionVariable` | 区域变量名 | variable | 是 | source = command 且 command ∈ [getRegionImage, getRelativeRegionImage, ocrText, ocrRelativeText, findImageLocation, findRelativeImageLocation] 且 regionSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `imageSource` | 图片来源 | select | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] | literal=固定值（图片对象）; variable=变量 |
| `image` | 预期图片 | image | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] 且 imageSource ∈ [literal, 缺省] | 占位：选择当前脚本图片，或粘贴图片对象 {"imgName": "img_xxx.png"} |
| `imageVariable` | 预期图片变量名 | variable | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] 且 imageSource = variable | 占位：搜索或选择变量名；格式：^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$ |
| `threshold` | 相似度阈值（0-100） | number（≥0） | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] |  |
| `position` | 返回位置 | select | 是 | source = command 且 command ∈ [findImageLocation, findRelativeImageLocation] | topLeft=左上角坐标; center=中心坐标 |
| `windowName` | 目标窗口 | windowSelect | 是 | source = command 且 command = getWindowBase |  |
| `scriptId` | 要查询的脚本 | scriptSelect | 是 | source = command 且 command = isScriptExists |  |
| `programPath` | 程序路径或进程名 | programSelect | 是 | source = command 且 command = isProgramRunning | 占位：选择当前打开的窗口程序，或输入程序路径 / 进程名 |
| `minValue` | 最小值（包含） | number | 是 | source = command 且 command = randomNumber |  |
| `maxValue` | 最大值（包含） | number | 是 | source = command 且 command = randomNumber |  |
| `decimals` | 小数位数（0 为整数，最多 10） | number（≥0） | 是 | source = command 且 command = randomNumber |  |

### `comment` — 注释

仅用于说明脚本：不执行任何操作、不改变上一条命令结果、不触发长等待统计，也不影响循环或返回。

默认参数：`{"text":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `text` | 注释内容 | textarea |  |  | 占位：输入注释说明，不会被执行 |

### `showInfo` — 信息框

默认参数：`{"message":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `message` | 信息内容 | textarea | 是 |  | 占位：可直接输入文字，也可插入 ${lastResult} 或 ${变量名} |

### `showConfirm` — 确认框

默认参数：`{"message":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `message` | 确认信息 | textarea | 是 |  | 占位：可直接输入文字，也可插入 ${lastResult} 或 ${变量名} |

### `showInput` — 输入框

默认参数：`{"message":"","defaultValue":""}`

| 字段 | 标签 | 类型 | 必填 | 可见条件 | 选项 / 说明 |
| --- | --- | --- | --- | --- | --- |
| `message` | 提示信息 | textarea | 是 |  | 占位：可直接输入文字，也可插入 ${lastResult} 或 ${变量名} |
| `defaultValue` | 默认值 | text |  |  | 占位：可留空，也支持变量插值 |

---

## 附录 E：CLI 参考（cli.md）

# EasyKM CLI 参考

统一入口：`EasyKM.exe <命令> [子命令] [位置参数] [选项]`（Windows 打包版）。
开发/调试可在仓库根目录用 `electron . <命令> ...` 或 `electron . --cli <命令> ...`（会把 `<命令>` 之前的应用路径跳过；`--cli` 可强制进入 CLI 模式）。

- CLI 模式不创建窗口、托盘、全局热键，也不启动 native 引擎；仅解析参数并把大部分命令经本机控制接口转发给**正在运行的** EasyKM GUI 实例，然后退出。
- `help`、`version`、`doctor`、`validate`、`schema` 可离线运行（`doctor` 会探测运行实例）。
- 输出：数据命令向 **stdout** 写一个合法 JSON 对象（2 空格缩进）；`help` 输出纯文本。
- stderr 可能包含 Chromium/Electron 的缓存或 GPU 日志，不是命令错误；请以 stdout JSON 与退出码为准。
- 退出码：

| 退出码 | 含义 |
| --- | --- |
| `0` | 成功（`ok:true`，或 `help`） |
| `1` | 业务失败：`ok:false`、校验失败、`NEEDS_DECISION`、`START_TIMEOUT` 等；读 JSON 的 `error`/`errors`/`code` |
| `2` | 应用未运行或控制接口不可用：`code` 为 `NOT_RUNNING`、`UNAUTHORIZED`、`PROTOCOL`、`TIMEOUT` |
| `3` | 参数用法错误：`code:"USAGE"`（未知命令/子命令、缺少参数、非法数值或路径） |

## 全局选项与调用约定

| 选项 | 说明 |
| --- | --- |
| `--user-data-dir <目录>` / `--data-dir <目录>` | 指定 EasyKM 的 userData 目录（默认 `%APPDATA%\EasyKM`）。必须与目标运行实例使用的目录一致；`app start` 会把该目录通过 `EASYKM_USER_DATA_DIR` 传给新实例 |
| `--result-file <绝对路径>` | 除 stdout 外，把本次输出（JSON 或帮助文本）写入该文件（便于 GUI 子系统/无法捕获 stdout 的终端） |
| `--cli` | 仅作为首个参数时生效：强制进入 CLI 模式（之后可跟任意子命令） |
| `--help` / `-h` | 打印帮助（部分位置生效；推荐统一用 `help` 命令） |

通用规则：
- 位置参数中的路径如果是相对路径，会按 CLI 当前目录解析为绝对路径；导出 `--out` 必须是绝对路径（否则退出码 3）。
- 布尔开关：`--hidden`、`--zip`（兼容保留，导出已统一为 zip）、`--none`、`--builtin`、`--stdin`、`--ok`、`--cancel`、`--json` 等；其余 `--键` 视为需要取值。
- `--键=值` 与 `--键 值` 等价。
- 传给 `settings set` 的值按 JSON 解析（`true`/`12`/`"x"`/`{...}`），解析失败当普通字符串（如 `compact`、路径）。
- 脚本引用 `<ID|名称>`：先按脚本 ID 精确匹配，再按名称精确匹配；命中多个同名脚本时报错，请改用 ID。
- 隔离实例（测试用）：`--user-data-dir <临时目录>` 与 `EASYKM_USER_DATA_DIR` 会让实例只在隔离目录内做单实例互斥，不会关闭正式实例；正常用户不要用。

## 离线命令

### `help`
输出完整命令列表与示例（纯文本）。

### `version`
```json
{ "ok": true, "name": "EasyKM", "version": "3.6.0", "isPackaged": true, "execPath": "...", "appPath": "...", "userDataDir": "..." }
```

### `doctor`
检查 CLI 版本、平台、userData 目录是否存在、运行实例健康度与 RPC 可用性，并给出 `status` 快照。
- `ready:true` 表示运行实例可控制；`running:false` 时 `hint` 提示 `app start`。
- `checks[]`：`cli`、`platform`、`userDataDir`、`appRunning`、`controlRpc`、可能还有 `versionMatch`（CLI 与运行实例版本不一致）。
- `ok` 在离线环境检查全部通过时为 `true`（即使 `running:false`）。

### `validate <脚本文件>`（别名 `script validate`）
读取 JSON 文件（原生脚本记录，或旧版导出文档），离线静态校验：
```json
{ "ok": true, "file": "C:\\...\\draft.json", "errors": [], "warnings": [], "summary": { "kind": "export", "name": "...", "id": "...", "settings": {...}, "commandCount": 5, "typeCounts": {...} } }
```
`errors[].path` 形如 `$.script.commands[1].params.minMs`；`warnings[]` 不阻止 `ok:true`（例如草稿缺 `id`、未知字段、空脚本）。校验不写任何文件。

### `schema [命令类型]`（别名 `script schema`）
- 无参数：输出命令目录 `{format, commandCount, groups:[{key,label,commands:[{type,label,fields:[...]}]}], defaults, branchTypes, mouseMoveTypes, pixelColorTypes}`。
- 指定类型（如 `schema wait`）：输出 `{ok:true, command:{type,label,fields,...}}`；未知类型 `code:"NOT_FOUND"`。
- 字段对象包含 `key/label/type/required`，以及可选的 `min/max/precision/options/visibleWhenAll`。

## 应用控制（`app`）

| 命令 | 作用 | 主要返回 |
| --- | --- | --- |
| `app status` | 查询状态。未运行返回 `{ok:true, running:false, version, userDataDir}`；运行中返回 `ok:true, running:true` + 下方状态字段 | `pid`、`version`、`isPackaged`、`isAdmin`、`scriptRunning`、`selected`、`recording:{active,pending,modalActive}`、`window:{main,settings,picker}`、`hotkeys`、`lastRun`、`backend:{backend,hardware,dllAvailable,available,preference,ready}`、`settings`、`scriptsDir`、`log:{port,urls,seq}`、`update:{supported,reason,currentVersion,status,error,releaseName,lastCheckedAt}`、`control:{port}` |
| `app start [--hidden] [--wait <毫秒>]` | 若未运行则启动 GUI 并轮询控制接口就绪。`--hidden` 不显示主窗口；默认最多等 20000ms | 已运行：`{ok:true, running:true, alreadyRunning:true, status}`；启动成功：`{ok:true, running:true, started:true, launched:{execPath,args,pid}, status}`；超时：`{ok:false, code:"START_TIMEOUT", error, launched}` |
| `app show` / `app hide` | 显示/隐藏主窗口 | `{ok:true}` |
| `app open-settings` | 打开设置窗口 | `{ok:true}` |
| `app quit`（别名 `app stop`） | 请求退出并等待控制接口关闭（最多约 6 秒） | `{ok:true, quitting:true, exited:true|false, waitedMs}` |
| `app restart-admin` | 以管理员身份重启（会触发 UAC）；开发模式返回失败；已是管理员返回 `alreadyAdmin:true` | `{ok:true}` / `{ok:false, error}` |

`lastRun`：`{status:'success'|'error'|'stopped'|'timeout', error, finishedAt}` 或 `null`（本次进程尚未运行脚本）。

`update`（应用内更新状态，只读）：`{supported, reason, currentVersion, status, error, releaseName, lastCheckedAt}`。`supported=false` 时 `reason` 为 `dev`（开发模式）/`platform`（非 Windows）/`portable`（zip 免安装版，需手动下载）；`status` 为 `idle/checking/downloading/downloaded/up-to-date/error/installing/unsupported`。检查更新、立即重启安装与「打开发布页」目前只在设置页「更新」或托盘菜单中操作，CLI 没有对应命令；脚本运行或录制期间不能重启安装。

## 脚本管理（`script`，别名 `scripts`）

所有写操作在脚本运行中返回 `ok:false, error:"脚本运行中不能…"`。

### `script list`
`{ok:true, selected:<选中项或null>, scripts:[完整脚本记录...]}`。脚本记录字段：`id`、`name`、`createdAt`、`updatedAt`、`settings:{scriptType,loopCount,delayMs,intervalMs,...}`、`commands:[...]`、`filePath`（当前存储路径）。脚本目录中 JSON 被外部改坏的脚本以占位记录出现（`commands:[]`，额外带 `broken:true`、`brokenError`），`script get/update/export` 与启动会报「脚本文件已损坏」，修复文件后自动恢复。

### `script get <ID|名称>`
`{ok:true, script:{...}}`；不存在时 `{ok:false, error:"脚本不存在：..."}`；文件已损坏时 `{ok:false, error:"脚本文件已损坏：..."}`。

### `script selected`
`{ok:true, selected:<null | "spamMouseClick" | "spamKeyPress" | {type:"custom", id}>}`。

### `script select <ID|名称|内置类型|none> [--builtin <类型>]`
设置当前选中脚本（仅切换，不启动/不停止）。
- `none` 或 `--none`：清空选择。
- `spamMouseClick` / `spamKeyPress` 或 `--builtin`：选中内置脚本。
- 其它：按 ID/名称解析为自定义脚本 `{type:"custom", id}`。
返回 `{ok:true, selected}`。UI 会同步刷新选中状态。

### `script create [名称] [--file <文件> | --data <JSON> | --stdin]`
- 不带内容来源：只需 `名称`，创建空脚本。
- 带内容来源：`名称` 可省略（用文件内 `script.name`）；内容先经完整校验，失败返回 `code:"VALIDATION"` 且不创建；成功后返回 `{ok:true, script, warnings, summary}`（`script.id` 为新分配 ID）。
- 内容文件推荐原生脚本记录 `{id,name,createdAt,updatedAt,settings,commands}`（与应用内保存格式一致），也兼容旧版导出文档 `{format:"easykm-script",version:1,script:{...}}`；`script create` 不采用文件里的 `id`，由 EasyKM 分配新 ID。`settings` 缺省时按默认（normal / loopCount 1 / delayMs 3000 / intervalMs 3000）。

### `script update <ID|名称> [--name <新名称>] [--file|--data|--stdin]`
- 不带内容来源时必须给 `--name`：仅重命名。
- 带内容：先按当前记录合并（文件没给的字段保留当前值；文件给了 `name` 且未给 `--name` 时用文件里的 `name`），再做完整校验，失败返回 `code:"VALIDATION"` 且不落盘；成功返回 `{ok:true, script, warnings, summary}`（保留原 `id`、`createdAt`）。

### `script delete <ID|名称>`（别名 `script remove`）
删除脚本文件。若删除的是当前选中脚本，返回 `selectionCleared:true` 并同步清空选中。`{ok:true, removed:true, id, selectionCleared}`。

### `script configure <spamMouseClick|spamKeyPress> --data <JSON对象>`
更新内置连点脚本参数（`--file` 也可）。字段：`spamMouseClick` 用 `mouseButton`(1/2/3)、`intervalMs`、`delayMs`、`durationMs`；`spamKeyPress` 用 `key`（按键码，字母大写如 65=A）、`intervalMs`、`delayMs`、`durationMs`。返回 `{ok:true, configured, ...参数}`。

### `script start [ID|名称|内置类型]`（别名 `script run`）
- 不带参数：启动当前选中脚本（等价 `scripts.start`）。
- 带参数：先把该脚本选中再启动（等价 `scripts.run`）。
返回 `{ok:true, started:true, kind, scriptId?, name?, delayMs, selected}`；启动失败（空选中/录制中/空脚本等）返回 `{ok:false, started:false, reason, error, selected}`。

### `script stop`
停止当前脚本；`{ok:true, stopped:true|false}`（未运行时 `stopped:false`）。

### `script export <ID|名称...> --out <绝对路径> [--zip]`
- 单个脚本与多个脚本统一导出为 zip 备份（路径未带 `.zip` 时自动补 `.zip`）；`--zip` 仅为兼容旧调用保留，可省略。
- 压缩包内每个脚本为 `<脚本ID>.json`，脚本图片目录中的图片为 `<脚本ID>/<图片名>.png`。
- 返回 `{ok:true, filePath, format:"zip", count, ...}`（`filePath` 为实际写入的 `.zip` 路径）。

### `script import <绝对或相对文件路径...> [--decision overwrite|keep-both|skip]`
支持 `.zip`（备份，含脚本与图片）与旧版单脚本 `.json`（纯脚本、不含图片）。
- 无冲突或带 `--decision`：返回 `{ok:true, imported, overwritten, renamed, ...}`。
- 有同名冲突且未给 `--decision`：返回 `{ok:false, code:"NEEDS_DECISION", needsDecision:true, importId, conflicts:[...], error}`；用 `script import-commit <importId> --decision ...` 完成（或带 `--decision` 重新执行整个导入）。

### `script import-commit <importId> --decision overwrite|keep-both|skip`（别名 `scripts.importCommit`）
提交之前挂起的导入。返回 `{ok:true, imported, overwritten, renamed}` 或 `{ok:false, error}`。

### `script validate <文件>` / `script schema [类型]`
同离线 `validate` / `schema`。

## 录制（`record`，别名 `recording`）

| 命令 | 说明 | 返回 |
| --- | --- | --- |
| `record start <名称> [--mode all\|keyboard\|mouse\|mouseNoMove] [--delay <毫秒>] [--now]` | 开始录制流程。默认 delay 3000ms（期间倒计时并先显示主窗口）；`--now` 等价 `--delay 0` 立即开始。脚本运行中/已处于录制或倒计时会失败 | 立即开始：`{ok:true, started:true, name, recording}`；倒计时中：`{ok:true, preparing:true, recording}` |
| `record stop` | 停止倒计时或正在进行的录制；若有命令则创建并选中脚本 | `{ok:true, stopped:true, created:true, script}` 或 `{created:false, cancelled?:true}`；未在录制：`{ok:true, stopped:false}` |
| `record status` | 录制状态 | `{ok:true, active, pending, modalActive, ...}`（来自运行时 recording） |

## 设置（`settings`，别名 `setting`）

### `settings get`
等待 native 就绪（最多 3 秒）后返回：
`{ok:true, settings, hotkeys, backend, scriptRunning, hotkeyOptions, isAdmin, isPackaged, scriptsDir, installLocation, logUrls}`。`installLocation` 为 `{currentDir, exeDir, versionDir, isPackaged, isSquirrel, canMigrate, reason}`，显示当前安装位置；迁移只能在设置页通过目录选择器操作（CLI 无对应命令）。

### `settings set <键名> <值>`
值可写在位置参数、`--value <值>` 或 `--data <JSON>`（位置参数优先）。支持键名：

| 键名 | 值 | 说明 |
| --- | --- | --- |
| `recordStartHotkey`、`recordStopHotkey`、`startHotkey`、`stopHotkey`、`pickerToggleHotkey` | 字符串（如 `"Ctrl+Alt+F7"`，兼容 `"F7"`） | 全局组合快捷键：1–3 个修饰键（Ctrl/Alt/Shift）+ 主键（F1–F12、A–Z、0–9），或兼容单个 F1–F12；脚本运行/录制中禁止；非法或被占用返回 `ok:false` 并保留原快捷键（不回退默认） |
| `hotkeys` | 对象 `{recordStart,recordStop,start,stop,pickerToggle}` | 一次改全部（未给字段保持原值） |
| `hideWindowOnRun` | 布尔 | 启动脚本时隐藏主窗口 |
| `maxRuntimeHours` | 非负数（小时，0=不限） | 最长脚本运行时间，超限自动停止（状态 `timeout`） |
| `logEnabled` | 布尔 | 开启/关闭本地 HTTP 日志服务：true 立即启动（按 `logPort` 探测，被占用自动 +1 顺延并保存），false 立即停止并释放端口；每次程序启动默认关闭、不会自动开启；脚本运行中禁止 |
| `logPort` | 1024–65535 整数 | 日志服务开启时重启绑定并保存实际端口（占用时自动 +1 顺延，返回 `{ok:true, port, requested, changed, urls, settings}`）；未开启时只保存端口不监听（返回 `ok:true, disabled:true, changed:false, urls:[]`） |
| `commandViewMode` | `"compact"` 或 `"normal"` | 命令区视图（运行中也可改） |
| `autoStart` | 布尔 | 跟随系统启动；仅打包版 |
| `backend` | `"gbil"` 或 `"win32"` | 设置用户偏好的键鼠后端并立即切换；gbil 不可用时失败；运行中禁止。硬件插拔时主进程会自动协调实际后端（无脚本运行时拔出自动降级 Win32、偏好为 gbil 时插入自动升回；运行中 gbil 硬件被拔出会暂停脚本并在主窗口提示选择「切换到 Win32 继续 / 停止脚本」；脚本结束后若硬件在位且当前为 Win32 会在主窗口提示切换），自动切换不会改写此偏好 |
| `ocrEngine` | `"windows"`（默认）或 `"tesseract"` | 文字识别引擎：Windows 内置 OCR / 随程序分发的 Tesseract 5；运行中禁止 |
| `imageMatchEngine` | `"opencv"`（默认）或 `"native"` | 图片识别引擎（图片比较 + 搜索图片位置）：OpenCV / 自研 NCC 粗到精算法；运行中禁止 |
| `scriptsDir` | 绝对路径字符串，或 `""`/`null` 恢复默认 | 迁移脚本存储目录（保留脚本 ID 与选中项）；运行中/录制中禁止 |

成功：`{ok:true, settings, ...}`（部分键附带额外字段）；失败：`{ok:false, error, settings?}`。

## 感知与窗口（只读/几何操作）

### `pixel <x> <y>`（`pixel get <x> <y>` 也可）
读取屏幕物理像素颜色：`{ok:true, x, y, color:{r,g,b,a}}`。失败（取色异常）`{ok:false, error}`。

### `cursor`
当前鼠标位置：`{ok:true, x, y}`（与 pixel 同一坐标系）。

### `screen`
虚拟桌面尺寸与原点：`{ok:true, width, height, originX, originY}`（多屏且主屏不在最左时 origin 可为负）。

### `windows list`
顶层窗口列表：`{ok:true, windows:[{hwnd,title,processName,className,pid,rect:{x,y,width,height},minimized,maximized,...}]}`。

### `windows info <hwnd>`
`{ok:true, window:{hwnd,title,processName,className,pid,rect,minimized,maximized}}`；无效句柄 `{ok:false, error:"窗口不存在或已关闭"}`。

### `windows action <hwnd> <action> [x y]`
- `activate`：激活到前台。
- `move <x> <y>`（或 `--x`/`--y`）：移动窗口外框到屏幕坐标。
- `minimize` / `maximize` / `restore` / `close`：状态切换或关闭。
返回 `{ok:true, ...}`（透传 native 结果）；失败 `{ok:false, error}`。

### `picker open`
打开「取点取色」窗口（如果已打开则显示并聚焦）。返回 `{ok:true}`。窗口内的截屏、放大镜、整体视图点选、虚拟准星微调、目标窗口选择等在 GUI 中完成，CLI 不驱动这些界面交互。

## 日志与脚本弹窗

### `logs [--after <序号>] [--limit <条数>]`（也接受 `logs list`）
读取本机内存环形日志（最多 3000 条，不写文件）：`{ok:true, entries:[...], seq}`（可能带 `nextSeq`/最新序号字段，按实际返回为准）。`--after <seq>` 只取该序号之后的条目（增量轮询用）；`--limit N` 取结果最后 N 条。日志条目 `kind` 包含 `request`/`response`/`stderr`/`system` 等。

### `dialog list`
列出等待响应的脚本弹窗（`showInfo/showConfirm/showInput`）：`{ok:true, dialogs:[{id, kind, message, defaultValue, createdAt}]}`。

### `dialog respond <id> [--ok|--cancel] [--value <文本>] [--response <JSON>]`
响应弹窗：
- 默认（无 `--cancel`）：`{ok:true, value:<--value 或 null>}`，相当于确认/确定。
- `--cancel`：`{ok:false, cancelled:true, value:null}`。
- `--response '{"ok":true,"value":"abc"}'`：直接传响应对象（优先级最高）。
返回 `{ok:true}` 或 `{ok:false, error:"unknown dialog id"}`。响应后 GUI 中同一弹窗也会关闭。

## 控制接口操作对照（进阶）

CLI 的每个子命令对应一个控制接口 op；若调试或写自动化工具，可直接用 `POST http://127.0.0.1:<control.port>/api/rpc`（`Authorization: Bearer <token>`，token 在 `<userData>/control.json` 的 `token` 字段），body 为 `{op, payload}`，响应即上面的 JSON。协议版本 `protocol:1`。

| op | payload | 对应 CLI |
| --- | --- | --- |
| `app.status` / `app.show` / `app.hide` / `app.openSettings` / `app.quit` / `app.restartAdmin` | `{}` | `app ...` |
| `scripts.list` / `scripts.selected` | `{}` | `script list` / `script selected` |
| `scripts.get` | `{id}` | `script get <id>` |
| `scripts.create` | `{name, settings?, commands?}` | `script create` |
| `scripts.update` | `{id, patch:{name?,settings?,commands?}}` | `script update` |
| `scripts.delete` | `{id}` | `script delete` |
| `scripts.select` | `{kind:null|string|{type:"custom",id}}` | `script select` |
| `scripts.configure` | `{kind, params}` | `script configure` |
| `scripts.start` | `{}` | `script start`（无参数） |
| `scripts.run` | `{kind?}` | `script start <脚本>` |
| `scripts.stop` | `{}` | `script stop` |
| `scripts.export` | `{ids:[...], outPath, zip?}` | `script export`（统一输出 zip；`zip` 仅为兼容保留） |
| `scripts.import` / `scripts.importCommit` | `{paths, decision?}` / `{importId, decision}` | `script import` / `script import-commit` |
| `recording.start` / `recording.stop` / `recording.status` | `{name, mode?, delayMs?}` / `{}` / `{}` | `record ...` |
| `settings.get` / `settings.set` | `{}` / `{key, value}` | `settings ...` |
| `pixel.get` | `{x, y}` | `pixel` |
| `cursor.get` / `screen.info` | `{}` | `cursor` / `screen` |
| `windows.list` / `windows.info` / `windows.action` | `{}` / `{hwnd}` / `{hwnd, action, x?, y?}` | `windows ...` |
| `picker.open` | `{}` | `picker open` |
| `logs.list` | `{after?, limit?}` | `logs` |
| `dialog.list` / `dialog.respond` | `{}` / `{id, response}` | `dialog ...` |

未知 op 返回 `{ok:false, error:"未知控制操作：<op>"}`。
