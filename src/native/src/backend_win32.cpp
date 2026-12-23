#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include "backend.h"
#include "cancellation.h"
#include "keyNames.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <random>
#include <string>

#ifndef CREATE_WAITABLE_TIMER_HIGH_RESOLUTION
#define CREATE_WAITABLE_TIMER_HIGH_RESOLUTION 0x00000002
#endif

// Win32(SendInput) 后端：在没有专用硬件时提供等价的键鼠控制。
// 参数类命令用 Sleep / 步长缩放做近似模拟，无法与硬件行为完全一致。
class Win32Backend final : public Backend {
public:
    const char* name() const override { return "win32"; }

    // ── 键盘操作 ──────────────────────────────────────────
    int presskeybyname(const std::string& key) override {
        const int vk = keyNameToVk(key);
        if (vk < 0) return 0;
        sendKey(vk, false);
        return 1;
    }

    int presskeybyvalue(int key) override {
        sendKey(key, false);
        return 1;
    }

    int releasekeybyname(const std::string& key) override {
        const int vk = keyNameToVk(key);
        if (vk < 0) return 0;
        sendKey(vk, true);
        return 1;
    }

    int releasekeybyvalue(int key) override {
        sendKey(key, true);
        return 1;
    }

    int pressandreleasekeybyname(const std::string& key) override {
        const int vk = keyNameToVk(key);
        if (vk < 0) return 0;
        return pressAndReleaseKey(vk);
    }

    int pressandreleasekeybyvalue(int key) override {
        return pressAndReleaseKey(key);
    }

    int iskeypressedbyname(const std::string& key) override {
        const int vk = keyNameToVk(key);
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
            if (cancellation::isCurrentCancelled()) return 0;
            // gbil: cs=1 preserves case; cs=0 makes letters follow caps state (lowercase when off).
            if (!caseSensitive_ && ch >= 'A' && ch <= 'Z') {
                ch = static_cast<unsigned char>(ch - 'A' + 'a');
            }
            sendUnicode(static_cast<WORD>(ch), false);
            if (cancellation::waitMs(randomPressKeyDelay())) {
                sendUnicode(static_cast<WORD>(ch), true);
                return 0;
            }
            sendUnicode(static_cast<WORD>(ch), true);
            if (cancellation::waitMs(randomStringInterval())) return 0;
        }
        // gbil returns twice the number of input operations for ASCII strings.
        return static_cast<int>(str.size() * 2);
    }

    int getcapslock() override { return (GetKeyState(VK_CAPITAL) & 0x0001) ? 1 : 0; }
    int getnumlock() override  { return (GetKeyState(VK_NUMLOCK) & 0x0001) ? 1 : 0; }

    // ── 键盘参数 ──────────────────────────────────────────
    int setcasesensitive(int cs) override { caseSensitive_ = (cs != 0); return 1; }
    int setpresskeydelay(int mind, int maxd) override {
        // gbil: 仅存区间，按下-释放间隔每次在该区间内随机取值。
        if (mind < 0 || maxd < mind) return 0;
        keyDelayMin_ = mind;
        keyDelayMax_ = maxd;
        return 1;
    }
    int setinputstringintervaltime(int mind, int maxd) override {
        if (mind < 0 || maxd < mind) return 0;
        stringIntervalMin_ = mind;
        stringIntervalMax_ = maxd;
        return 1;
    }

    // ── 鼠标操作 ──────────────────────────────────────────
    int pressmousebutton(int mbtn) override {
        const DWORD flag = buttonDownFlag(mbtn);
        if (flag == 0) return 0;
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
        sendMouse(down, 0, 0, 0);
        if (cancellation::waitMs(randomPressMouseDelay())) {
            sendMouse(up, 0, 0, 0);
            return 0;
        }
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
        // 与 gbil 一致：相对移动立即生效，不使用绝对轨迹的移动延迟。
        moveCursorTo(p.x + x, p.y + y);
        return 1;
    }

    int movemouseto(int x, int y) override {
        POINT p;
        if (!GetCursorPos(&p)) return 0;

        const int sx = p.x;
        const int sy = p.y;
        const int dx = x - sx;
        const int dy = y - sy;
        const int adx = absInt(dx);
        const int ady = absInt(dy);
        const int major = std::max(adx, ady);
        if (major == 0) return 1;

        // 下面三套步数/轨迹公式来自对 gbild64.dll (SDK 3.0) 的 UPX 解包反汇编：
        // movemouseto 按 setmousemovementmode 的全局变量分发到三个完全不同的实现，
        // 底层相对移动每层限幅 ±127。speed 只在 mode1 生效，mode2/3 完全不读取。
        int steps = 1;
        if (movementMode_ == 3) {
            // 模式3：步数 = ceil(最长轴 / 127)，每步最多走 127px。
            steps = (major + 126) / 127;
        } else if (movementMode_ == 2) {
            // 模式2：步数 = ceil(最长轴 / 19.2)，再按档位抬高最少步数。
            steps = static_cast<int>(std::ceil(major / 19.2));
            if (steps < 10) steps = 10;
            else if (steps < 20) steps = 25;
            else if (steps < 30) steps = 30;
            else if (steps < 40) steps = 45;
        } else {
            // 模式1：先看最长轴分档得到「单步位移」，超过 127 时逐步增大除数压回限幅，
            // 再乘 speed/10（最长轴为横轴时 speed 1-10 有效，纵轴主导时仅 1-5 有效）。
            int stride = major > 200 ? major / 20 : (major > 20 ? major / 5 : (major > 2 ? major / 2 : 1));
            int divisor = 20;
            while (stride > 127) {
                ++divisor;
                stride = major / divisor;
            }
            stride = std::max(1, stride);
            if (stride > 2 && speedLevel_ >= 1 && speedLevel_ <= (adx >= ady ? 10 : 5)) {
                stride = static_cast<int>(stride * speedLevel_ * 0.1);
            }
            stride = std::max(1, stride);
            steps = std::max(1, (major + stride - 1) / stride);
        }

        // 模式2 的控制点来自 DLL 里的 rand() 采样：在起点与终点围成的矩形内随机取一点，
        // 再做二次贝塞尔插值（de Casteljau 两层，每层向零截断，与 DLL 的 cvttsd2si 一致）。
        // 其它模式按线性插值。
        const int ctrlX = (movementMode_ == 2)
            ? randomInRange(std::min(sx, x), std::max(sx, x)) : 0;
        const int ctrlY = (movementMode_ == 2)
            ? randomInRange(std::min(sy, y), std::max(sy, y)) : 0;

        // 每步固有耗时（微秒）：Surface 实测 gbil 每步耗时随步幅变化，
        // mode1 4px≈3.4ms、28px≈5.1ms；mode2 约 11ms/步；mode3 约 16ms/步。
        const int stepSpan = std::max(1, (major + steps - 1) / steps);
        const int stepWaitUs = movementMode_ == 1
            ? 2717 + stepSpan * 71
            : (movementMode_ == 2 ? 10000 : 16000);

        long long cx = sx;
        long long cy = sy;
        // DLL 的 mode2 循环从 i=0 到 steps（含首尾，共 steps+1 个采样点），i=0 是起点本身；
        // 其它模式从 i=1 到 steps。
        const int startI = (movementMode_ == 2) ? 0 : 1;
        for (int i = startI; i <= steps; ++i) {
            // 停止脚本时立即中断：停在当前位置，不再继续走到目标。
            if (cancellation::isCurrentCancelled()) return 0;
            const double t = static_cast<double>(i) / steps;
            const double u = 1.0 - t;
            long long tx, ty;
            if (movementMode_ == 2) {
                // 与 DLL 反汇编一致：三点二次贝塞尔，de Casteljau 两层，每层向零截断。
                const int q0x = static_cast<int>(sx * u + ctrlX * t);
                const int q0y = static_cast<int>(sy * u + ctrlY * t);
                const int q1x = static_cast<int>(ctrlX * u + x * t);
                const int q1y = static_cast<int>(ctrlY * u + y * t);
                tx = static_cast<int>(q0x * u + q1x * t);
                ty = static_cast<int>(q0y * u + q1y * t);
            } else {
                tx = sx + static_cast<long long>(std::lround(static_cast<double>(dx) * i / steps));
                ty = sy + static_cast<long long>(std::lround(static_cast<double>(dy) * i / steps));
            }
            // 与 DLL 底层一致：单次相对位移按轴限幅 ±127，靠多步累计到目标。
            const long long nx = std::clamp(tx - cx, -127LL, 127LL);
            const long long ny = std::clamp(ty - cy, -127LL, 127LL);
            cx += nx;
            cy += ny;
            moveCursorTo(static_cast<int>(cx), static_cast<int>(cy));
            // gbil 每步有 HID 上报的固有耗时，Win32 的 SetCursorPos 是瞬时的；
            // 用「高精度等待（固有耗时）+ 普通 Sleep（setmousemovementdelay 随机延时）」
            // 模拟，使两后端在相同设置下执行时间接近（脚本节奏与硬件一致）。
            // 固有耗时不能走普通 Sleep：在时钟粒度 15.6ms 的机器上会被放大 3 倍。
            preciseSleepUs(stepWaitUs);
            if (cancellation::waitMs(randomMoveDelay())) return 0;
        }
        // 限幅与取整可能留下 1px 误差，最后精确落到目标。
        if (!SetCursorPos(x, y)) return 0;
        // gbil 收尾会等待 HID 上报稳定并闭环校正，Win32 补一段收尾耗时对齐节奏。
        preciseSleepUs(tailOverheadMs() * 1000);
        return 1;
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

    int setmouseposition(int x, int y) override {
        // gbil 文档：单接口设备 setmouseposition 效果等同 movemouseto。
        // Win32 后端模拟单接口绝对定位，因此继续共用轨迹实现。
        return movemouseto(x, y);
    }

    int movemousewheel(int z) override {
        sendMouse(MOUSEEVENTF_WHEEL, 0, 0, static_cast<DWORD>(z * WHEEL_DELTA));
        return 1;
    }

    // ── 鼠标参数 ──────────────────────────────────────────
    int setpressmousebuttondelay(int mind, int maxd) override {
        if (mind < 0 || maxd < mind) return 0;
        mouseDelayMin_ = mind;
        mouseDelayMax_ = maxd;
        return 1;
    }
    int setmousemovementdelay(int mind, int maxd) override {
        // SDK 文档：两次移动之间的随机延时，默认 4~8ms，无记忆。
        if (mind < 0 || maxd < mind) return 0;
        moveDelayMin_ = mind;
        moveDelayMax_ = maxd;
        return 1;
    }
    int setmousemovementspeed(int speedvalue) override {
        // SDK 文档：speedvalue 1-10，默认 7，其他值无效；
        // 通过调节移动次数与时间模拟人工，主要针对直线模式。
        if (speedvalue < 1 || speedvalue > 10) return 0;
        speedLevel_ = speedvalue;
        return 1;
    }
    int setmousemovementmode(int mode) override {
        // gbil 文档：mode 1-3，其他值无效。1 直线、2 贝塞尔曲线、3 极速。
        if (mode < 1 || mode > 3) return 0;
        movementMode_ = mode;
        return 1;
    }

private:
    static int absInt(int v) { return v < 0 ? -v : v; }

    // 用 SendInput 绝对移动，确保真实产生鼠标移动事件（WM_MOUSEMOVE / PointerMoved）。
    // 仅用 SetCursorPos 虽然能改变 GetCursorPos 读数，但不会产生输入事件，画图等
    // 应用在按住鼠标时收不到中间轨迹，只会看到起点到终点的一条直线。
    static void moveCursorTo(int x, int y) {
        const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        const int vw = std::max(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
        const int vh = std::max(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));
        INPUT in{};
        in.type = INPUT_MOUSE;
        in.mi.dx = static_cast<LONG>(std::lround(static_cast<double>(x - vx) * 65535.0 / std::max(1, vw - 1)));
        in.mi.dy = static_cast<LONG>(std::lround(static_cast<double>(y - vy) * 65535.0 / std::max(1, vh - 1)));
        in.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        if (SendInput(1, &in, sizeof(INPUT)) == 0) {
            // 发送失败（例如桌面被锁定）时退回直接定位，至少保证光标位置。
            SetCursorPos(x, y);
        }
    }

    // 按下-抬起类输入：等待期间可被取消；取消时确保抬起按键，避免按键卡住。
    int pressAndReleaseKey(int vk) {
        sendKey(vk, false);
        if (cancellation::waitMs(randomPressKeyDelay())) {
            sendKey(vk, true);
            return 0;
        }
        sendKey(vk, true);
        return 2;  // gbil convention
    }

    // 模拟 gbil 每步的 HID 固有耗时。普通 Sleep(3~5ms) 在默认时钟粒度
    // （15.6ms）的机器上会被放大到约 16ms（Surface 实测慢约 3 倍），这里改用
    // 高精度可等待定时器，保证每步耗时与 gbil 硬件上报的实际耗时一致。
    static void preciseSleepUs(int us) {
        if (us <= 0) return;
        static HANDLE timer = CreateWaitableTimerExW(
            nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
        if (timer) {
            LARGE_INTEGER due;
            due.QuadPart = -static_cast<LONGLONG>(us) * 10LL;
            if (SetWaitableTimer(timer, &due, 0, nullptr, nullptr, FALSE)) {
                WaitForSingleObject(timer, static_cast<DWORD>(us / 1000) + 100);
                return;
            }
        }
        Sleep(static_cast<DWORD>((us + 999) / 1000));
    }
    static void preciseSleepMs(int ms) { preciseSleepUs(ms * 1000); }

    // DLL 反汇编口径：mind + rand() % (maxd - mind)，上界取不到；
    // maxd == mind 时直接取该固定值。用于步间延时和模式2 的随机控制点。
    static int randomInRange(int minv, int maxv) {
        if (maxv <= minv) return minv;
        static thread_local std::mt19937 rng{ std::random_device{}() };
        return minv + static_cast<int>(rng() % static_cast<unsigned>(maxv - minv));
    }

    // gbil 收尾有固定开销（闭环校正/上报稳定），Surface 实测约 8ms；
    // 每步固有耗时按步幅在 movemouseto 内计算（stepWaitUs）。
    int tailOverheadMs() const {
        return 8;
    }

    int randomMoveDelay() const {
        return randomInRange(moveDelayMin_, moveDelayMax_);
    }
    int randomPressKeyDelay() const {
        return randomInRange(keyDelayMin_, keyDelayMax_);
    }
    int randomStringInterval() const {
        return randomInRange(stringIntervalMin_, stringIntervalMax_);
    }
    int randomPressMouseDelay() const {
        return randomInRange(mouseDelayMin_, mouseDelayMax_);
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

    bool caseSensitive_ = false;
    // SDK 文档默认值：按键延迟 30~100ms、输入字符串间隔 60~200ms、鼠标按键延迟 30~100ms。
    int keyDelayMin_ = 30;   // presskeydelay: 按下-释放间隔随机区间
    int keyDelayMax_ = 100;
    int stringIntervalMin_ = 60;  // inputstringintervaltime: 字符间随机区间
    int stringIntervalMax_ = 200;
    int mouseDelayMin_ = 30;  // pressmousebuttondelay: 按下-释放间隔随机区间
    int mouseDelayMax_ = 100;
    int moveDelayMin_ = 4;  // SDK 默认随机延时区间 4~8ms
    int moveDelayMax_ = 8;
    int speedLevel_ = 7;
    int movementMode_ = 1;  // 1 直线、2 贝塞尔曲线、3 极速；与 gbil 默认一致
};

Backend* createWin32Backend() { return new Win32Backend(); }
