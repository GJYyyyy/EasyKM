// 自定义脚本命令树的通用操作：ID、嵌套块、变量收集、递归替换与克隆。

export function commandId() {
  return `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export function ensureNestedBlock(command, key) {
  if (!Array.isArray(command[key])) command[key] = []
  return command[key]
}

// 收集当前命令之前可用的变量名：内置 lastResult + 外部传入 + 前面的 setVariable。
export function collectVariablesBefore(commands, index, availableVariables = []) {
  const names = [...availableVariables]
  for (const command of (commands || []).slice(0, index)) {
    const name = command?.params?.name
    if (command?.type === 'setVariable' && name && name !== 'lastResult' && !names.includes(name)) {
      names.push(name)
    }
  }
  return names
}

export function cloneCommand(command) {
  return {
    ...command,
    params: { ...(command?.params || {}) },
  }
}

const NESTED_FIELDS = ['thenCommands', 'elseCommands', 'bodyCommands', 'commands']

export function replaceCommandInList(commands, command) {
  const index = commands.findIndex((item) => item.id === command.id)
  if (index >= 0) {
    commands.splice(index, 1, command)
    return true
  }
  for (const item of commands) {
    for (const key of NESTED_FIELDS) {
      if (Array.isArray(item?.[key]) && replaceCommandInList(item[key], command)) return true
    }
  }
  return false
}
