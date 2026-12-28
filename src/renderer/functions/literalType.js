// 「设置变量」固定值输入框的类型提示。
// 标量/数组完全按 JSON.parse 结果判断，解析失败按普通字符串处理；
// 对象结构与主进程 baseScript.js 的 isColorObject / isCoordObject 保持同一口径。

function isColorObject(value) {
  return [value.r, value.g, value.b, value.a].every(
    (n) => Number.isInteger(n) && n >= 0 && n <= 255,
  )
}

function isCoordObject(value) {
  return Number.isInteger(value.x) && Number.isInteger(value.y)
}

function isRegionObject(value) {
  return ['x1', 'y1', 'x2', 'y2'].every((key) => Number.isInteger(value[key]))
}

function isImageObject(value) {
  return typeof value.imgName === 'string' && /^[A-Za-z0-9_-]+\.png$/.test(value.imgName)
}

export function classifyLiteralType(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return '字符串'
  }
  if (value === null) return 'null'
  if (Array.isArray(value)) return '数组'
  if (typeof value === 'number') return '数值'
  if (typeof value === 'string') return '字符串'
  if (typeof value === 'boolean') return '布尔值'
  if (typeof value === 'object') {
    if (isColorObject(value)) return '颜色对象'
    if (isCoordObject(value)) return '坐标对象'
    if (isRegionObject(value)) return '区域对象'
    if (isImageObject(value)) return '图片对象'
    return '对象'
  }
  return '字符串'
}
