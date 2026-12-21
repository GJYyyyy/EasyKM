#include "windowControl.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <dwmapi.h>
#include <windows.h>

#include <cstdint>
#include <string>
#include <vector>

namespace windowControl {

namespace {

struct WindowRectInfo {
    RECT rect{};
    bool minimized = false;
    bool maximized = false;
};

std::string wideToUtf8(const std::wstring& text) {
    if (text.empty()) return {};
    const int len = WideCharToMultiByte(
        CP_UTF8, 0, text.c_str(), static_cast<int>(text.size()), nullptr, 0, nullptr, nullptr);
    if (len <= 0) return {};
    std::string out(static_cast<size_t>(len), '\0');
    WideCharToMultiByte(
        CP_UTF8, 0, text.c_str(), static_cast<int>(text.size()), out.data(), len, nullptr, nullptr);
    return out;
}

std::string windowTitle(HWND hwnd) {
    const int length = GetWindowTextLengthW(hwnd);
    if (length <= 0) return {};
    std::wstring buffer(static_cast<size_t>(length) + 1, L'\0');
    const int copied = GetWindowTextW(hwnd, buffer.data(), length + 1);
    if (copied <= 0) return {};
    buffer.resize(static_cast<size_t>(copied));
    return wideToUtf8(buffer);
}

std::string windowClass(HWND hwnd) {
    wchar_t buffer[256] = {};
    const int copied = GetClassNameW(hwnd, buffer, 256);
    if (copied <= 0) return {};
    return wideToUtf8(std::wstring(buffer, static_cast<size_t>(copied)));
}

std::string processName(DWORD pid) {
    if (pid == 0) return {};
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!process) return {};
    std::vector<wchar_t> path(32768, L'\0');
    DWORD size = static_cast<DWORD>(path.size());
    std::string name;
    if (QueryFullProcessImageNameW(process, 0, path.data(), &size) && size > 0) {
        std::wstring full(path.data(), size);
        const size_t slash = full.find_last_of(L"\\/");
        const std::wstring base = slash == std::wstring::npos ? full : full.substr(slash + 1);
        name = wideToUtf8(base);
    }
    CloseHandle(process);
    return name;
}

bool isShellWindowClass(const std::string& name) {
    return name == "Progman" || name == "WorkerW" || name == "Shell_TrayWnd" ||
           name == "Shell_SecondaryTrayWnd";
}

bool queryRect(HWND hwnd, WindowRectInfo& info) {
    info = {};
    info.minimized = IsIconic(hwnd) != FALSE;
    info.maximized = IsZoomed(hwnd) != FALSE;

    if (info.minimized) {
        // 最小化时 GetWindowRect 会给出图标位置等无效值；改用还原位置，仅用于展示基点，
        // 实际截屏前会要求用户恢复窗口。
        WINDOWPLACEMENT placement{};
        placement.length = sizeof(placement);
        if (GetWindowPlacement(hwnd, &placement)) {
            info.rect = placement.rcNormalPosition;
            if (info.rect.right > info.rect.left && info.rect.bottom > info.rect.top) {
                return true;
            }
        }
    }

    // 可见外框：排除 Win10/11 窗口四周不可见的缩放边框，和肉眼左上角一致。
    RECT dwmRect{};
    if (SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &dwmRect, sizeof(dwmRect))) &&
        dwmRect.right > dwmRect.left && dwmRect.bottom > dwmRect.top) {
        info.rect = dwmRect;
        return true;
    }
    return GetWindowRect(hwnd, &info.rect) != FALSE &&
           info.rect.right > info.rect.left && info.rect.bottom > info.rect.top;
}

nlohmann::json errorJson(const char* message) {
    return { { "ok", false }, { "error", message } };
}

bool validWindow(long long hwndValue, HWND& hwnd) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(hwndValue));
    return hwndValue != 0 && IsWindow(hwnd) != FALSE;
}

nlohmann::json buildWindowInfo(HWND hwnd) {
    WindowRectInfo bounds;
    if (!queryRect(hwnd, bounds)) return errorJson("无法读取窗口位置");

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    const std::string cls = windowClass(hwnd);

    return {
        { "ok", true },
        { "hwnd", static_cast<long long>(reinterpret_cast<intptr_t>(hwnd)) },
        { "title", windowTitle(hwnd) },
        { "className", cls },
        { "pid", static_cast<long long>(pid) },
        { "processName", processName(pid) },
        { "minimized", bounds.minimized },
        { "maximized", bounds.maximized },
        { "rect",
          {
              { "x", static_cast<int>(bounds.rect.left) },
              { "y", static_cast<int>(bounds.rect.top) },
              { "width", static_cast<int>(bounds.rect.right - bounds.rect.left) },
              { "height", static_cast<int>(bounds.rect.bottom - bounds.rect.top) },
          } },
    };
}

struct EnumContext {
    DWORD selfPid = 0;
    std::vector<HWND> handles;
};

BOOL CALLBACK enumTopLevelWindows(HWND hwnd, LPARAM lparam) {
    auto* ctx = reinterpret_cast<EnumContext*>(lparam);
    if (!hwnd || !IsWindowVisible(hwnd)) return TRUE;
    if (GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE;

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0 || pid == ctx->selfPid) return TRUE;

    const LONG_PTR exStyle = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    if (exStyle & WS_EX_TOOLWINDOW) return TRUE;

    BOOL cloaked = FALSE;
    if (SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked) {
        return TRUE;
    }

    const std::string cls = windowClass(hwnd);
    if (isShellWindowClass(cls)) return TRUE;
    if (windowTitle(hwnd).empty()) return TRUE;

    WindowRectInfo bounds;
    if (!queryRect(hwnd, bounds)) return TRUE;

    ctx->handles.push_back(hwnd);
    return TRUE;
}

} // namespace

nlohmann::json listWindows() {
    EnumContext ctx;
    ctx.selfPid = GetCurrentProcessId();
    EnumWindows(enumTopLevelWindows, reinterpret_cast<LPARAM>(&ctx));

    nlohmann::json list = nlohmann::json::array();
    for (HWND hwnd : ctx.handles) {
        nlohmann::json info = buildWindowInfo(hwnd);
        if (info.value("ok", false)) list.push_back(std::move(info));
    }
    return { { "ok", true }, { "windows", std::move(list) } };
}

nlohmann::json getWindowInfo(long long hwndValue) {
    HWND hwnd = nullptr;
    if (!validWindow(hwndValue, hwnd)) return errorJson("窗口不存在或已关闭");
    return buildWindowInfo(hwnd);
}

nlohmann::json activateWindow(long long hwndValue) {
    HWND hwnd = nullptr;
    if (!validWindow(hwndValue, hwnd)) return errorJson("窗口不存在或已关闭");

    if (IsIconic(hwnd)) {
        ShowWindow(hwnd, SW_RESTORE);
    } else {
        ShowWindow(hwnd, SW_SHOW);
    }

    // 跨进程前台切换受系统前台锁限制：短暂挂接当前前台线程输入队列再置前。
    HWND foreground = GetForegroundWindow();
    const DWORD foregroundThread = foreground ? GetWindowThreadProcessId(foreground, nullptr) : 0;
    const DWORD currentThread = GetCurrentThreadId();
    bool attached = false;
    if (foregroundThread != 0 && foregroundThread != currentThread) {
        attached = AttachThreadInput(currentThread, foregroundThread, TRUE) != FALSE;
    }
    BringWindowToTop(hwnd);
    SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
    const BOOL activated = SetForegroundWindow(hwnd);
    if (attached) AttachThreadInput(currentThread, foregroundThread, FALSE);

    return {
        { "ok", true },
        { "active", foreground == hwnd || GetForegroundWindow() == hwnd || activated != FALSE },
    };
}

nlohmann::json moveWindow(long long hwndValue, int x, int y,
                          bool resize, int width, int height) {
    HWND hwnd = nullptr;
    if (!validWindow(hwndValue, hwnd)) return errorJson("窗口不存在或已关闭");
    if (resize && (width <= 0 || height <= 0)) return errorJson("窗口尺寸必须大于 0");

    // SetWindowPos 使用含不可见缩放边框的窗口矩形；换算成可见外框偏移，
    // 让「移动到 (x, y)」后可见外框左上角与基点坐标一致。
    RECT windowRect{};
    RECT frameRect{};
    if (!IsIconic(hwnd) && GetWindowRect(hwnd, &windowRect) &&
        SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &frameRect, sizeof(frameRect)))) {
        x -= static_cast<int>(windowRect.left - frameRect.left);
        y -= static_cast<int>(windowRect.top - frameRect.top);
    }

    UINT flags = SWP_NOZORDER | SWP_NOACTIVATE;
    if (!resize) flags |= SWP_NOSIZE;
    if (!SetWindowPos(hwnd, nullptr, x, y, resize ? width : 0, resize ? height : 0, flags)) {
        return errorJson("移动窗口失败（可能被系统或游戏限制）");
    }
    return { { "ok", true } };
}

nlohmann::json setWindowState(long long hwndValue, const std::string& state) {
    HWND hwnd = nullptr;
    if (!validWindow(hwndValue, hwnd)) return errorJson("窗口不存在或已关闭");

    int command = 0;
    if (state == "minimize") command = SW_MINIMIZE;
    else if (state == "maximize") command = SW_MAXIMIZE;
    else if (state == "restore") command = SW_RESTORE;
    else return errorJson("不支持的窗口状态");

    if (!ShowWindow(hwnd, command)) {
        // ShowWindow 对已处于目标状态的窗口可能返回 FALSE；再核对一次状态。
        if (state == "minimize" && IsIconic(hwnd)) return { { "ok", true } };
        if (state == "maximize" && IsZoomed(hwnd)) return { { "ok", true } };
        if (state == "restore" && !IsIconic(hwnd) && !IsZoomed(hwnd)) return { { "ok", true } };
        return errorJson("切换窗口状态失败");
    }
    return { { "ok", true } };
}

nlohmann::json closeWindow(long long hwndValue) {
    HWND hwnd = nullptr;
    if (!validWindow(hwndValue, hwnd)) return errorJson("窗口不存在或已关闭");
    if (!PostMessageW(hwnd, WM_CLOSE, 0, 0)) return errorJson("发送关闭请求失败");
    return { { "ok", true } };
}

} // namespace windowControl
