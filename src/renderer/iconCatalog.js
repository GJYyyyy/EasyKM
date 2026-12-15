// 按钮与命令的图标映射。纯界面数据，不参与脚本 AST 或存储。

export const BUTTON_ICONS = {
  mouse: 'mouse',
  keyboard: 'keyboard',
  customScript: 'code',
  start: 'play',
  stop: 'stop',
  add: 'plus',
  record: 'record',
  settings: 'settings',
  capture: 'capture',
  edit: 'edit',
  delete: 'delete',
  cancel: 'cancel',
  confirm: 'confirm',
  create: 'plus',
}

const COMMAND_ICONS = {
  keyPress: 'key-press',
  keyDown: 'key-down',
  keyUp: 'key-up',
  releaseAllKeys: 'key-release-all',
  inputString: 'string',

  mouseClick: 'mouse-click',
  mouseDown: 'mouse-down',
  mouseUp: 'mouse-up',
  releaseAllMouseButtons: 'mouse-release-all',
  moveMouseTo: 'move',
  moveMouseRelative: 'move-relative',
  setMousePosition: 'move',
  mouseWheel: 'mouse-wheel',

  wait: 'clock',
  isKeyPressed: 'search',
  isMouseButtonPressed: 'search',
  getMouseX: 'coord-x',
  getMouseY: 'coord-y',
  getCapsLock: 'caps-lock',
  getNumLock: 'num-lock',
  setCaseSensitive: 'case-sensitive',

  setKeyDelay: 'key-delay',
  setInputStringInterval: 'string-delay',
  setMouseButtonDelay: 'mouse-delay',
  setMouseMovementDelay: 'move-delay',
  setMouseMovementSpeed: 'speed',

  if: 'if',
  ifElse: 'if-else',
  while: 'while',
  break: 'break',
  continue: 'continue',
  setVariable: 'variable',
  showInfo: 'info',
  showConfirm: 'dialog-confirm',
  showInput: 'dialog-input',
}

const COMMAND_GROUP_ICONS = {
  keyboard: 'keyboard',
  mouse: 'mouse',
  other: 'other',
  program: 'code',
}

export function commandIconName(type) {
  return COMMAND_ICONS[type] || 'code'
}

export function commandGroupIconName(groupKey) {
  return COMMAND_GROUP_ICONS[groupKey] || 'other'
}
