# EasyKM 脚本编写指南

本文件说明脚本 JSON 的格式、字段约定、流程控制与函数脚本写法。全部命令的逐字段表见 `commands.md`；机器可读 schema 用 `EasyKM.exe schema [命令类型]` 查询。

## 1. 文件形态

EasyKM 接受两种 JSON：

1. **导出文档**（`script export` 的产物，推荐用于草稿/交换）：
```json
{
  "format": "easykm-script",
  "version": 1,
  "script": {
    "name": "草稿名称",
    "settings": { "scriptType": "normal", "loopCount": 1, "delayMs": 1000, "intervalMs": 500 },
    "commands": []
  }
}
```
2. **原始脚本记录**：
```json
{
  "id": "abc123",
  "name": "草稿名称",
  "settings": { "scriptType": "normal", "loopCount": 1 },
  "commands": []
}
```

草稿可省略 `id`（`validate` 仅告警）；`script create` 总是分配新 `id`，`script update` 保留原 `id` 与 `createdAt`。`exportedAt`、`createdAt`、`updatedAt`、`filePath` 由 EasyKM 维护，草稿写了也会被忽略/覆盖。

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
- `type` 必须是 `commands.md` 中列出的类型之一（`schema` 可查全部 52 种）。
- `params` 只放该命令定义里的字段；未知字段不报错但会在 `warnings` 中提示，运行时被忽略。
- `disabled`（可选布尔值）：`true` 表示该命令被禁用，运行时执行器直接跳过它（分支类命令连同其整棵子块一起跳过），不改变 `lastResult`、不计入随机长等待的命令数统计。省略或 `false` 表示正常执行（界面保存时清除禁用会直接删去该字段）。校验器只要求它是布尔值；界面中「操作 → 禁用 / 启用」就是设置/清除该字段。
- **可见条件**：`commands.md` 的「可见条件」列或 schema 的 `visibleWhenAll` 决定某字段何时必填。例如 `moveMouseTo` 的 `x/y` 仅在 `coordSource=literal`（或省略，默认即 literal）时需要；`coordSource=variable` 时需要 `coordVariable`；`coordSource=object` 时需要 `coordObject`。校验器只检查当前可见的必填字段。
- 字段类型速查：
  - `number`：数字（`precision:0` 要求整数），注意 `min`/`max`。
  - `key`：Windows 虚拟键码正整数（`A`=65 … `Z`=90；功能键 F1=112…）。按键捕获界面显示字符，脚本 JSON 用虚拟键码。
  - `mouseButton`：1=左键、2=右键、3=中键。
  - `select`：只能取 schema 中 `options[].value` 之一（字符串）。
  - `variable`：变量名，规则为 `^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$`（支持中文；首字符不能是数字，数字只允许 ASCII `0-9`），且不能是内置名 `lastResult`。`设置参数`、`for` 计数变量、各取值来源变量、取色/坐标变量及函数调用参数名均使用同一规则。
  - `text` / `textarea`：字符串（`textarea` 支持多行）。
  - `programSelect`：程序路径或进程名（`isProgramRunning` 的程序字段使用），字符串；界面下拉会列出当前可见顶层窗口的进程名（按进程名去重，选择后写入进程名），仍可手动输入 `.exe`/`.com` 路径、`.lnk` 快捷方式或进程名。后台无窗口程序不在下拉中，请手动输入进程名。
  - `scriptSelect`：目标脚本的**脚本 ID**（字符串形式，不是名称）；草稿里可先用占位符，创建函数脚本后再填真实 ID。
  - `windowSelect`：目标窗口的标题（脚本运行时按标题匹配）。
  - `warning` 类型字段（如 `loopLastResultWarning`）可忽略。

## 4. 坐标与颜色

- 所有坐标均为**物理像素**，与 `EasyKM.exe screen` 返回的虚拟桌面（`originX/originY` 可为负）同一坐标系；`EasyKM.exe cursor` / `pixel` 也用同一坐标系。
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
    - `==` / `!=`：宽松相等（数字与数字字符串、布尔可互转；颜色/坐标对象按字段比较；对象与标量不等）。`===` / `!==` 是严格相等（不做类型转换）。
    - `>`、`>=`、`<`、`<=`：数值比较（非数字返回 false）。
    - `isTrue` / `isFalse`：单目判断左值真假，此时不需要填 `rightSource` 等右值字段。
    - `contains`：字符串包含或数组包含。
- 颜色/坐标对象可以存入变量：`setVariable` 的 `literal` 是 JSON 文本，对象必须是合法颜色 `{r,g,b,a}` 或坐标 `{x,y}`，否则运行时报错。比较/移动时 `lastResult` 或变量可直接作为来源。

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
- **默认参数**：新建 `if`/`ifElse` 的默认 `condition` 为 `{logic:"and",items:[{leftSource:"lastResult",operator:"==",rightSource:"literal",rightLiteral:"0"}]}`；新建 `while` 为 `{logic:"and",items:[{leftSource:"command",leftCommand:"getMouseX",operator:"<",rightSource:"literal",rightLiteral:"1000"}]}`（`while` 的 `loopWaitMinMs`/`loopWaitMaxMs` 默认 50/50 仍在 `params` 顶层，与 `condition` 并列）。
- 条件从 `lastResult` 取值：`leftSource:"lastResult"`。
- 条件内用 `leftSource:"command"` 直接执行只读即时查询（`getMouseX/getMouseY/getCapsLock/getNumLock/isKeyPressed/isMouseButtonPressed/getPixelColor/getRelativePixelColor/isScriptExists/isProgramRunning/getWindowBase`），不会改变 `lastResult`。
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
  "format": "easykm-script",
  "version": 1,
  "script": {
    "name": "示例函数-加一",
    "settings": { "scriptType": "function", "loopCount": 1, "delayMs": 0, "intervalMs": 0 },
    "commands": [
      { "type": "setParam", "params": { "source": "literal", "name": "n", "literal": "0" } },
      { "type": "return", "params": { "source": "variable", "variable": "n" } }
    ]
  }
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

### 7.2 状态判断 + 分支 + 操作（骨架示例）
```json
{
  "format": "easykm-script",
  "version": 1,
  "script": {
    "name": "状态判断骨架",
    "settings": { "scriptType": "normal", "loopCount": 1, "delayMs": 500, "intervalMs": 0 },
    "commands": [
      { "type": "setBaseCoord", "params": { "coordSource": "literal", "x": 100, "y": 50 } },
      { "type": "ifElse",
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
          { "type": "moveMouseRelativeToBase", "params": { "coordSource": "literal", "x": 320, "y": 240 } },
          { "type": "wait", "params": { "minMs": 80, "maxMs": 220 } },
          { "type": "mouseClick", "params": { "mbtn": 1 } }
        ],
        "elseCommands": [
          { "type": "comment", "params": { "text": "条件不满足时什么也不做" } }
        ]
      }
    ]
  }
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
