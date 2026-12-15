// 渲染层脚本名校验：与主进程 customScripts.js 的规则保持一致，仅用于提前提示。
// 真正保存时仍由主进程再次校验，后端是权威。

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

export const SCRIPT_NAME_HINT = '名称支持中文、字母、数字、空格、下划线和短横线；同一来源下不能重名。'

export function validateScriptName(name, existingNames = []) {
  const trimmed = String(name ?? '').trim()
  if (!trimmed) throw new Error('脚本名不能为空')
  if ([...trimmed].length > 32) throw new Error('脚本名不能超过 32 个字符')
  if (!/^[\u4e00-\u9fffA-Za-z0-9 _-]+$/.test(trimmed)) {
    throw new Error('脚本名只能包含中文、字母、数字、空格、下划线和短横线')
  }
  if (WINDOWS_RESERVED.test(trimmed)) throw new Error('脚本名不能使用 Windows 保留名称')
  const duplicate = (existingNames || []).some(
    (item) => String(item).trim().toLowerCase() === trimmed.toLowerCase()
  )
  if (duplicate) throw new Error('同一来源下已存在同名脚本')
  return trimmed
}
