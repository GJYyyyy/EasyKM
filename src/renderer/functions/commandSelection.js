// 命令多选与子命令块折叠的纯函数工具（只读遍历命令树，不修改脚本数据）。
// 命令树中子块顺序与 CommandList.vue 的渲染顺序保持一致，Shift 连选基于该可见顺序。

export function blockKey(commandId, block) {
  return `${commandId}:${block}`
}

function isCollapsedSet(collapsed, key) {
  if (!collapsed) return false
  return typeof collapsed.has === 'function' ? collapsed.has(key) : false
}

// 按界面渲染顺序收集当前可见（未被折叠块隐藏）的命令 id。
export function visibleCommandIds(commands, collapsed) {
  const out = []
  const visit = (list) => {
    if (!Array.isArray(list)) return
    for (const command of list) {
      if (!command || !command.id) continue
      out.push(command.id)
      if (command.type === 'if') {
        if (!isCollapsedSet(collapsed, blockKey(command.id, 'then'))) visit(command.thenCommands)
      } else if (command.type === 'ifElse') {
        if (!isCollapsedSet(collapsed, blockKey(command.id, 'then'))) visit(command.thenCommands)
        if (!isCollapsedSet(collapsed, blockKey(command.id, 'else'))) visit(command.elseCommands)
      } else if (command.type === 'while' || command.type === 'for') {
        if (!isCollapsedSet(collapsed, blockKey(command.id, 'body'))) visit(command.bodyCommands)
      } else if (command.type === 'switch') {
        const cases = Array.isArray(command.cases) ? command.cases : []
        cases.forEach((branch, index) => {
          if (!isCollapsedSet(collapsed, blockKey(command.id, `case:${index}`))) visit(branch?.commands)
        })
        if (!isCollapsedSet(collapsed, blockKey(command.id, 'default'))) visit(command.defaultCommands)
      }
    }
  }
  visit(commands)
  return out
}

// 收集整棵命令树的所有命令 id（包含被折叠/被禁用的命令）。
export function collectAllCommandIds(commands) {
  const out = []
  const visit = (list) => {
    if (!Array.isArray(list)) return
    for (const command of list) {
      if (!command || typeof command !== 'object') continue
      if (command.id) out.push(command.id)
      for (const field of ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands']) {
        visit(command[field])
      }
      if (Array.isArray(command.cases)) {
        for (const branch of command.cases) visit(branch?.commands)
      }
    }
  }
  visit(commands)
  return out
}

// 遍历整棵命令树（含所有嵌套块与 switch 分支命令）。
export function walkCommands(commands, visitor, depth = 0) {
  if (!Array.isArray(commands)) return
  for (const command of commands) {
    if (!command || typeof command !== 'object') continue
    if (visitor(command, depth) === false) continue
    for (const field of ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands']) {
      walkCommands(command[field], visitor, depth + 1)
    }
    if (Array.isArray(command.cases)) {
      for (const branch of command.cases) walkCommands(branch?.commands, visitor, depth + 1)
    }
  }
}

// 只取选中的“顶层”命令（若祖先与后代同时被选中，只保留祖先，避免复制/删除重复子树）。
export function topMostSelectedCommands(commands, selectedIds) {
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || [])
  const out = []
  const visit = (list) => {
    if (!Array.isArray(list)) return
    for (const command of list) {
      if (!command || typeof command !== 'object') continue
      if (command.id && selected.has(command.id)) {
        out.push(command)
        continue
      }
      for (const field of ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands']) {
        visit(command[field])
      }
      if (Array.isArray(command.cases)) {
        for (const branch of command.cases) visit(branch?.commands)
      }
    }
  }
  visit(commands)
  return out
}

// 从命令树删除指定 id 的命令（含祖先被删时整棵子树一并删除），返回被删除的顶层命令数组。
export function removeCommandsByIds(commands, idSet) {
  const ids = idSet instanceof Set ? idSet : new Set(idSet || [])
  const removed = []
  const filterList = (list) => {
    if (!Array.isArray(list)) return
    for (let i = list.length - 1; i >= 0; i--) {
      const command = list[i]
      if (!command || typeof command !== 'object') continue
      if (command.id && ids.has(command.id)) {
        removed.push(command)
        list.splice(i, 1)
        continue
      }
      for (const field of ['thenCommands', 'elseCommands', 'bodyCommands', 'defaultCommands', 'commands']) {
        filterList(command[field])
      }
      if (Array.isArray(command.cases)) {
        for (const branch of command.cases) filterList(branch?.commands)
      }
    }
  }
  filterList(commands)
  return removed
}

// 对选中 id 对应的命令设置/清除 disabled 标记（嵌套选中时也逐层处理）。
export function setCommandsDisabled(commands, idSet, disabled) {
  const ids = idSet instanceof Set ? idSet : new Set(idSet || [])
  let changed = 0
  walkCommands(commands, (command) => {
    if (!command.id || !ids.has(command.id)) return
    if (disabled) {
      if (command.disabled !== true) {
        command.disabled = true
        changed += 1
      }
    } else if (command.disabled !== undefined) {
      delete command.disabled
      changed += 1
    }
  })
  return changed
}

// 统计一个命令块内全部命令数量（包含其内部嵌套块），用于折叠时显示条数。
export function countCommandsTree(commands) {
  let count = 0
  walkCommands(commands, () => { count += 1 })
  return count
}
