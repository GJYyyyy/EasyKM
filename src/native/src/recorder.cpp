#include "recorder.h"

#include <nlohmann/json.hpp>

#include <atomic>
#include <chrono>
#include <mutex>
#include <unordered_set>

#define NOMINMAX
#include <windows.h>

using json = nlohmann::json;

namespace recorder {
namespace {

constexpr int MOVE_THROTTLE_MS = 120;

std::function<void(const std::string&)> g_emit;
std::atomic<bool> g_running{false};
std::unordered_set<int> g_excludedVks;
std::unordered_set<int> g_downKeys;
std::mutex g_stateMutex;

HHOOK g_keyboardHook = nullptr;
HHOOK g_mouseHook = nullptr;
HANDLE g_thread = nullptr;
DWORD g_threadId = 0;
HANDLE g_readyEvent = nullptr;
std::chrono::steady_clock::time_point g_startTime;
int g_lastMoveMs = -MOVE_THROTTLE_MS;

int elapsedMs() {
    const auto now = std::chrono::steady_clock::now();
    return static_cast<int>(std::chrono::duration_cast<std::chrono::milliseconds>(
        now - g_startTime).count());
}

void emitEvent(json event) {
    event["event"] = "record";
    event["t"] = elapsedMs();
    if (g_emit) g_emit(event.dump());
}

bool isExcluded(int vk) {
    return g_excludedVks.find(vk) != g_excludedVks.end();
}

LRESULT CALLBACK keyboardHook(int code, WPARAM wParam, LPARAM lParam) {
    if (code >= 0) {
        const auto* key = reinterpret_cast<const KBDLLHOOKSTRUCT*>(lParam);
        const int vk = static_cast<int>(key->vkCode);
        const bool injected = (key->flags & LLKHF_INJECTED) != 0;
        if (!injected && !isExcluded(vk)) {
            const bool down = (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN);
            const bool up = (wParam == WM_KEYUP || wParam == WM_SYSKEYUP);
            if (down) {
                // 忽略按住按键产生的自动重复，只保留第一次按下。
                if (g_downKeys.find(vk) == g_downKeys.end()) {
                    g_downKeys.insert(vk);
                    json event;
                    event["kind"] = "keyDown";
                    event["key"] = vk;
                    emitEvent(std::move(event));
                }
            } else if (up) {
                g_downKeys.erase(vk);
                json event;
                event["kind"] = "keyUp";
                event["key"] = vk;
                emitEvent(std::move(event));
            }
        }
    }
    return CallNextHookEx(g_keyboardHook, code, wParam, lParam);
}

int mouseButtonFor(UINT message, DWORD mouseData) {
    switch (message) {
        case WM_LBUTTONDOWN:
        case WM_LBUTTONUP:
            return 1;
        case WM_RBUTTONDOWN:
        case WM_RBUTTONUP:
            return 2;
        case WM_MBUTTONDOWN:
        case WM_MBUTTONUP:
            return 3;
        case WM_XBUTTONDOWN:
        case WM_XBUTTONUP:
            return HIWORD(mouseData) == XBUTTON1 ? 4 : 5;
        default:
            return 0;
    }
}

bool isMouseDownMessage(UINT message) {
    return message == WM_LBUTTONDOWN || message == WM_RBUTTONDOWN ||
           message == WM_MBUTTONDOWN || message == WM_XBUTTONDOWN;
}

LRESULT CALLBACK mouseHook(int code, WPARAM wParam, LPARAM lParam) {
    if (code >= 0) {
        const auto* mouse = reinterpret_cast<const MSLLHOOKSTRUCT*>(lParam);
        const bool injected = (mouse->flags & LLMHF_INJECTED) != 0;
        const UINT message = static_cast<UINT>(wParam);

        if (!injected && message == WM_MOUSEMOVE) {
            const int now = elapsedMs();
            if (now - g_lastMoveMs >= MOVE_THROTTLE_MS) {
                g_lastMoveMs = now;
                json event;
                event["kind"] = "mouseMove";
                event["x"] = static_cast<int>(mouse->pt.x);
                event["y"] = static_cast<int>(mouse->pt.y);
                emitEvent(std::move(event));
            }
        } else if (!injected && message == WM_MOUSEWHEEL) {
            const int z = static_cast<int>(GET_WHEEL_DELTA_WPARAM(mouse->mouseData) / WHEEL_DELTA);
            if (z != 0) {
                json event;
                event["kind"] = "mouseWheel";
                event["z"] = z;
                emitEvent(std::move(event));
            }
        } else if (!injected) {
            const int button = mouseButtonFor(message, mouse->mouseData);
            if (button > 0) {
                json event;
                event["kind"] = isMouseDownMessage(message) ? "mouseDown" : "mouseUp";
                event["mbtn"] = button;
                emitEvent(std::move(event));
            }
        }
    }
    return CallNextHookEx(g_mouseHook, code, wParam, lParam);
}

DWORD WINAPI hookThread(LPVOID) {
    g_threadId = ::GetCurrentThreadId();

    g_keyboardHook = ::SetWindowsHookExW(WH_KEYBOARD_LL, keyboardHook, nullptr, 0);
    g_mouseHook = ::SetWindowsHookExW(WH_MOUSE_LL, mouseHook, nullptr, 0);

    const bool ok = g_keyboardHook != nullptr && g_mouseHook != nullptr;
    g_running.store(ok);
    if (g_readyEvent) ::SetEvent(g_readyEvent);

    if (ok) {
        MSG message;
        while (::GetMessageW(&message, nullptr, 0, 0) > 0) {
            ::TranslateMessage(&message);
            ::DispatchMessageW(&message);
        }
    }

    if (g_keyboardHook) {
        ::UnhookWindowsHookEx(g_keyboardHook);
        g_keyboardHook = nullptr;
    }
    if (g_mouseHook) {
        ::UnhookWindowsHookEx(g_mouseHook);
        g_mouseHook = nullptr;
    }

    g_running.store(false);
    g_threadId = 0;
    return 0;
}

void closeHandles() {
    if (g_thread) {
        ::CloseHandle(g_thread);
        g_thread = nullptr;
    }
    if (g_readyEvent) {
        ::CloseHandle(g_readyEvent);
        g_readyEvent = nullptr;
    }
}

} // namespace

void setEmitCallback(std::function<void(const std::string&)> emit) {
    g_emit = std::move(emit);
}

bool start(const std::vector<int>& excludedVks, std::string& error) {
    if (g_running.load()) {
        error = "already recording";
        return false;
    }

    std::string ignored;
    stop(ignored);
    closeHandles();

    {
        std::lock_guard<std::mutex> lock(g_stateMutex);
        g_excludedVks.clear();
        for (int vk : excludedVks) g_excludedVks.insert(vk);
        g_downKeys.clear();
        g_lastMoveMs = -MOVE_THROTTLE_MS;
        g_startTime = std::chrono::steady_clock::now();
    }

    g_readyEvent = ::CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (!g_readyEvent) {
        error = "CreateEvent failed";
        return false;
    }

    g_thread = ::CreateThread(nullptr, 0, hookThread, nullptr, 0, &g_threadId);
    if (!g_thread) {
        error = "CreateThread failed";
        closeHandles();
        return false;
    }

    const DWORD wait = ::WaitForSingleObject(g_readyEvent, 2000);
    if (wait != WAIT_OBJECT_0 || !g_running.load()) {
        error = "install keyboard/mouse hook failed";
        stop(ignored);
        closeHandles();
        return false;
    }

    return true;
}

bool stop(std::string& error) {
    if (!g_thread) {
        g_running.store(false);
        return true;
    }

    if (g_threadId) ::PostThreadMessageW(g_threadId, WM_QUIT, 0, 0);
    const DWORD wait = ::WaitForSingleObject(g_thread, 2000);
    if (wait != WAIT_OBJECT_0) {
        error = "wait for recorder thread timeout";
        return false;
    }

    closeHandles();
    g_running.store(false);
    return true;
}

bool isRunning() {
    return g_running.load();
}

} // namespace recorder
