#pragma once

#include <string>

// 统一的键鼠控制后端接口。
// gbil 后端与 Win32 后端实现同一套接口，Electron 侧对底层无感。
class Backend {
public:
    virtual ~Backend() = default;
    virtual const char* name() const = 0;

    // ── 键盘操作 ──────────────────────────────────────────
    virtual int presskeybyname(const std::string& key) = 0;
    virtual int presskeybyvalue(int key) = 0;
    virtual int releasekeybyname(const std::string& key) = 0;
    virtual int releasekeybyvalue(int key) = 0;
    virtual int pressandreleasekeybyname(const std::string& key) = 0;
    virtual int pressandreleasekeybyvalue(int key) = 0;
    virtual int iskeypressedbyname(const std::string& key) = 0;
    virtual int iskeypressedbyvalue(int key) = 0;
    virtual int releaseallkey() = 0;
    virtual int inputstring(const std::string& str) = 0;
    virtual int getcapslock() = 0;
    virtual int getnumlock() = 0;

    // ── 键盘参数 ──────────────────────────────────────────
    virtual int setcasesensitive(int cs) = 0;
    virtual int setpresskeydelay(int mind, int maxd) = 0;
    virtual int setinputstringintervaltime(int mind, int maxd) = 0;

    // ── 鼠标操作 ──────────────────────────────────────────
    virtual int pressmousebutton(int mbtn) = 0;
    virtual int releasemousebutton(int mbtn) = 0;
    virtual int pressandreleasemousebutton(int mbtn) = 0;
    virtual int ismousebuttonpressed(int mbtn) = 0;
    virtual int releaseallmousebutton() = 0;
    virtual int movemouserelative(int x, int y) = 0;
    virtual int movemouseto(int x, int y) = 0;
    virtual int getmousex() = 0;
    virtual int getmousey() = 0;
    virtual int setmouseposition(int x, int y) = 0;
    virtual int movemousewheel(int z) = 0;

    // ── 鼠标参数 ──────────────────────────────────────────
    virtual int setpressmousebuttondelay(int mind, int maxd) = 0;
    virtual int setmousemovementdelay(int mind, int maxd) = 0;
    virtual int setmousemovementspeed(int speedvalue) = 0;
    // 鼠标移动模式：1 直线、2 贝塞尔曲线、3 极速（作用于 movemouseto）。
    virtual int setmousemovementmode(int mode) = 0;
};

Backend* createGbilBackend();
Backend* createWin32Backend();
