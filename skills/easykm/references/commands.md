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

