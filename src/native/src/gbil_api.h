#pragma once

// gbil DLL 动态加载层。
//
// 为什么不用 gbil.h + 静态链接 gbild64.lib：
// 静态链接的 DLL 在进程入口点之前由 Windows 加载器加载，若 DLL 的 DllMain
// 在目标机器上 fail-fast（0xc0000409），进程会在 main() 之前崩溃，主进程
// 完全没机会降级到 Win32。
//
// 改为运行时 LoadLibrary + GetProcAddress 后，"危险的加载动作"被隔离：
// 主进程可先派一个探针子进程去加载，探针崩了不影响主进程，主进程据此
// 静默降级。只有探针确认 DLL 可安全加载后，主进程才真正 LoadLibrary。

#include <windows.h>

// 函数指针类型：签名与 gbil.h 保持一致（__stdcall，返回 int）。
// 硬件强相关的函数也放进来，只有探针与主进程内部会用到，不暴露给 Electron。
struct GbilApi {
    int (__stdcall *opendevice)(int) = nullptr;
    int (__stdcall *opendevicebyid)(int, int) = nullptr;
    int (__stdcall *opendevicebypath)(const char*) = nullptr;
    int (__stdcall *isconnected)(void) = nullptr;
    int (__stdcall *closedevice)(void) = nullptr;
    int (__stdcall *setspeed)(int) = nullptr;
    int (__stdcall *resetdevice)(void) = nullptr;
    char* (__stdcall *getmodel)(void) = nullptr;
    char* (__stdcall *getserialnumber)(void) = nullptr;
    char* (__stdcall *getproductiondate)(void) = nullptr;
    char* (__stdcall *getfirmwareversion)(void) = nullptr;

    int (__stdcall *presskeybyname)(const char*) = nullptr;
    int (__stdcall *presskeybyvalue)(int) = nullptr;
    int (__stdcall *releasekeybyname)(const char*) = nullptr;
    int (__stdcall *releasekeybyvalue)(int) = nullptr;
    int (__stdcall *pressandreleasekeybyname)(const char*) = nullptr;
    int (__stdcall *pressandreleasekeybyvalue)(int) = nullptr;
    int (__stdcall *iskeypressedbyname)(const char*) = nullptr;
    int (__stdcall *iskeypressedbyvalue)(int) = nullptr;
    int (__stdcall *releaseallkey)(void) = nullptr;
    int (__stdcall *inputstring)(const char*) = nullptr;
    int (__stdcall *getcapslock)(void) = nullptr;
    int (__stdcall *getnumlock)(void) = nullptr;
    int (__stdcall *setcasesensitive)(int) = nullptr;
    int (__stdcall *setpresskeydelay)(int, int) = nullptr;
    int (__stdcall *setinputstringintervaltime)(int, int) = nullptr;

    int (__stdcall *pressmousebutton)(int) = nullptr;
    int (__stdcall *releasemousebutton)(int) = nullptr;
    int (__stdcall *pressandreleasemousebutton)(int) = nullptr;
    int (__stdcall *ismousebuttonpressed)(int) = nullptr;
    int (__stdcall *releaseallmousebutton)(void) = nullptr;
    int (__stdcall *movemouserelative)(int, int) = nullptr;
    int (__stdcall *movemouseto)(int, int) = nullptr;
    int (__stdcall *getmousex)(void) = nullptr;
    int (__stdcall *getmousey)(void) = nullptr;
    int (__stdcall *setmouseposition)(int, int) = nullptr;
    int (__stdcall *movemousewheel)(int) = nullptr;
    int (__stdcall *setpressmousebuttondelay)(int, int) = nullptr;
    int (__stdcall *setmousemovementdelay)(int, int) = nullptr;
    int (__stdcall *setmousemovementspeed)(int) = nullptr;
    int (__stdcall *setmousemovementmode)(int) = nullptr;

    HMODULE module = nullptr;
};

// 全局唯一的 API 表。
GbilApi& gbilApi();

// 在当前进程加载 gbild64.dll 并解析全部函数指针。
// 返回 true 表示全部就绪；false 表示 DLL 不存在或缺少导出函数。
// 注意：如果 DLL 的 DllMain 崩溃，本函数不会返回——这正是要用探针隔离的原因。
bool loadGbilDll();

// 释放 DLL。调用前应确保已 closedevice()。
void unloadGbilDll();
