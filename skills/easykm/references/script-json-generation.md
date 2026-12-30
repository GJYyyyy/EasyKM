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
