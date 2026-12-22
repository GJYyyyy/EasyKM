#include "gbil_api.h"

#include <windows.h>

namespace {

GbilApi g_api;

// 从已加载的模块解析一个函数指针。
template <typename T>
void resolve(T& target, HMODULE mod, const char* name) {
    target = reinterpret_cast<T>(::GetProcAddress(mod, name));
}

} // namespace

GbilApi& gbilApi() { return g_api; }

bool loadGbilDll() {
    if (g_api.module) return true;   // 已加载过

    // 用 LOAD_WITH_ALTERED_SEARCH_PATH 时给完整路径更稳；这里 DLL 与 exe 同目录，
    // LoadLibraryA 默认搜索顺序会先查 exe 所在目录，符合打包布局。
    HMODULE mod = ::LoadLibraryA("gbild64.dll");
    if (!mod) return false;

    // 先解析到临时表，全部成功后再替换全局表，避免半初始化状态。
    GbilApi tmp;
    tmp.module = mod;

    resolve(tmp.opendevice, mod, "opendevice");
    resolve(tmp.opendevicebyid, mod, "opendevicebyid");
    resolve(tmp.opendevicebypath, mod, "opendevicebypath");
    resolve(tmp.isconnected, mod, "isconnected");
    resolve(tmp.closedevice, mod, "closedevice");
    resolve(tmp.setspeed, mod, "setspeed");
    resolve(tmp.resetdevice, mod, "resetdevice");
    resolve(tmp.getmodel, mod, "getmodel");
    resolve(tmp.getserialnumber, mod, "getserialnumber");
    resolve(tmp.getproductiondate, mod, "getproductiondate");
    resolve(tmp.getfirmwareversion, mod, "getfirmwareversion");

    resolve(tmp.presskeybyname, mod, "presskeybyname");
    resolve(tmp.presskeybyvalue, mod, "presskeybyvalue");
    resolve(tmp.releasekeybyname, mod, "releasekeybyname");
    resolve(tmp.releasekeybyvalue, mod, "releasekeybyvalue");
    resolve(tmp.pressandreleasekeybyname, mod, "pressandreleasekeybyname");
    resolve(tmp.pressandreleasekeybyvalue, mod, "pressandreleasekeybyvalue");
    resolve(tmp.iskeypressedbyname, mod, "iskeypressedbyname");
    resolve(tmp.iskeypressedbyvalue, mod, "iskeypressedbyvalue");
    resolve(tmp.releaseallkey, mod, "releaseallkey");
    resolve(tmp.inputstring, mod, "inputstring");
    resolve(tmp.getcapslock, mod, "getcapslock");
    resolve(tmp.getnumlock, mod, "getnumlock");
    resolve(tmp.setcasesensitive, mod, "setcasesensitive");
    resolve(tmp.setpresskeydelay, mod, "setpresskeydelay");
    resolve(tmp.setinputstringintervaltime, mod, "setinputstringintervaltime");

    resolve(tmp.pressmousebutton, mod, "pressmousebutton");
    resolve(tmp.releasemousebutton, mod, "releasemousebutton");
    resolve(tmp.pressandreleasemousebutton, mod, "pressandreleasemousebutton");
    resolve(tmp.ismousebuttonpressed, mod, "ismousebuttonpressed");
    resolve(tmp.releaseallmousebutton, mod, "releaseallmousebutton");
    resolve(tmp.movemouserelative, mod, "movemouserelative");
    resolve(tmp.movemouseto, mod, "movemouseto");
    resolve(tmp.getmousex, mod, "getmousex");
    resolve(tmp.getmousey, mod, "getmousey");
    resolve(tmp.setmouseposition, mod, "setmouseposition");
    resolve(tmp.movemousewheel, mod, "movemousewheel");
    resolve(tmp.setpressmousebuttondelay, mod, "setpressmousebuttondelay");
    resolve(tmp.setmousemovementdelay, mod, "setmousemovementdelay");
    resolve(tmp.setmousemovementspeed, mod, "setmousemovementspeed");
    resolve(tmp.setmousemovementmode, mod, "setmousemovementmode");

    // 核心操作函数缺任何一个都视为加载失败。
    const bool ok =
        tmp.opendevice && tmp.isconnected && tmp.closedevice &&
        tmp.presskeybyname && tmp.presskeybyvalue &&
        tmp.releasekeybyname && tmp.releasekeybyvalue &&
        tmp.pressandreleasekeybyname && tmp.pressandreleasekeybyvalue &&
        tmp.iskeypressedbyname && tmp.iskeypressedbyvalue &&
        tmp.releaseallkey && tmp.inputstring &&
        tmp.getcapslock && tmp.getnumlock && tmp.setcasesensitive &&
        tmp.setpresskeydelay && tmp.setinputstringintervaltime &&
        tmp.pressmousebutton && tmp.releasemousebutton &&
        tmp.pressandreleasemousebutton && tmp.ismousebuttonpressed &&
        tmp.releaseallmousebutton && tmp.movemouserelative &&
        tmp.movemouseto && tmp.getmousex && tmp.getmousey &&
        tmp.setmouseposition && tmp.movemousewheel &&
        tmp.setpressmousebuttondelay && tmp.setmousemovementdelay &&
        tmp.setmousemovementspeed && tmp.setmousemovementmode;

    if (!ok) {
        ::FreeLibrary(mod);
        return false;
    }

    g_api = tmp;
    return true;
}

void unloadGbilDll() {
    if (!g_api.module) return;
    ::FreeLibrary(g_api.module);
    g_api = GbilApi{};
}
