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
  releaseAllKeys: 'key-up',
  inputString: 'string',

  mouseClick: 'mouse-click',
  mouseDown: 'mouse-down',
  mouseUp: 'mouse-up',
  releaseAllMouseButtons: 'mouse-up',
  moveMouseTo: 'move-set',
  moveMouseRelative: 'move-rel',
  moveMouseRelativeToBase: 'move-rel',
  mouseWheel: 'mouse-wheel',

  wait: 'wait',
  randomNumber: 'random',
  isKeyPressed: 'search',
  isMouseButtonPressed: 'search',
  getMouseX: 'search',
  getMouseY: 'search',
  getWindowBase: 'search',
  getPixelColor: 'search',
  getRelativePixelColor: 'search',
  getRegionImage: 'search',
  getRelativeRegionImage: 'search',
  ocrText: 'search',
  ocrRelativeText: 'search',
  findImageLocation: 'search',
  findRelativeImageLocation: 'search',
  getCapsLock: 'search',
  getNumLock: 'search',
  isScriptExists: 'search',
  isProgramRunning: 'search',
  launchProgram: 'play',
  setCaseSensitive: 'sliders',

  setKeyDelay: 'sliders',
  setInputStringInterval: 'sliders',
  setMouseButtonDelay: 'sliders',
  setMouseMovementDelay: 'sliders',
  setMouseMovementSpeed: 'sliders',
  setMouseMovementMode: 'sliders',
  setMouseOvershoot: 'sliders',
  setBaseCoord: 'sliders',
  setMouseJitter: 'sliders',
  setRandomLongRest: 'sliders',

  if: 'if',
  ifElse: 'if',
  switch: 'if',
  while: 'while',
  for: 'while',
  break: 'break',
  continue: 'continue',
  return: 'return',
  comment: 'comment',
  setVariable: 'variable',
  setParam: 'variable',
  callScript: 'code',
  showInfo: 'info',
  showConfirm: 'dialog-confirm',
  showInput: 'dialog-input',
}

const COMMAND_GROUP_ICONS = {
  keyboard: 'keyboard',
  mouse: 'mouse',
  image: 'eye',
  other: 'other',
  program: 'code',
}

export function commandIconName(type) {
  return COMMAND_ICONS[type] || 'code'
}

export function commandGroupIconName(groupKey) {
  return COMMAND_GROUP_ICONS[groupKey] || 'other'
}
