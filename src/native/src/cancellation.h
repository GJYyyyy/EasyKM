#pragma once

#include <windows.h>

#include <atomic>

// 长耗时命令（鼠标移动轨迹、按键/字符串输入）的中途取消。
//
// 主线程串行执行命令，stdin 由独立读取线程读取；读取线程收到 cancel 请求后
// 立刻记录取消序号并置位事件，正在执行的命令据此提前结束，不必等整段轨迹跑完。
// 请求按 stdin 到达顺序编号：取消只对「在 cancel 之前收到的命令」生效，
// cancel 之后发出的 releaseall 等清理请求仍会正常执行。
namespace cancellation {

inline std::atomic<long long>& cancelSeq() {
    static std::atomic<long long> seq{0};
    return seq;
}

inline std::atomic<long long>& currentSeq() {
    static std::atomic<long long> seq{0};
    return seq;
}

inline HANDLE& wakeEvent() {
    static HANDLE event = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    return event;
}

// 读取线程调用：seq 是 cancel 请求自身的序号。
inline void request(long long seq) {
    cancelSeq().store(seq, std::memory_order_release);
    if (wakeEvent()) SetEvent(wakeEvent());
}

// 主线程开始执行某条命令前调用：记录当前命令的序号。
inline void beginCommand(long long seq) {
    currentSeq().store(seq, std::memory_order_release);
}

// 当前命令是否在收到 cancel 之前发出。cancel 序号更大说明它针对本命令。
inline bool isCurrentCancelled() {
    return currentSeq().load(std::memory_order_acquire) < cancelSeq().load(std::memory_order_acquire);
}

// 可被 cancel 立即唤醒的等待（auto-reset 事件）。返回 true 表示因取消而中止。
// 旧的 cancel 可能让事件处于已置位状态，所以被事件唤醒后要重新核对取消状态
// 与剩余时间，不能把一次“空唤醒”当成睡满，否则会漏掉本步的延迟。
inline bool waitMs(int ms) {
    if (isCurrentCancelled()) return true;
    if (ms <= 0) return false;
    const ULONGLONG deadline = GetTickCount64() + static_cast<ULONGLONG>(ms);
    HANDLE event = wakeEvent();
    for (;;) {
        if (isCurrentCancelled()) return true;
        const ULONGLONG now = GetTickCount64();
        if (now >= deadline) return false;
        const DWORD remain = static_cast<DWORD>(deadline - now);
        if (!event) {
            Sleep(remain);
            return isCurrentCancelled();
        }
        WaitForSingleObject(event, remain);
    }
}

} // namespace cancellation
