// easymkm-native
// 作为 Electron 主进程的子进程运行，通过 stdin/stdout 进行 JSON-RPC 通信。
//
// 启动流程（静默降级的关键）：
//   1. 主进程 spawn 自身 --probe（独立进程）去 LoadLibrary gbild64.dll
//      —— DLL 的 DllMain 若在某些环境 fail-fast，只会杀死探针进程。
//   2. 主进程读探针输出/退出码：
//      - 探针成功 + 检测到硬件 → 主进程才 LoadLibrary 并用 gbil 后端
//      - 探针失败/崩溃/超时/无硬件 → 静默降级 Win32 后端
//   3. 输出 ready 事件，进入 stdin/stdout JSON-RPC 长驻循环。
//
// 硬件相关命令（opendevice/isconnected/closedevice 等）只在探针与主进程内部
// 处理，不暴露给 Electron。

#include "backend.h"
#include "cancellation.h"
#include "gbil_api.h"
#include "imageTools.h"
#include "migrateHelper.h"
#include "ocrTools.h"
#include "recorder.h"
#include "screenColor.h"
#include "windowControl.h"

#include <fmt/core.h>
#include <nlohmann/json.hpp>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <iostream>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>

using json = nlohmann::json;

namespace {

// DPI 感知必须在本进程创建任何窗口/DC、读取系统度量之前设置，否则 Windows 会把
// 本进程当作 DPI-unaware 并虚拟化坐标：高缩放下截屏只拿到左上角 1/4，Win32 鼠标
// 用逻辑坐标、gbil 用物理坐标，两者落点不一致。声明 Per-Monitor V2 后，截屏、
// 鼠标坐标与录制钩子统一使用物理像素。
void enablePerMonitorV2DpiAwareness(bool log) {
    const char* level = nullptr;
    if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {
        level = "Per-Monitor V2";
    } else if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE)) {
        level = "Per-Monitor";
    } else {
        SetProcessDPIAware();
        level = "System";
    }
    // 探针模式必须保持 stdout/stderr 干净（stdout 是 JSON 协议），由调用方决定是否输出。
    if (log) {
        fmt::print(stderr, "[easymkm-native] DPI awareness: {}\n", level);
    }
}

std::unique_ptr<Backend> g_backend;
bool g_usingGbil = false;
std::atomic<bool> g_hardwareDetected{false};  // 探针/监控确认硬件存在（与当前后端无关）
std::string g_preference = "gbil"; // 当前请求的后端偏好（可被 setbackend 改写）
std::mutex g_outputMutex;          // RPC 响应与录制事件共用 stdout，必须串行输出

// 后端状态与 gbil SDK 调用互斥：主线程执行每条命令时持有，硬件监控线程用
// try_lock 只在空闲间隙探测；用递归锁是因为 dispatch 内部的 setbackend /
// getbackendinfo 也会重复加锁。
std::recursive_mutex g_backendMutex;
std::atomic<bool> g_monitorStop{false};
std::thread g_hardwareMonitorThread;

void writeLine(const std::string& line) {
    std::lock_guard<std::mutex> lock(g_outputMutex);
    std::cout << line << std::endl;
}

// ── JSON-RPC 工具 ────────────────────────────────────────────
void respond(const json& id, bool ok, const json& payload) {
    json out;
    out["id"] = id;
    out["ok"] = ok;
    if (ok) out["result"] = payload;
    else out["error"] = payload;
    writeLine(out.dump());
}

int requireInt(const json& p, const char* key) {
    return p.at(key).get<int>();
}

std::string requireString(const json& p, const char* key) {
    return p.at(key).get<std::string>();
}

// 可选字符串参数：缺省/非字符串时回退默认值（用于 OCR/识图引擎选择）。
std::string optionalString(const json& p, const char* key, const std::string& fallback) {
    if (!p.contains(key) || !p[key].is_string()) return fallback;
    const std::string value = p[key].get<std::string>();
    return value.empty() ? fallback : value;
}

// HWND 在 JSON 中按 64 位整数传递（JS Number 足以精确表示常见窗口句柄）。
long long requireHwnd(const json& p) {
    const auto& value = p.at("hwnd");
    if (value.is_string()) return std::stoll(value.get<std::string>());
    return value.get<long long>();
}

// 两个后端对延时参数的有效范围不同：Win32 会自行钳制，gbil SDK 直接返回 0。
// 统一在分派层钳制为 mind>=0、maxd>=mind，保证同一参数在两个后端都成功，
// 且不会把非法值透传给硬件 SDK。
std::pair<int, int> normalizedDelayRange(const json& p) {
    int mind = requireInt(p, "mind");
    int maxd = requireInt(p, "maxd");
    if (mind < 0) mind = 0;
    if (maxd < mind) maxd = mind;
    return {mind, maxd};
}

// 键盘大小写开关按布尔语义处理，避免 gbil SDK 收到 2 等非 0/1 值时行为不明。
int normalizedBool(const json& p, const char* key) {
    return requireInt(p, key) != 0 ? 1 : 0;
}

// ── 探针 ────────────────────────────────────────────────────
// 探针只做一件事：尝试加载 gbil DLL 并检测硬件，把结果输出到 stdout。
// 任何崩溃都只影响本探针进程，主进程通过退出码/输出判断。
int runProbe() {
    json out;
    if (!loadGbilDll()) {
        out["ok"] = false;
        out["reason"] = "LoadLibrary failed or exports missing";
        std::cout << out.dump() << std::endl;
        return 0;
    }

    const int openRet = gbilApi().opendevice(0);
    const bool hardware = (openRet == 1 && gbilApi().isconnected() != 0);
    if (openRet == 1 && !hardware) {
        gbilApi().closedevice();
    }

    out["ok"] = true;
    out["hardware"] = hardware;
    std::cout << out.dump() << std::endl;
    unloadGbilDll();
    return 0;
}

// 主进程调用：spawn 自身 --probe，读取输出。
struct ProbeResult {
    bool completed = false;   // 探针是否正常跑完（非崩溃）
    bool dllOk = false;       // DLL 是否加载成功
    bool hardware = false;    // 是否检测到硬件
    std::string reason;
};

ProbeResult g_probe;

ProbeResult probeGbil(DWORD timeoutMs = 5000) {
    ProbeResult r;

    wchar_t exePath[MAX_PATH];
    const DWORD len = ::GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    if (len == 0 || len == MAX_PATH) {
        r.reason = "GetModuleFileNameW failed";
        return r;
    }

    // 子进程的 stderr 不能合并进 stdout 管道：探针协议要求 stdout 只有一行 JSON，
    // 任何诊断日志/DLL 警告混入都会导致父进程 json::parse 失败，误判为 DLL 不可用
    // 而静默降级 Win32（曾因 DPI 诊断日志写 stderr 触发）。
    SECURITY_ATTRIBUTES sa{};
    sa.nLength = sizeof(sa);
    sa.bInheritHandle = TRUE;
    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!::CreatePipe(&hRead, &hWrite, &sa, 0)) {
        r.reason = "CreatePipe failed";
        return r;
    }
    ::SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);
    const HANDLE hNull = ::CreateFileW(
        L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa,
        OPEN_EXISTING, 0, nullptr);

    std::wstring cmd = std::wstring(exePath) + L" --probe";
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.hStdOutput = hWrite;
    si.hStdError = hNull != INVALID_HANDLE_VALUE ? hNull : hWrite;
    si.hStdInput = nullptr;
    si.wShowWindow = SW_HIDE;

    PROCESS_INFORMATION pi{};
    const BOOL created = ::CreateProcessW(
        exePath,
        cmd.data(),
        nullptr, nullptr,
        TRUE,                       // 继承句柄
        CREATE_NO_WINDOW,
        nullptr, nullptr,
        &si, &pi);

    ::CloseHandle(hWrite);
    if (hNull != INVALID_HANDLE_VALUE) ::CloseHandle(hNull);
    if (!created) {
        r.reason = "CreateProcessW failed";
        ::CloseHandle(hRead);
        return r;
    }

    const DWORD waited = ::WaitForSingleObject(pi.hProcess, timeoutMs);
    if (waited == WAIT_TIMEOUT) {
        r.reason = "probe timeout";
        ::TerminateProcess(pi.hProcess, 1);
        ::CloseHandle(pi.hProcess);
        ::CloseHandle(pi.hThread);
        ::CloseHandle(hRead);
        return r;
    }

    DWORD exitCode = 0;
    ::GetExitCodeProcess(pi.hProcess, &exitCode);
    ::CloseHandle(pi.hProcess);
    ::CloseHandle(pi.hThread);

    // 崩溃（退出码非 0）视为"DLL 不可用"，这是静默降级的触发条件之一。
    if (exitCode != 0) {
        r.reason = "probe crashed, exit code " + std::to_string(exitCode);
        ::CloseHandle(hRead);
        return r;
    }

    // 读取 stdout（最多 4KB，探针只输出一行 JSON）。
    char buf[4096];
    DWORD bytesRead = 0;
    std::string output;
    while (output.size() < sizeof(buf) - 1) {
        if (!::ReadFile(hRead, buf, static_cast<DWORD>(sizeof(buf) - 1 - output.size()), &bytesRead, nullptr) || bytesRead == 0) break;
        output.append(buf, bytesRead);
    }
    ::CloseHandle(hRead);

    r.completed = true;
    try {
        json j = json::parse(output);
        r.dllOk = j.value("ok", false);
        r.hardware = j.value("hardware", false);
        r.reason = j.value("reason", std::string());
    } catch (const std::exception& e) {
        r.reason = std::string("probe output parse failed: ") + e.what();
    }
    return r;
}

// ── 后端切换 ────────────────────────────────────────────────
// 启动时和运行时都走同一条路径，保证「动态切换」与「启动选择」语义一致。
// ok=false 表示请求的后端不可用，已经静默回退到 Win32。
struct SwitchResult {
    bool ok = false;
    std::string active = "win32";
    std::string reason;
};

bool gbilAvailable() {
    return g_probe.completed && g_probe.dllOk && g_hardwareDetected.load();
}

// 在当前锁内探测 gbil 硬件是否在位。
// - 正在使用 gbil 后端（设备已打开）：先问 isconnected；若已断开则关闭并尝试
//   重新打开一次，覆盖“拔出后重插”的情况，成功则硬件视为在位且设备恢复可用；
// - 未使用 gbil 后端：按探针同样方式短暂 opendevice/closedevice，只判断在位。
// 调用方必须已持有 g_backendMutex，且不在命令执行过程中（监控线程用 try_lock，
// dispatch 在主循环持锁执行）。
bool detectHardwarePresenceLocked() {
    // 探针没有确认 DLL 可安全加载时，绝不在主进程里加载 gbild64.dll。
    if (!g_probe.completed || !g_probe.dllOk) return false;

    if (g_usingGbil) {
        if (gbilApi().isconnected && gbilApi().isconnected() != 0) return true;
        if (gbilApi().closedevice) gbilApi().closedevice();
        if (!gbilApi().opendevice) return false;
        const int openRet = gbilApi().opendevice(0);
        if (openRet == 1 && gbilApi().isconnected && gbilApi().isconnected() != 0) return true;
        if (openRet == 1 && gbilApi().closedevice) gbilApi().closedevice();
        return false;
    }

    if (!gbilApi().module && !loadGbilDll()) return false;
    if (!gbilApi().opendevice || !gbilApi().isconnected) return false;
    const int openRet = gbilApi().opendevice(0);
    const bool connected = (openRet == 1 && gbilApi().isconnected() != 0);
    if (openRet == 1 && gbilApi().closedevice) gbilApi().closedevice();
    return connected;
}

// 硬件存在性监控线程：约每秒探测一次，状态变化时主动向 Electron 推送
// hardware 事件（不改变当前后端；是否切换由主进程结合脚本运行态决定）。
// 每 100ms 尝试取一次命令锁：探测本身约每秒一次，但命令间隙变短时也能尽快
// 拿到锁执行探测（例如脚本连续下发命令期间拔出硬件）。
void hardwareMonitorLoop() {
    ULONGLONG lastProbe = 0;
    const ULONGLONG probeIntervalMs = 1000;
    while (!g_monitorStop.load()) {
        for (int i = 0; i < 2 && !g_monitorStop.load(); ++i) {
            std::this_thread::sleep_for(std::chrono::milliseconds(50));
        }
        if (g_monitorStop.load()) break;
        const ULONGLONG nowTick = ::GetTickCount64();
        if (lastProbe != 0 && nowTick - lastProbe < probeIntervalMs) continue;

        bool changed = false;
        bool now = false;
        std::string backendName = "win32";
        bool dllOk = false;
        {
            std::unique_lock<std::recursive_mutex> lock(g_backendMutex, std::try_to_lock);
            if (!lock.owns_lock()) continue;  // 正在执行命令/切换后端，稍后再试
            lastProbe = ::GetTickCount64();
            now = detectHardwarePresenceLocked();
            if (now != g_hardwareDetected.load()) {
                g_hardwareDetected.store(now);
                changed = true;
                backendName = g_backend ? g_backend->name() : std::string("win32");
                dllOk = g_probe.completed && g_probe.dllOk;
            }
        }
        if (changed) {
            json ev;
            ev["event"] = "hardware";
            ev["hardware"] = now;
            ev["backend"] = backendName;
            ev["dllAvailable"] = dllOk;
            writeLine(ev.dump());
        }
    }
}

SwitchResult switchBackend(const std::string& requested) {
    std::lock_guard<std::recursive_mutex> lock(g_backendMutex);
    SwitchResult r;

    // 先释放当前后端。gbil 后端关闭设备后再卸载 DLL。
    if (g_usingGbil) {
        if (gbilApi().closedevice) gbilApi().closedevice();
        unloadGbilDll();
        g_usingGbil = false;
    }
    g_backend.reset();

    if (requested == "gbil") {
        if (!gbilAvailable()) {
            r.reason = "gbil hardware or dll unavailable";
        } else if (!loadGbilDll()) {
            r.reason = "load gbild64.dll failed in main process";
        } else {
            // 关键：探针打开的设备在探针退出后失效，主进程必须自己重新打开。
            const int openRet = gbilApi().opendevice(0);
            if (openRet == 1 && gbilApi().isconnected() != 0) {
                g_usingGbil = true;
                g_hardwareDetected.store(true);
                g_backend.reset(createGbilBackend());
                r.ok = true;
                r.active = "gbil";
                return r;
            }
            if (openRet == 1 && gbilApi().closedevice) gbilApi().closedevice();
            unloadGbilDll();
            r.reason = "opendevice failed, openRet=" + std::to_string(openRet);
        }
    } else if (requested != "win32") {
        r.reason = "unknown backend: " + requested;
    }

    // 任何失败都静默降级 Win32，并顺带刷新一次硬件在位状态。
    g_backend.reset(createWin32Backend());
    r.active = "win32";
    r.ok = (requested == "win32");
    g_hardwareDetected.store(detectHardwarePresenceLocked());
    return r;
}

// ── 命令分派 ────────────────────────────────────────────────
bool dispatch(const std::string& method, const json& params, json& result) {
    // 后端管理类方法会替换 g_backend，必须在取 Backend& 之前处理。
    if (method == "getbackendinfo") {
        std::lock_guard<std::recursive_mutex> lock(g_backendMutex);
        // 读取时顺便刷新硬件在位状态，保证脚本刚结束/刚插拔后主进程拿到的就是最新值。
        g_hardwareDetected.store(detectHardwarePresenceLocked());
        json available = json::array();
        available.push_back("win32");
        if (gbilAvailable()) available.push_back("gbil");
        result = {
            {"backend", g_backend ? g_backend->name() : std::string("win32")},
            {"hardware", g_hardwareDetected.load()},
            {"dllAvailable", g_probe.completed && g_probe.dllOk},
            {"available", available},
            {"preference", g_preference},
        };
        return true;
    }
    if (method == "setbackend") {
        const SwitchResult r = switchBackend(requireString(params, "backend"));
        if (r.ok) g_preference = r.active;
        result = {
            {"ok", r.ok},
            {"backend", r.active},
            {"reason", r.reason},
        };
        return true;
    }

    // ── 录制控制（与当前后端无关） ─────────────────────────
    if (method == "startRecording") {
        std::vector<int> excludedVks;
        if (params.contains("excludedVks") && params["excludedVks"].is_array()) {
            for (const auto& item : params["excludedVks"]) excludedVks.push_back(item.get<int>());
        }
        std::string error;
        const bool ok = recorder::start(excludedVks, error);
        result = ok ? json{{"ok", true}} : json{{"ok", false}, {"error", error}};
        return true;
    }
    if (method == "stopRecording") {
        std::string error;
        const bool ok = recorder::stop(error);
        result = ok ? json{{"ok", true}} : json{{"ok", false}, {"error", error}};
        return true;
    }

    // ── 屏幕取色（读屏幕像素，与当前后端无关） ─────────────
    if (method == "getvirtualscreen") {
        result = screenColor::getVirtualScreen();
        return true;
    }
    if (method == "getpixel") {
        result = screenColor::getPixel(requireInt(params, "x"), requireInt(params, "y"));
        return true;
    }
    // 定格位图：一次抓全屏（或指定矩形区域），之后取色/放大镜都读快照，避免鼠标 hover 改变颜色。
    if (method == "freezescreen") {
        if (params.contains("x") && params.contains("y") &&
            params.contains("width") && params.contains("height")) {
            result = screenColor::freezeScreenRegion(
                requireInt(params, "x"), requireInt(params, "y"),
                requireInt(params, "width"), requireInt(params, "height"));
        } else {
            result = screenColor::freezeScreen();
        }
        return true;
    }
    if (method == "getfrozenpixel") {
        result = screenColor::getFrozenPixel(requireInt(params, "x"), requireInt(params, "y"));
        return true;
    }
    if (method == "getfrozenregion") {
        result = screenColor::getFrozenRegion(
            requireInt(params, "x"), requireInt(params, "y"), requireInt(params, "radius"));
        return true;
    }
    // 整体视图：把定格全屏位图缩略后回传，供渲染层展示准星位置并点击定位。
    if (method == "getfrozenoverview") {
        result = screenColor::getFrozenOverview(
            requireInt(params, "maxWidth"), requireInt(params, "maxHeight"));
        return true;
    }
    if (method == "unfreezescreen") {
        result = screenColor::unfreezeScreen();
        return true;
    }

    // ── 区域取图 / 图片识别 / OCR（只读屏幕，与当前后端无关） ──
    if (method == "frozenregiontopng") {
        result = imageTools::frozenRegionToPng(
            requireInt(params, "x1"), requireInt(params, "y1"),
            requireInt(params, "x2"), requireInt(params, "y2"),
            requireString(params, "file"));
        return true;
    }
    if (method == "captureregiontopng") {
        result = imageTools::captureRegionToPng(
            requireInt(params, "x"), requireInt(params, "y"),
            requireInt(params, "width"), requireInt(params, "height"),
            requireString(params, "file"));
        return true;
    }
    if (method == "imagecompare") {
        result = imageTools::compareImages(
            requireString(params, "fileA"), requireString(params, "fileB"),
            optionalString(params, "engine", "opencv"));
        return true;
    }
    if (method == "findimagetemplate") {
        const double threshold = params.contains("threshold") ? params["threshold"].get<double>() : 85.0;
        result = imageTools::findTemplateInRegion(
            requireInt(params, "x1"), requireInt(params, "y1"),
            requireInt(params, "x2"), requireInt(params, "y2"),
            requireString(params, "file"), threshold,
            optionalString(params, "engine", "opencv"));
        return true;
    }
    if (method == "ocrregion") {
        const int scale = params.contains("scale") ? params["scale"].get<int>() : 0;
        result = ocrTools::ocrRegion(
            requireInt(params, "x"), requireInt(params, "y"),
            requireInt(params, "width"), requireInt(params, "height"), scale,
            optionalString(params, "engine", "windows"));
        return true;
    }
    if (method == "ocrfile") {
        const int scale = params.contains("scale") ? params["scale"].get<int>() : 0;
        result = ocrTools::ocrFile(requireString(params, "file"), scale,
                                   optionalString(params, "engine", "windows"));
        return true;
    }
    if (method == "ocrlanguages") {
        result = ocrTools::languages(optionalString(params, "engine", "windows"));
        return true;
    }

    // ── 其它窗口查询与控制（系统层能力，与当前键鼠后端无关） ──
    if (method == "listwindows") {
        result = windowControl::listWindows();
        return true;
    }
    if (method == "getwindowinfo") {
        result = windowControl::getWindowInfo(requireHwnd(params));
        return true;
    }
    if (method == "windowactivate") {
        result = windowControl::activateWindow(requireHwnd(params));
        return true;
    }
    if (method == "windowmove") {
        const bool resize = params.contains("width") && params.contains("height");
        result = windowControl::moveWindow(
            requireHwnd(params), requireInt(params, "x"), requireInt(params, "y"),
            resize, resize ? requireInt(params, "width") : 0,
            resize ? requireInt(params, "height") : 0);
        return true;
    }
    if (method == "windowstate") {
        result = windowControl::setWindowState(requireHwnd(params), requireString(params, "state"));
        return true;
    }
    if (method == "windowclose") {
        result = windowControl::closeWindow(requireHwnd(params));
        return true;
    }

    Backend& b = *g_backend;

    // ── 键盘操作 ──────────────────────────────────────────
    if (method == "presskeybyname")          { result = b.presskeybyname(requireString(params, "key")); return true; }
    if (method == "presskeybyvalue")         { result = b.presskeybyvalue(requireInt(params, "key")); return true; }
    if (method == "releasekeybyname")        { result = b.releasekeybyname(requireString(params, "key")); return true; }
    if (method == "releasekeybyvalue")       { result = b.releasekeybyvalue(requireInt(params, "key")); return true; }
    if (method == "pressandreleasekeybyname"){ result = b.pressandreleasekeybyname(requireString(params, "key")); return true; }
    if (method == "pressandreleasekeybyvalue"){result = b.pressandreleasekeybyvalue(requireInt(params, "key")); return true; }
    if (method == "iskeypressedbyname")      { result = b.iskeypressedbyname(requireString(params, "key")); return true; }
    if (method == "iskeypressedbyvalue")     { result = b.iskeypressedbyvalue(requireInt(params, "key")); return true; }
    if (method == "releaseallkey")           { result = b.releaseallkey(); return true; }
    if (method == "inputstring")             { result = b.inputstring(requireString(params, "str")); return true; }
    if (method == "getcapslock")             { result = b.getcapslock(); return true; }
    if (method == "getnumlock")              { result = b.getnumlock(); return true; }

    // ── 键盘参数 ──────────────────────────────────────────
    if (method == "setcasesensitive")        { result = b.setcasesensitive(normalizedBool(params, "cs")); return true; }
    if (method == "setpresskeydelay")        { auto [mind, maxd] = normalizedDelayRange(params); result = b.setpresskeydelay(mind, maxd); return true; }
    if (method == "setinputstringintervaltime"){ auto [mind, maxd] = normalizedDelayRange(params); result = b.setinputstringintervaltime(mind, maxd); return true; }

    // ── 鼠标操作 ──────────────────────────────────────────
    // 界面把 4/5 作为“滚轮上/滚轮下”提供给鼠标按键类命令；原生按键 API 只认
    // 1=左、2=右、3=中，且 gbil SDK 会把 4/5 当作侧键。统一在分派层转成滚轮，
    // 这样两个后端都不会出现滚轮命令无效或误触侧键的问题。
    if (method == "pressmousebutton" || method == "releasemousebutton" ||
        method == "pressandreleasemousebutton" || method == "ismousebuttonpressed") {
        const int mbtn = requireInt(params, "mbtn");
        if (mbtn == 4 || mbtn == 5) {
            if (method == "pressmousebutton" || method == "pressandreleasemousebutton") {
                result = b.movemousewheel(mbtn == 4 ? 1 : -1);
            } else {
                // 滚轮没有按下/释放阶段，也没有持续按下状态。
                result = method == "ismousebuttonpressed" ? 0 : 1;
            }
            return true;
        }
        if (method == "pressmousebutton")          result = b.pressmousebutton(mbtn);
        else if (method == "releasemousebutton")   result = b.releasemousebutton(mbtn);
        else if (method == "pressandreleasemousebutton") result = b.pressandreleasemousebutton(mbtn);
        else                                       result = b.ismousebuttonpressed(mbtn);
        return true;
    }
    if (method == "releaseallmousebutton")   { result = b.releaseallmousebutton(); return true; }
    // 移动命令的“轨迹步数”只是两个后端各自的内部实现细节，数值不可能一致。
    // 对外统一归一化为成功 1 / 失败 0，避免脚本 lastResult 因后端不同而变化。
    if (method == "movemouserelative") {
        result = b.movemouserelative(requireInt(params, "x"), requireInt(params, "y")) > 0 ? 1 : 0;
        return true;
    }
    if (method == "movemouseto") {
        result = b.movemouseto(requireInt(params, "x"), requireInt(params, "y")) > 0 ? 1 : 0;
        return true;
    }
    if (method == "getmousex")               { result = b.getmousex(); return true; }
    if (method == "getmousey")               { result = b.getmousey(); return true; }
    if (method == "setmouseposition") {
        result = b.setmouseposition(requireInt(params, "x"), requireInt(params, "y")) > 0 ? 1 : 0;
        return true;
    }
    if (method == "movemousewheel")          { result = b.movemousewheel(requireInt(params, "z")); return true; }

    // ── 鼠标参数 ──────────────────────────────────────────
    if (method == "setpressmousebuttondelay"){ auto [mind, maxd] = normalizedDelayRange(params); result = b.setpressmousebuttondelay(mind, maxd); return true; }
    if (method == "setmousemovementdelay")   { auto [mind, maxd] = normalizedDelayRange(params); result = b.setmousemovementdelay(mind, maxd); return true; }
    if (method == "setmousemovementspeed")   { result = b.setmousemovementspeed(requireInt(params, "speedvalue")); return true; }
    if (method == "setmousemovementmode")    {
        // 两个后端都要求 1-3，越界直接失败，与 SDK「其他值无效」一致。
        const int mode = requireInt(params, "mode");
        if (mode < 1 || mode > 3) { result = 0; return true; }
        result = b.setmousemovementmode(mode);
        return true;
    }

    return false;
}

// ── stdin 读取线程与请求队列 ────────────────────────────────
struct QueuedRequest {
    long long seq;
    json id;
    std::string method;
    json params;
};

std::mutex g_queueMutex;
std::condition_variable g_queueCv;
std::deque<QueuedRequest> g_queue;
bool g_inputClosed = false;
std::atomic<long long> g_requestSeq{1};

void stdinReaderLoop() {
    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;

        json req;
        try {
            req = json::parse(line);
        } catch (const std::exception& e) {
            respond(json(nullptr), false, std::string("invalid json: ") + e.what());
            continue;
        }
        if (!req.contains("method")) {
            respond(req.value("id", json(nullptr)), false, std::string("missing method"));
            continue;
        }

        const long long seq = g_requestSeq.fetch_add(1, std::memory_order_relaxed);
        try {
            const std::string method = req["method"].get<std::string>();
            const json id = req.value("id", json(nullptr));
            const json params = req.value("params", json::object());
            if (method == "cancel") {
                // 立即生效、立即响应，不进入队列等待当前命令结束。
                cancellation::request(seq);
                respond(id, true, true);
                continue;
            }
            {
                std::lock_guard<std::mutex> lock(g_queueMutex);
                g_queue.push_back(QueuedRequest{seq, id, method, params});
            }
            g_queueCv.notify_one();
        } catch (const std::exception& e) {
            respond(req.value("id", json(nullptr)), false, std::string("invalid request: ") + e.what());
        }
    }
    {
        std::lock_guard<std::mutex> lock(g_queueMutex);
        g_inputClosed = true;
    }
    g_queueCv.notify_one();
}

} // namespace

int main(int argc, char** argv) {
    // 安装目录迁移辅助模式：由主应用把本程序复制到临时目录后以分离进程启动，
    // 不进入探针/JSON-RPC 流程，也不输出任何 stdout。
    for (int i = 1; i < argc; ++i) {
        if (std::string(argv[i]) == "--migrate-helper") {
            return runMigrationHelper();
        }
    }

    const bool probeMode = argc >= 2 && std::string(argv[1]) == "--probe";

    // 必须最先执行：让后续所有屏幕/鼠标/钩子 API 使用物理像素坐标系。
    // 探针模式静默执行，避免诊断日志污染探针的 JSON 输出。
    enablePerMonitorV2DpiAwareness(!probeMode);

    // ── 探针模式 ─────────────────────────────────────────
    if (probeMode) {
        return runProbe();
    }

    // ── 命令行偏好：--backend=gbil|win32 ──────────────────
    // 由 Electron 主进程根据持久化配置传入；不传时默认优先 gbil。
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        const std::string prefix = "--backend=";
        if (arg.rfind(prefix, 0) == 0) {
            g_preference = arg.substr(prefix.size());
        }
    }

    // ── 后端探测：先问探针，失败则静默降级 Win32 ─────────
    g_probe = probeGbil();
    g_hardwareDetected.store(g_probe.hardware);

    // 启动选择与运行时切换共用 switchBackend，语义一致。
    const SwitchResult started = switchBackend(g_preference);
    if (!started.ok) {
        // 降级原因只在 stderr 记录，对 Electron/前端完全透明。
        const std::string why = started.reason.empty()
            ? (g_probe.completed
                ? (g_probe.dllOk ? std::string("no hardware detected") : std::string("gbil dll unavailable: ") + g_probe.reason)
                : (std::string("probe failed: ") + g_probe.reason))
            : started.reason;
        fmt::print(stderr, "[easymkm-native] backend: win32 (silently degraded) - {}\n", why);
    } else {
        fmt::print(stderr, "[easymkm-native] backend: {} (requested)\n", started.active);
    }

    // 通知主进程后端已就绪，并附带硬件状态供设置页决定是否显示后端选项
    json ready;
    ready["event"] = "ready";
    ready["backend"] = g_backend->name();
    ready["hardware"] = g_hardwareDetected.load();
    ready["dllAvailable"] = g_probe.completed && g_probe.dllOk;
    writeLine(ready.dump());

    recorder::setEmitCallback(writeLine);

    // 探针确认 DLL 可以安全加载后，才启动硬件在位监控线程（周期探测并推送事件）。
    if (g_probe.completed && g_probe.dllOk) {
        g_monitorStop.store(false);
        g_hardwareMonitorThread = std::thread(hardwareMonitorLoop);
    }

    // ── stdin/stdout JSON-RPC 长驻循环 ────────────────────
    // stdin 由独立线程读取：主线程执行长命令（带大延时的鼠标轨迹、字符串输入等）
    // 时，后面的 cancel 请求仍能被立刻读到并置位取消标志，从而中断正在进行的操作；
    // 其它请求进入队列，等当前命令结束后按顺序执行。
    std::thread reader(stdinReaderLoop);
    reader.detach();

    for (;;) {
        QueuedRequest req;
        {
            std::unique_lock<std::mutex> lock(g_queueMutex);
            g_queueCv.wait(lock, [] { return !g_queue.empty() || g_inputClosed; });
            if (g_queue.empty()) break;
            req = std::move(g_queue.front());
            g_queue.pop_front();
        }

        if (req.method == "shutdown") {
            std::string recorderError;
            recorder::stop(recorderError);
            respond(req.id, true, true);
            break;
        }

        cancellation::beginCommand(req.seq);
        json result;
        bool handled = false;
        {
            // 整条命令执行期间持锁：硬件监控线程只在命令间隙 try_lock 探测，
            // 避免与 gbil SDK 命令并发访问设备。
            std::lock_guard<std::recursive_mutex> backendLock(g_backendMutex);
            handled = dispatch(req.method, req.params, result);
        }
        if (handled) {
            respond(req.id, true, result);
        } else {
            respond(req.id, false, "unknown method: " + req.method);
        }
    }

    // ── 退出清理 ──────────────────────────────────────────
    g_monitorStop.store(true);
    if (g_hardwareMonitorThread.joinable()) g_hardwareMonitorThread.join();
    {
        std::string recorderError;
        recorder::stop(recorderError);
    }
    // 兜底释放脚本残留的按键/鼠标键：正常停止路径由主进程发 releaseall 命令完成，
    // 这里防御 JS 命令未送达（如 native 先收到 shutdown）的情况，必须在 closedevice
    // 之前执行，因为 gbil 后端的释放依赖设备仍处于连接状态。
    if (g_backend) {
        g_backend->releaseallkey();
        g_backend->releaseallmousebutton();
    }
    if (g_usingGbil) {
        if (gbilApi().closedevice) gbilApi().closedevice();
        unloadGbilDll();
        fmt::print(stderr, "[easymkm-native] closedevice() called\n");
    }

    return 0;
}
