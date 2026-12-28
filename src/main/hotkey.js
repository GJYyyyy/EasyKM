// 全局快捷键的解析、规范化与键码换算。
// 规则：主键支持 F1–F12、A–Z、0–9；可用 Ctrl/Alt/Shift 叠加（最多三个修饰键）。
// 为兼容旧配置，单个 F1–F12 仍可作为快捷键；字母/数字主键必须至少带一个修饰键，
// 避免单独字母/数字作为全局热键拦截所有应用的正常输入。不支持 Win 键，减少系统占用冲突。
const HOTKEY_MODIFIERS = ['Ctrl', 'Alt', 'Shift'];
const FUNCTION_KEYS = Array.from({ length: 12 }, (_, i) => `F${i + 1}`);
const LETTER_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const DIGIT_KEYS = '0123456789'.split('');
const HOTKEY_KEYS = [...FUNCTION_KEYS, ...LETTER_KEYS, ...DIGIT_KEYS];
const HOTKEY_HELP = '单个 F1–F12，或 Ctrl/Alt/Shift 与 F1–F12、A–Z、0–9 的组合（如 Ctrl+Alt+F7）';

const MODIFIER_ALIASES = {
    ctrl: 'Ctrl',
    control: 'Ctrl',
    ctl: 'Ctrl',
    alt: 'Alt',
    option: 'Alt',
    shift: 'Shift',
};

// 归一化后的通用虚拟键码，与录制事件里的修饰键 VK 一致（Shift=16、Ctrl=17、Alt=18）。
const MODIFIER_VKS = { Ctrl: 17, Alt: 18, Shift: 16 };

function normalizeKeyToken(token) {
    if (typeof token !== 'string') return null;
    const upper = token.trim().toUpperCase();
    if (/^F(?:[1-9]|1[0-2])$/.test(upper)) return upper;
    if (/^[A-Z]$/.test(upper)) return upper;
    if (/^[0-9]$/.test(upper)) return upper;
    return null;
}

function normalizeModifierToken(token) {
    if (typeof token !== 'string') return null;
    return MODIFIER_ALIASES[token.trim().toLowerCase()] || null;
}

function keyToVk(key) {
    if (/^F(?:[1-9]|1[0-2])$/.test(key)) return 111 + Number(key.slice(1));
    if (/^[A-Z]$/.test(key) || /^[0-9]$/.test(key)) return key.charCodeAt(0);
    return null;
}

// 解析快捷键文本；非法返回 null。支持大小写与别名（Control/Option），输出规范顺序 Ctrl、Alt、Shift。
function parseHotkey(value) {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (!raw) return null;
    const parts = raw.split('+').map((part) => part.trim());
    if (parts.some((part) => !part)) return null;
    const key = normalizeKeyToken(parts.pop());
    if (!key) return null;

    const modifierSet = new Set();
    for (const part of parts) {
        const modifier = normalizeModifierToken(part);
        if (!modifier) return null;
        modifierSet.add(modifier);
    }
    const modifiers = HOTKEY_MODIFIERS.filter((modifier) => modifierSet.has(modifier));
    // 单 F 键兼容旧配置；无修饰键时不允许字母/数字主键。
    if (!modifiers.length && !FUNCTION_KEYS.includes(key)) return null;
    return {
        modifiers,
        key,
        text: [...modifiers, key].join('+'),
        vk: keyToVk(key),
        modifierVks: modifiers.map((modifier) => MODIFIER_VKS[modifier]),
    };
}

function normalizeHotkey(value) {
    const parsed = parseHotkey(value);
    return parsed ? parsed.text : null;
}

module.exports = {
    HOTKEY_MODIFIERS,
    FUNCTION_KEYS,
    LETTER_KEYS,
    DIGIT_KEYS,
    HOTKEY_KEYS,
    HOTKEY_HELP,
    MODIFIER_VKS,
    parseHotkey,
    normalizeHotkey,
    keyToVk,
};
