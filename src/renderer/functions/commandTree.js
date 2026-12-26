// 自定义脚本命令树的通用操作：ID、嵌套块、变量收集、递归替换与克隆。

export function commandId() {
  return `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export function ensureNestedBlock(command, key) {
  if (!Array.isArray(command[key])) command[key] = []
  return command[key]
}

// switch 默认带一个可编辑分支（值为空表示匹配空字符串，可随时增删）。
export function ensureSwitchBranches(command) {
  if (!Array.isArray(command.cases) || command.cases.length === 0) {
    command.cases = [{ value: '', commands: [] }]
  }
  for (const branch of command.cases) {
    if (!branch || typeof branch !== 'object') continue
    if (!Array.isArray(branch.commands)) branch.commands = []
  }
  if (!Array.isArray(command.defaultCommands)) command.defaultCommands = []
  return command.cases
}

// 收集当前命令之前可用的变量名：内置 lastResult + 外部传入 + 前面的 setVariable/setParam。
export function collectVariablesBefore(commands, index, availableVariables = []) {
  const names = [...availableVariables]
  for (const command of (commands || []).slice(0, index)) {
    const name = command?.params?.name
    if ((command?.type === 'setVariable' || command?.type === 'setParam')
      && name && name !== 'lastResult' && !names.includes(name)) {
      names.push(name)
    }
  }
  return names
}

// 递归收集函数脚本中「设置参数」声明的参数名（保持出现顺序、去重）。
// 供「调用其它脚本」参数弹窗展示可赋值参数，运行时也按同一规则筛选传入值。
export function collectFunctionParams(commands) {
  const names = []
  const visit = (list) => {
    if (!Array.isArray(list)) return
    for (const command of list) {
      if (!command || typeof command !== 'object') continue
      if (command.type === 'setParam') {
        const name = String(command.params?.name ?? '').trim()
        if (/^[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff][A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff]*$/.test(name) && name !== 'lastResult' && !names.includes(name)) {
          names.push(name)
        }
      }
      for (const key of NESTED_FIELDS) {
        if (Array.isArray(command[key])) visit(command[key])
      }
      if (Array.isArray(command.cases)) {
        for (const branch of command.cases) visit(branch?.commands)
      }
    }
  }
  visit(commands)
  return names
}

export function cloneCommand(command) {
  return {
    ...command,
    params: { ...(command?.params || {}) },
  }
}

const NESTED_FIELDS = ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands']

// 递归复制整棵命令子树并为所有命令重新生成 ID，供复制/粘贴共用。
export function cloneCommandTreeWithNewIds(command) {
  if (!command || typeof command !== 'object') return command
  const copy = { ...cloneCommand(command), id: commandId() }
  for (const key of NESTED_FIELDS) {
    if (Array.isArray(command[key])) copy[key] = command[key].map(cloneCommandTreeWithNewIds)
  }
  if (Array.isArray(command.cases)) {
    copy.cases = command.cases.map((branch) => ({
      ...branch,
      commands: Array.isArray(branch?.commands) ? branch.commands.map(cloneCommandTreeWithNewIds) : [],
    }))
  }
  return copy
}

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
    // switch 的分支命令块藏在 cases[].commands 里。
    if (Array.isArray(item?.cases)) {
      for (const branch of item.cases) {
        if (Array.isArray(branch?.commands) && replaceCommandInList(branch.commands, command)) return true
      }
    }
  }
  return false
}
