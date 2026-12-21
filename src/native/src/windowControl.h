#pragma once

#include <nlohmann/json.hpp>

#include <string>

namespace windowControl {

// 顶层窗口枚举（按系统 Z 序）；返回 { ok:true, windows:[{ hwnd,title,className,pid,processName,rect:{x,y,width,height},minimized,maximized } ] }。
// 过滤不可见、cloaked、工具窗口、shell 桌面/任务栏与 EasyKM 自身窗口。
nlohmann::json listWindows();

// 查询单个窗口；失败返回 { ok:false, error }。
// rect 为可见外框（DWM extended frame bounds，物理像素），最小化时取还原后的位置。
nlohmann::json getWindowInfo(long long hwndValue);

// 激活并置前窗口（最小化时先恢复）；返回 { ok:true, active }。
nlohmann::json activateWindow(long long hwndValue);

// 移动/缩放窗口；hasWidth&&hasHeight 为 true 时同时调整尺寸，否则仅移动。
nlohmann::json moveWindow(long long hwndValue, int x, int y,
                          bool resize, int width, int height);

// state: "minimize" / "maximize" / "restore"。
nlohmann::json setWindowState(long long hwndValue, const std::string& state);

// 向窗口发送 WM_CLOSE（部分游戏会弹游戏内确认框）。
nlohmann::json closeWindow(long long hwndValue);

} // namespace windowControl
