// 动态命令参数表单的显隐判断与字段校验，供 CommandParamsModal 及未来同类表单复用。

function matchesVisibleCondition(params, condition) {
  const actual = params[condition.key]
  if (Object.prototype.hasOwnProperty.call(condition, 'value') && actual !== condition.value) return false
  if (Array.isArray(condition.in) && !condition.in.includes(actual)) return false
  if (Array.isArray(condition.not) && condition.not.includes(actual)) return false
  return true
}

export function getVisibleFields(fields, params) {
  return (fields || []).filter((field) => {
    const all = field.visibleWhenAll
      || (field.visibleWhen ? [field.visibleWhen] : [])
    if (!all.every((condition) => matchesVisibleCondition(params, condition))) return false
    if (Array.isArray(field.visibleWhenAny)
      && !field.visibleWhenAny.some((condition) => matchesVisibleCondition(params, condition))) return false
    return true
  })
}

export function validateField(field, params) {
  const value = params[field.key]
  if (field.required && (value === '' || value === null || value === undefined)) {
    throw new Error(`请填写${field.label}`)
  }
  if (field.type === 'number') {
    const number = Number(value)
    if (!Number.isFinite(number)) throw new Error(`${field.label}必须是数字`)
    if (field.min !== undefined && number < field.min) throw new Error(`${field.label}不能小于 ${field.min}`)
    if (field.max !== undefined && number > field.max) throw new Error(`${field.label}不能大于 ${field.max}`)
    if (field.notZero && number === 0) throw new Error(`${field.label}不能为 0`)
    params[field.key] = number
  }
  if (field.type === 'key' && !Number.isInteger(Number(value))) {
    throw new Error('请选择有效按键')
  }
  if (field.type === 'mouseButton' && ![1, 2, 3, 4, 5].includes(Number(value))) {
    throw new Error('请选择有效鼠标键')
  }
  if (field.type === 'caseSensitive' && ![0, 1].includes(Number(value))) {
    throw new Error('请选择大小写敏感状态')
  }
  if (field.type === 'select' && !field.options?.some((option) => option.value === value)) {
    throw new Error(`请选择有效的${field.label}`)
  }
  if (field.type === 'text' || field.type === 'variable') {
    const text = String(value ?? '')
    if (field.pattern && !new RegExp(field.pattern).test(text.trim())) {
      throw new Error(field.patternMessage || `${field.label}格式不正确`)
    }
    if (field.key === 'name' && text.trim() === 'lastResult') {
      throw new Error('lastResult 是内置名称，不能作为变量名')
    }
  }
}
