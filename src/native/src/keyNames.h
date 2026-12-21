#pragma once

#include <algorithm>
#include <cctype>
#include <string>

// EasyKM 对外统一的键名映射。两个后端共用，避免“同一个键名在不同后端语义不同”。
// 注意：大小写开关只影响 inputstring 的字符输出，不影响键名解析，因此这里始终
// 把键名按小写比较（"A" 与 "a" 都表示同一个 A 键）。
inline int keyNameToVk(const std::string& key) {
    std::string k = key;
    std::transform(k.begin(), k.end(), k.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });

    if (k.size() == 1) {
        const char c = k[0];
        if (c >= 'a' && c <= 'z') return 'A' + (c - 'a');
        if (c >= '0' && c <= '9') return '0' + (c - '0');
    }

    if (k.rfind("f", 0) == 0 && k.size() >= 2 && k.size() <= 3) {
        const std::string digits = k.substr(1);
        bool numeric = true;
        for (char ch : digits) {
            if (!std::isdigit(static_cast<unsigned char>(ch))) { numeric = false; break; }
        }
        if (numeric) {
            const int n = std::stoi(digits);
            if (n >= 1 && n <= 12) return VK_F1 + (n - 1);
        }
    }

    if (k == "ctrl" || k == "control" || k == "lctrl") return VK_CONTROL;
    if (k == "rctrl") return VK_RCONTROL;
    if (k == "shift" || k == "lshift") return VK_SHIFT;
    if (k == "rshift") return VK_RSHIFT;
    if (k == "alt" || k == "lalt") return VK_MENU;
    if (k == "ralt") return VK_RMENU;
    if (k == "enter" || k == "return") return VK_RETURN;
    if (k == "tab") return VK_TAB;
    if (k == "space" || k == " ") return VK_SPACE;
    if (k == "esc" || k == "escape") return VK_ESCAPE;
    if (k == "backspace") return VK_BACK;
    if (k == "delete" || k == "del") return VK_DELETE;
    if (k == "insert") return VK_INSERT;
    if (k == "home") return VK_HOME;
    if (k == "end") return VK_END;
    if (k == "pageup") return VK_PRIOR;
    if (k == "pagedown") return VK_NEXT;
    if (k == "up") return VK_UP;
    if (k == "down") return VK_DOWN;
    if (k == "left") return VK_LEFT;
    if (k == "right") return VK_RIGHT;
    if (k == "capslock") return VK_CAPITAL;
    if (k == "numlock") return VK_NUMLOCK;
    if (k == "win" || k == "lwin") return VK_LWIN;
    if (k == "rwin") return VK_RWIN;
    if (k == "plus") return VK_OEM_PLUS;
    if (k == "minus") return VK_OEM_MINUS;
    if (k == "dot" || k == ".") return VK_OEM_PERIOD;
    if (k == "comma" || k == ",") return VK_OEM_COMMA;
    return -1;
}
