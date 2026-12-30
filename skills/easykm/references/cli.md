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
