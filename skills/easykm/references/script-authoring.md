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
