#include "backend.h"
#include "cancellation.h"
#include "gbil_api.h"
#include "keyNames.h"

#include <algorithm>
#include <cmath>

namespace {

// Windows 10 1709 起，系统会按显示器缩放比例放大相对鼠标输入（例：200% 时
// 硬件每上报 1 个计数，光标移动 2 个物理像素）。gbil SDK 的绝对定位是
// “读取当前坐标 → 计算差值 → 连续发送相对计数”的开环实现，默认 1 计数 = 1 像素；
// native 改为 Per-Monitor V2 后 GetCursorPos 返回物理像素，差值也随之翻倍，
// 于是相对计数被再次按缩放比例放大而严重过冲（可能冲到屏幕边缘 0,0/负坐标）。
// 这里把发给 gbil 的目标换算回“计数坐标”，并在结束后按物理坐标闭环修正。
using GetDpiForMonitorFn = HRESULT (WINAPI*)(HMONITOR, int, UINT*, UINT*);

constexpr int kMdtEffectiveDpi = 0;

// 两套鼠标键编号不同：
// - EasyKM 对外 API（与 Win32 后端、录制钩子一致）：1=左键，2=右键，3=中键；
// - gbil SDK 原生编号：1=左键，2=中键，3=右键（4/5 为侧键，SDK 无滚轮按键）。
// 历史 bug：右键命令直接把 2 透传给 gbil，实际触发的是中键，表现为右键无效。
// 这里只在 gbil 后端入口换算，上层脚本与脚本文件保持不变。
constexpr int toGbilMouseButton(int mbtn) {
    if (mbtn == 2) return 3; // EasyKM 右键 -> gbil 右键
    if (mbtn == 3) return 2; // EasyKM 中键 -> gbil 中键
    return mbtn;             // 1 左键；4/5 在 dispatch 层已转为滚轮，不会到这里
}
static_assert(toGbilMouseButton(1) == 1, "gbil left mapping");
static_assert(toGbilMouseButton(2) == 3, "gbil right mapping");
static_assert(toGbilMouseButton(3) == 2, "gbil middle mapping");

// gbil SDK 的 byname 键名集合比 Win32 的 nameToVk 窄：有些别名 SDK 不认识，
// 虽然返回 1 却不会产生任何按键。这里把 EasyKM/Win32 的别名先转成 SDK 可识别
// 的等价键名，保证两个后端对同一份脚本产生相同按键。
std::string toGbilKeyName(const std::string& key) {
    if (key == "return") return "enter";
    if (key == "escape") return "esc";
    if (key == "del") return "delete";
    if (key == "control" || key == "lctrl") return "ctrl";
    if (key == "lshift") return "shift";
    if (key == "lalt") return "alt";
    // gbil 只有通用 Win 键，左右 Win 都映射到它；SDK 不支持 RWIN 专用键。
    if (key == "lwin" || key == "rwin") return "win";
    if (key == "plus") return "+";
    if (key == "minus") return "-";
    if (key == "dot") return ".";
    if (key == "comma") return ",";
    return key;
}

// 光标所在显示器的相对输入放大倍率（DPI / 96）。拿不到时按 1.0 处理。
double mouseInputScaleAt(const POINT& p) {
    static GetDpiForMonitorFn getDpiForMonitor = nullptr;
    static bool resolved = false;
    if (!resolved) {
        resolved = true;
        HMODULE shcore = ::LoadLibraryW(L"shcore.dll");
        if (shcore) {
            getDpiForMonitor = reinterpret_cast<GetDpiForMonitorFn>(
                ::GetProcAddress(shcore, "GetDpiForMonitor"));
        }
    }

    if (getDpiForMonitor) {
        HMONITOR monitor = ::MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST);
        UINT dpiX = 96, dpiY = 96;
        if (monitor && SUCCEEDED(getDpiForMonitor(monitor, kMdtEffectiveDpi, &dpiX, &dpiY)) &&
            dpiX >= 96) {
            const double scale = static_cast<double>(dpiX) / 96.0;
            return scale > 1.01 ? scale : 1.0;
        }
    }

    // 兜底：Per-Monitor V2 进程下取主屏/系统 DPI。
    HDC dc = ::GetDC(nullptr);
    if (dc) {
        const int dpi = ::GetDeviceCaps(dc, LOGPIXELSX);
        ::ReleaseDC(nullptr, dc);
        if (dpi >= 96) {
            const double scale = static_cast<double>(dpi) / 96.0;
            return scale > 1.01 ? scale : 1.0;
        }
    }
    return 1.0;
}

// 物理像素差值 → gbil 相对计数（扣除 Windows 的缩放放大）。
// 非零物理位移至少发送 1 个计数，否则会被舍入吞掉。
int toCount(double physicalDelta, double scale) {
    int counts = static_cast<int>(std::lround(physicalDelta / scale));
    if (counts == 0 && physicalDelta != 0.0) {
        counts = physicalDelta > 0.0 ? 1 : -1;
    }
    return std::clamp(counts, -127, 127);
}

// gbil 的相对移动是异步 HID 上报：调用会立刻返回，光标要过几十毫秒才落定。
// 因此闭环修正前必须等光标连续稳定一段时间，不能只 Sleep(2) 就读坐标，
// 否则会在上一批上报还在路上时误判并补发计数，反而把光标带偏。
POINT waitCursorSettled(int stableMs = 50, int timeoutMs = 600) {
    POINT p{};
    if (!::GetCursorPos(&p)) return p;
    const ULONGLONG start = ::GetTickCount64();
    ULONGLONG stableSince = start;
    while (::GetTickCount64() - start < static_cast<ULONGLONG>(timeoutMs)) {
        ::Sleep(5);
        POINT cur{};
        if (!::GetCursorPos(&cur)) break;
        const ULONGLONG now = ::GetTickCount64();
        if (cur.x != p.x || cur.y != p.y) {
            p = cur;
            stableSince = now;
        } else if (now - stableSince >= static_cast<ULONGLONG>(stableMs)) {
            break;
        }
    }
    return p;
}

// gbil 轨迹结束后的闭环收尾：按当前物理坐标与目标的残差补发相对计数，
// 每次补发后等光标稳定再测；跨不同缩放显示器导致的残差也会在目标屏上按
// 目标屏倍率逐步收敛。不同机器的 Windows 指针速度/增强精度/USB 上报损耗
// 都会让开环计数落点偏离（不一定是缩放问题），因此无论倍率是否为 1 都做收尾；
// 剩余误差最后用 SetCursorPos 精确落点，并确认短时间后没有滞后上报把光标带走。
void settleToPhysicalTarget(int targetX, int targetY) {
    for (int i = 0; i < 4; ++i) {
        if (cancellation::isCurrentCancelled()) return;
        const POINT p = waitCursorSettled();
        const int rx = targetX - p.x;
        const int ry = targetY - p.y;
        if (rx == 0 && ry == 0) break;

        const double scale = mouseInputScaleAt(p);
        if (std::abs(rx) < scale && std::abs(ry) < scale) break;
        const int cx = toCount(static_cast<double>(rx), scale);
        const int cy = toCount(static_cast<double>(ry), scale);
        if (cx == 0 && cy == 0) break;
        if (gbilApi().movemouserelative(cx, cy) <= 0) break;
    }

    // 滞后 HID 上报可能在 SetCursorPos 之后才被系统处理，落定后再核验一次。
    for (int i = 0; i < 6; ++i) {
        if (cancellation::isCurrentCancelled()) return;
        POINT p{};
        if (!::GetCursorPos(&p)) break;
        if (p.x == targetX && p.y == targetY) {
            ::Sleep(25);
            POINT q{};
            if (!::GetCursorPos(&q)) break;
            if (q.x == targetX && q.y == targetY) return;
        }
        ::SetCursorPos(targetX, targetY);
        ::Sleep(15);
    }
}

// 将目标坐标钳制在虚拟桌面范围（与 Win32 SetCursorPos 的屏幕边界钳制一致）。
POINT clampToVirtualScreen(int x, int y) {
    const int left = ::GetSystemMetrics(SM_XVIRTUALSCREEN);
    const int top = ::GetSystemMetrics(SM_YVIRTUALSCREEN);
    const int w = ::GetSystemMetrics(SM_CXVIRTUALSCREEN);
    const int h = ::GetSystemMetrics(SM_CYVIRTUALSCREEN);
    if (w <= 0 || h <= 0) return POINT{x, y};
    POINT p{};
    p.x = std::clamp(x, left, left + w - 1);
    p.y = std::clamp(y, top, top + h - 1);
    return p;
}

} // namespace

// 硬件后端：转发到动态加载的 gbil 函数指针表（见 gbil_api.h）。
// 不再直接 include gbil.h，避免对 gbild64.lib 的静态链接。
class GbilBackend final : public Backend {
public:
    const char* name() const override { return "gbil"; }

    // 记录当前移动模式：gbil SDK 的 mode2 在某个轴计数位移为 0（纯水平/纯垂直）时
    // 会在 DLL 内触发整数除零崩溃，movemouseto 需要据此做保护。
    int movementMode_ = 1;

    int presskeybyname(const std::string& key) override          { return gbilApi().presskeybyname(toGbilKeyName(key).c_str()); }
    int presskeybyvalue(int key) override {
        // gbil SDK 不支持右 Win 专用键（VK_RWIN），退回通用 Win 键。
        if (key == VK_RWIN) return presskeybyname("win");
        return gbilApi().presskeybyvalue(key);
    }
    int releasekeybyname(const std::string& key) override        { return gbilApi().releasekeybyname(toGbilKeyName(key).c_str()); }
    int releasekeybyvalue(int key) override {
        if (key == VK_RWIN) return releasekeybyname("win");
        return gbilApi().releasekeybyvalue(key);
    }
    int pressandreleasekeybyname(const std::string& key) override{ return gbilApi().pressandreleasekeybyname(toGbilKeyName(key).c_str()); }
    int pressandreleasekeybyvalue(int key) override {
        if (key == VK_RWIN) return pressandreleasekeybyname("win");
        return gbilApi().pressandreleasekeybyvalue(key);
    }
    // 状态查询统一读 Windows 全局按键状态：gbil SDK 的 iskeypressed* 只反映
    // 硬件自身产生的按键，感知不到 SendInput 或用户真实键盘按下的键，
    // 与 Win32 后端语义不一致。硬件 HID 事件也会更新全局状态，因此这里
    // 既是统一口径，也不会丢失硬件按键。
    int iskeypressedbyname(const std::string& key) override {
        const int vk = keyNameToVk(key);
        return vk >= 0 && (::GetAsyncKeyState(vk) & 0x8000) ? 1 : 0;
    }
    int iskeypressedbyvalue(int key) override                    { return (::GetAsyncKeyState(key) & 0x8000) ? 1 : 0; }
    int releaseallkey() override                                 { return gbilApi().releaseallkey(); }
    int inputstring(const std::string& str) override             { return gbilApi().inputstring(str.c_str()); }
    int getcapslock() override                                   { return gbilApi().getcapslock(); }
    int getnumlock() override                                    { return gbilApi().getnumlock(); }

    int setcasesensitive(int cs) override                        { return gbilApi().setcasesensitive(cs); }
    int setpresskeydelay(int mind, int maxd) override            { return gbilApi().setpresskeydelay(mind, maxd); }
    int setinputstringintervaltime(int mind, int maxd) override  { return gbilApi().setinputstringintervaltime(mind, maxd); }

    int pressmousebutton(int mbtn) override                      { return gbilApi().pressmousebutton(toGbilMouseButton(mbtn)); }
    int releasemousebutton(int mbtn) override                    { return gbilApi().releasemousebutton(toGbilMouseButton(mbtn)); }
    int pressandreleasemousebutton(int mbtn) override            { return gbilApi().pressandreleasemousebutton(toGbilMouseButton(mbtn)); }
    int ismousebuttonpressed(int mbtn) override                  { return gbilApi().ismousebuttonpressed(toGbilMouseButton(mbtn)); }
    int releaseallmousebutton() override                         { return gbilApi().releaseallmousebutton(); }

    int movemouserelative(int x, int y) override {
        if (cancellation::isCurrentCancelled()) return 0;
        // 相对移动按当前显示器缩放折算成计数，避免高缩放下移动距离被系统再放大。
        POINT p{};
        if (!::GetCursorPos(&p)) return gbilApi().movemouserelative(x, y);
        const double scale = mouseInputScaleAt(p);
        int result = 0;
        if (scale <= 1.0) {
            result = gbilApi().movemouserelative(x, y);
        } else {
            const int cx = static_cast<int>(std::lround(static_cast<double>(x) / scale));
            const int cy = static_cast<int>(std::lround(static_cast<double>(y) / scale));
            result = gbilApi().movemouserelative(cx, cy);
        }
        if (result <= 0) return result;

        // 系统开启“提高指针精确度”或指针速度非 1:1 时，会按加速曲线放大相对
        // 计数（实测 Surface 上 +50 计数变成约 +81 像素），导致相对位移不准。
        // 与绝对定位一样，按物理坐标目标 p + (x, y) 闭环收尾，保证结果与
        // Win32 后端一致（Win32 用 SetCursorPos，立即精确落点）。
        if (cancellation::isCurrentCancelled()) return 0;
        const POINT target = clampToVirtualScreen(p.x + x, p.y + y);
        settleToPhysicalTarget(target.x, target.y);
        return result;
    }

    int movemouseto(int x, int y) override {
        if (cancellation::isCurrentCancelled()) return 0;
        POINT p{};
        if (!::GetCursorPos(&p)) return gbilApi().movemouseto(x, y);

        const double scale = mouseInputScaleAt(p);
        // gbil 的绝对定位是开环实现：读取当前位置算差值，再分批发相对计数。
        // 高缩放时把目标换成“计数坐标”，抵消 Windows 按缩放倍率对相对输入的
        // 放大（保留 gbil 的轨迹/速度/延迟逻辑）；100% 缩放下仍按原值转发。
        int tx = scale > 1.0
            ? p.x + static_cast<int>(std::lround(static_cast<double>(x - p.x) / scale))
            : x;
        int ty = scale > 1.0
            ? p.y + static_cast<int>(std::lround(static_cast<double>(y - p.y) / scale))
            : y;
        // gbil SDK mode2 在水平或垂直直线移动（任一轴计数差为 0）时 DLL 内部除零崩溃
        // （实测 0xC0000094）。该轴偏移 1 个计数走一条极接近直线的弧线，随后仍由
        // settleToPhysicalTarget 按原目标坐标精确收尾，避免调用方脚本直接中断。
        if (movementMode_ == 2) {
            const int screenRight = ::GetSystemMetrics(SM_XVIRTUALSCREEN)
                + ::GetSystemMetrics(SM_CXVIRTUALSCREEN) - 1;
            const int screenBottom = ::GetSystemMetrics(SM_YVIRTUALSCREEN)
                + ::GetSystemMetrics(SM_CYVIRTUALSCREEN) - 1;
            if (tx == p.x) tx += (x < screenRight ? 1 : -1);
            if (ty == p.y) ty += (y < screenBottom ? 1 : -1);
        }

        // 注意：硬件后端的 SDK 调用是单次阻塞调用，cancel 只能在其返回后生效，
        // 无法打断 DLL 内部的逐步上报；返回后若已取消则不再做闭环收尾。
        const int result = gbilApi().movemouseto(tx, ty);
        if (result <= 0) return result;
        if (cancellation::isCurrentCancelled()) return 0;

        // 即使 100% 缩放，不同机器的指针速度/增强精度设置或 USB 上报损耗也会让
        // 开环轨迹落点偏离且每次不同，因此统一按物理坐标闭环收尾到精确目标。
        settleToPhysicalTarget(x, y);
        return result;
    }

    int getmousex() override                                     { return gbilApi().getmousex(); }
    int getmousey() override                                     { return gbilApi().getmousey(); }
    int setmouseposition(int x, int y) override {
        if (cancellation::isCurrentCancelled()) return 0;
        // 按 gbil SDK 文档：单接口设备效果等同 movemouseto；多接口设备按被控端
        // 是否支持绝对鼠标，分别采用复位移动或瞬间绝对定位。交给 SDK 自己决定，
        // 不再把本命令改写成本后端的 movemouseto，口径与文档一致。
        const int result = gbilApi().setmouseposition(x, y);
        if (result <= 0) return result;
        if (cancellation::isCurrentCancelled()) return 0;
        // 高 DPI / 指针加速下 SDK 的开环计数可能落点偏离，按物理坐标收尾校正。
        settleToPhysicalTarget(x, y);
        return result;
    }
    int movemousewheel(int z) override                           { return gbilApi().movemousewheel(z); }

    int setpressmousebuttondelay(int mind, int maxd) override    { return gbilApi().setpressmousebuttondelay(mind, maxd); }
    int setmousemovementdelay(int mind, int maxd) override       { return gbilApi().setmousemovementdelay(mind, maxd); }
    int setmousemovementspeed(int speedvalue) override           { return gbilApi().setmousemovementspeed(speedvalue); }
    int setmousemovementmode(int mode) override {
        const int result = gbilApi().setmousemovementmode(mode);
        if (result > 0) movementMode_ = mode;
        return result;
    }
};

Backend* createGbilBackend() { return new GbilBackend(); }
