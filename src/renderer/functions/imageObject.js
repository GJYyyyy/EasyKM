// 图片对象：{ "imgName": "img_xxx.png" }（JSON 文本或已解析对象），用于和普通字符串区分。
export const IMAGE_NAME_RE = /^[A-Za-z0-9_-]+\.png$/

export function isImageName(value) {
  return typeof value === 'string' && IMAGE_NAME_RE.test(value)
}

export function isImageObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && isImageName(value.imgName)
}

export function makeImageObjectText(name) {
  return JSON.stringify({ imgName: name })
}

// 从图片对象文本/对象中取出文件名；allowLegacy 兼容早期直接写纯文件名的旧脚本。
export function extractImageName(value, { allowLegacy = false } = {}) {
  if (isImageObject(value)) return value.imgName
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (!text) return ''
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text)
      return isImageObject(parsed) ? parsed.imgName : ''
    } catch (_) {
      return ''
    }
  }
  return allowLegacy && isImageName(text) ? text : ''
}
