#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include "backend.h"

#include <algorithm>
#include <cctype>
#include <string>

// Win32(SendInput) 后端：在没有专用硬件时提供等价的键鼠控制。
// 参数类命令用 Sleep / 步长缩放做近似模拟，无法与硬件行为完全一致。
class Win32Backend final : public Backend {
public:
    const char* name() const override { return "win32"; }

    // ── 键盘操作 ──────────────────────────────────────────
    int presskeybyname(const std::string& key) override {
        const int vk = nameToVk(key);
        if (vk < 0) return 0;
        sleepMs(keyDelay_);
        sendKey(vk, false);
        return 1;
    }

    int presskeybyvalue(int key) override {
        sleepMs(keyDelay_);
        sendKey(key, false);
        return 1;
    }

    int releasekeybyname(const std::string& key) override {
        const int vk = nameToVk(key);
        if (vk < 0) return 0;
        sendKey(vk, true);
        return 1;
    }

    int releasekeybyvalue(int key) override {
        sendKey(key, true);
        return 1;
    }

    int pressandreleasekeybyname(const std::string& key) override {
        const int vk = nameToVk(key);
        if (vk < 0) return 0;
        sleepMs(keyDelay_);
        sendKey(vk, false);
        sleepMs(keyDelay_);
        sendKey(vk, true);
        return 2;  // gbil convention
    }

    int pressandreleasekeybyvalue(int key) override {
        sleepMs(keyDelay_);
        sendKey(key, false);
        sleepMs(keyDelay_);
        sendKey(key, true);
        return 2;  // gbil convention
    }

    int iskeypressedbyname(const std::string& key) override {
        const int vk = nameToVk(key);
        if (vk < 0) return 0;
        return (GetAsyncKeyState(vk) & 0x8000) ? 1 : 0;
    }

    int iskeypressedbyvalue(int key) override {
        return (GetAsyncKeyState(key) & 0x8000) ? 1 : 0;
    }

    int releaseallkey() override {
        for (int vk = 8; vk <= 255; ++vk) {
            if (GetAsyncKeyState(vk) & 0x8000) sendKey(vk, true);
        }
        return 1;
    }

    int inputstring(const std::string& str) override {
        for (unsigned char ch : str) {
            // gbil: cs=1 preserves case; cs=0 makes letters follow caps state (lowercase when off).
            if (!caseSensitive_ && ch >= 'A' && ch <= 'Z') {
                ch = static_cast<unsigned char>(ch - 'A' + 'a');
            }
            sendUnicode(static_cast<WORD>(ch), false);
            sendUnicode(static_cast<WORD>(ch), true);
            if (stringInterval_ > 0) Sleep(stringInterval_);
        }
        // gbil returns twice the number of input operations for ASCII strings.
        return static_cast<int>(str.size() * 2);
    }

    int getcapslock() override { return (GetKeyState(VK_CAPITAL) & 0x0001) ? 1 : 0; }
    int getnumlock() override  { return (GetKeyState(VK_NUMLOCK) & 0x0001) ? 1 : 0; }

    // ── 键盘参数 ──────────────────────────────────────────
    int setcasesensitive(int cs) override { caseSensitive_ = (cs != 0); return 1; }
    int setpresskeydelay(int mind, int maxd) override {
        keyDelay_ = avg(mind, maxd);
        return 1;
    }
    int setinputstringintervaltime(int mind, int maxd) override {
        stringInterval_ = avg(mind, maxd);
        return 1;
    }

    // ── 鼠标操作 ──────────────────────────────────────────
    int pressmousebutton(int mbtn) override {
        const DWORD flag = buttonDownFlag(mbtn);
        if (flag == 0) return 0;
        sleepMs(mouseDelay_);
        sendMouse(flag, 0, 0, 0);
        return 1;
    }

    int releasemousebutton(int mbtn) override {
        const DWORD flag = buttonUpFlag(mbtn);
        if (flag == 0) return 0;
        sendMouse(flag, 0, 0, 0);
        return 1;
    }

    int pressandreleasemousebutton(int mbtn) override {
        const DWORD down = buttonDownFlag(mbtn);
        const DWORD up = buttonUpFlag(mbtn);
        if (down == 0 || up == 0) return 0;
        sleepMs(mouseDelay_);
        sendMouse(down, 0, 0, 0);
        sleepMs(mouseDelay_);
        sendMouse(up, 0, 0, 0);
        return 2;  // gbil convention
    }

    int ismousebuttonpressed(int mbtn) override {
        int vk = 0;
        if (mbtn == 1) vk = VK_LBUTTON;
        else if (mbtn == 2) vk = VK_RBUTTON;
        else if (mbtn == 3) vk = VK_MBUTTON;
        else return 0;
        return (GetAsyncKeyState(vk) & 0x8000) ? 1 : 0;
    }

    int releaseallmousebutton() override {
        sendMouse(MOUSEEVENTF_LEFTUP | MOUSEEVENTF_RIGHTUP | MOUSEEVENTF_MIDDLEUP, 0, 0, 0);
        return 1;
    }

    int movemouserelative(int x, int y) override {
        // gbil 文档：相对移动是瞬间移动，速度等级只作用于绝对定位的轨迹。
        POINT p;
        if (!GetCursorPos(&p)) return 0;
        sleepMs(moveDelay_);
        return SetCursorPos(p.x + x, p.y + y) ? 1 : 0;
    }

    int movemouseto(int x, int y) override {
        POINT p;
        if (!GetCursorPos(&p)) return 0;
        // gbil 的返回值是轨迹中的相对移动次数，这里按距离和速度等级近似。
        int dx = x - p.x;
        int dy = y - p.y;
        if (dx < 0) dx = -dx;
        if (dy < 0) dy = -dy;
        const int dist = (dx > dy) ? dx : dy;
        int steps = 1;
        if (dist > 0) {
            int base = (dist + 15) / 16;
            if (base < 6) base = 6;
            steps = base * 7 / speedLevel_;
            if (steps < 1) steps = 1;
        }
        for (int i = 1; i <= steps; ++i) {
            sleepMs(moveDelay_);
            const int cx = p.x + static_cast<int>((x - p.x) * i / steps);
            const int cy = p.y + static_cast<int>((y - p.y) * i / steps);
            if (!SetCursorPos(cx, cy)) return 0;
        }
        return steps;
    }

    int getmousex() override {
        POINT p;
        if (!GetCursorPos(&p)) return 0;
        return p.x;
    }

    int getmousey() override {
        POINT p;
        if (!GetCursorPos(&p)) return 0;
        return p.y;
    }

    int setmouseposition(int x, int y) override { return movemouseto(x, y); }

    int movemousewheel(int z) override {
        sendMouse(MOUSEEVENTF_WHEEL, 0, 0, static_cast<DWORD>(z * WHEEL_DELTA));
        return 1;
    }

    // ── 鼠标参数 ──────────────────────────────────────────
    int setpressmousebuttondelay(int mind, int maxd) override {
        mouseDelay_ = avg(mind, maxd);
        return 1;
    }
    int setmousemovementdelay(int mind, int maxd) override {
        moveDelay_ = avg(mind, maxd);
        return 1;
    }
    int setmousemovementspeed(int speedvalue) override {
        // gbil 文档：speedvalue 1-10，默认 7，其他值无效。
        if (speedvalue < 1 || speedvalue > 10) return 0;
        speedLevel_ = speedvalue;
        return 1;
    }

private:
    static int avg(int mind, int maxd) {
        if (mind < 0) mind = 0;
        if (maxd < mind) maxd = mind;
        return (mind + maxd) / 2;
    }

    static void sleepMs(int ms) {
        if (ms > 0) Sleep(static_cast<DWORD>(ms));
    }

    static void sendKey(int vk, bool up) {
        INPUT in{};
        in.type = INPUT_KEYBOARD;
        in.ki.wVk = static_cast<WORD>(vk);
        in.ki.dwFlags = (up ? KEYEVENTF_KEYUP : 0) | (isExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0);
        SendInput(1, &in, sizeof(INPUT));
    }

    static void sendUnicode(WORD ch, bool up) {
        INPUT in{};
        in.type = INPUT_KEYBOARD;
        in.ki.wVk = 0;
        in.ki.wScan = ch;
        in.ki.dwFlags = KEYEVENTF_UNICODE | (up ? KEYEVENTF_KEYUP : 0);
        SendInput(1, &in, sizeof(INPUT));
    }

    static void sendMouse(DWORD flags, LONG dx, LONG dy, DWORD data) {
        INPUT in{};
        in.type = INPUT_MOUSE;
        in.mi.dwFlags = flags;
        in.mi.dx = dx;
        in.mi.dy = dy;
        in.mi.mouseData = data;
        SendInput(1, &in, sizeof(INPUT));
    }

    static bool isExtended(int vk) {
        switch (vk) {
        case VK_UP: case VK_DOWN: case VK_LEFT: case VK_RIGHT:
        case VK_HOME: case VK_END: case VK_PRIOR: case VK_NEXT:
        case VK_INSERT: case VK_DELETE:
        case VK_LWIN: case VK_RWIN:
        case VK_NUMLOCK: case VK_DIVIDE: case VK_RCONTROL: case VK_RMENU:
            return true;
        default:
            return false;
        }
    }

    static DWORD buttonDownFlag(int mbtn) {
        if (mbtn == 1) return MOUSEEVENTF_LEFTDOWN;
        if (mbtn == 2) return MOUSEEVENTF_RIGHTDOWN;
        if (mbtn == 3) return MOUSEEVENTF_MIDDLEDOWN;
        return 0;
    }

    static DWORD buttonUpFlag(int mbtn) {
        if (mbtn == 1) return MOUSEEVENTF_LEFTUP;
        if (mbtn == 2) return MOUSEEVENTF_RIGHTUP;
        if (mbtn == 3) return MOUSEEVENTF_MIDDLEUP;
        return 0;
    }

    int nameToVk(const std::string& key) {
        std::string k = key;
        if (!caseSensitive_) {
            std::transform(k.begin(), k.end(), k.begin(),
                           [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        }

        if (k.size() == 1) {
            const char c = k[0];
            if (c >= 'a' && c <= 'z') return 'A' + (c - 'a');
            if (c >= '0' && c <= '9') return '0' + (c - '0');
        }

        if (k.rfind("f", 0) == 0 && k.size() <= 3) {
            const int n = std::stoi(k.substr(1));
            if (n >= 1 && n <= 12) return VK_F1 + (n - 1);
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

    bool caseSensitive_ = false;
    int keyDelay_ = 0;
    int stringInterval_ = 0;
    int mouseDelay_ = 0;
    int moveDelay_ = 0;
    int speedLevel_ = 7;
};

Backend* createWin32Backend() { return new Win32Backend(); }
