// Windows 虚拟键码（VK code）→ 显示名。
// 捕获得到的 keyCode 就是 VK code，可直接传给 baseScript 的 byValue 按键命令。

export const VK_NAMES = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter',
  16: 'Shift', 17: 'Ctrl', 18: 'Alt',
  160: '左Shift', 161: '右Shift', 162: '左Ctrl', 163: '右Ctrl', 164: '左Alt', 165: '右Alt',
  19: 'Pause', 20: 'CapsLock', 27: 'Esc', 32: 'Space',
  33: 'PgUp', 34: 'PgDn', 35: 'End', 36: 'Home',
  37: '←', 38: '↑', 39: '→', 40: '↓',
  44: 'PrintScreen', 45: 'Insert', 46: 'Delete',
  91: 'Win', 92: 'Win', 93: 'Menu',
  144: 'NumLock', 145: 'ScrollLock',
  186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`',
  219: '[', 220: '\\', 221: ']', 222: "'",
}

for (let i = 48; i <= 57; i++) VK_NAMES[i] = String.fromCharCode(i)
for (let i = 65; i <= 90; i++) VK_NAMES[i] = String.fromCharCode(i)
for (let i = 96; i <= 105; i++) VK_NAMES[i] = `Num${i - 96}`
for (let i = 112; i <= 123; i++) VK_NAMES[i] = `F${i - 111}`

export function vkDisplayName(key) {
  if (typeof key === 'number') return VK_NAMES[key] || `VK ${key}`
  return key
}
