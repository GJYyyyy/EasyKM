// easymkm-native
// 作为 Electron 主进程的子进程运行，通过 stdin/stdout 进行 JSON-RPC 通信。
// 启动时自动检测专用硬件：有则走 gbil 后端，无则静默降级到 Win32 SendInput 后端。
// 硬件相关命令（opendevice/isconnected/closedevice 等）在内部处理，不暴露给 Electron。

#include "backend.h"
#include "gbil.h"

#include <fmt/core.h>
#include <nlohmann/json.hpp>

#include <iostream>
#include <memory>
#include <string>

using json = nlohmann::json;

namespace {

std::unique_ptr<Backend> g_backend;

// 响应格式：{"id": <请求id>, "ok": true, "result": <值>}
//            {"id": <请求id>, "ok": false, "error": "<说明>"}
void respond(const json& id, bool ok, const json& payload) {
    json out;
    out["id"] = id;
    out["ok"] = ok;
    if (ok) out["result"] = payload;
    else out["error"] = payload;
    std::cout << out.dump() << std::endl;
}

int requireInt(const json& p, const char* key) {
    return p.at(key).get<int>();
}

std::string requireString(const json& p, const char* key) {
    return p.at(key).get<std::string>();
}

// 分派所有暴露的命令。返回 true 表示已处理。
bool dispatch(const std::string& method, const json& params, json& result) {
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
    if (method == "setcasesensitive")        { result = b.setcasesensitive(requireInt(params, "cs")); return true; }
    if (method == "setpresskeydelay")        { result = b.setpresskeydelay(requireInt(params, "mind"), requireInt(params, "maxd")); return true; }
    if (method == "setinputstringintervaltime"){result = b.setinputstringintervaltime(requireInt(params, "mind"), requireInt(params, "maxd")); return true; }

    // ── 鼠标操作 ──────────────────────────────────────────
    if (method == "pressmousebutton")        { result = b.pressmousebutton(requireInt(params, "mbtn")); return true; }
    if (method == "releasemousebutton")      { result = b.releasemousebutton(requireInt(params, "mbtn")); return true; }
    if (method == "pressandreleasemousebutton"){result = b.pressandreleasemousebutton(requireInt(params, "mbtn")); return true; }
    if (method == "ismousebuttonpressed")    { result = b.ismousebuttonpressed(requireInt(params, "mbtn")); return true; }
    if (method == "releaseallmousebutton")   { result = b.releaseallmousebutton(); return true; }
    if (method == "movemouserelative")       { result = b.movemouserelative(requireInt(params, "x"), requireInt(params, "y")); return true; }
    if (method == "movemouseto")             { result = b.movemouseto(requireInt(params, "x"), requireInt(params, "y")); return true; }
    if (method == "getmousex")               { result = b.getmousex(); return true; }
    if (method == "getmousey")               { result = b.getmousey(); return true; }
    if (method == "setmouseposition")        { result = b.setmouseposition(requireInt(params, "x"), requireInt(params, "y")); return true; }
    if (method == "movemousewheel")          { result = b.movemousewheel(requireInt(params, "z")); return true; }

    // ── 鼠标参数 ──────────────────────────────────────────
    if (method == "setpressmousebuttondelay"){ result = b.setpressmousebuttondelay(requireInt(params, "mind"), requireInt(params, "maxd")); return true; }
    if (method == "setmousemovementdelay")   { result = b.setmousemovementdelay(requireInt(params, "mind"), requireInt(params, "maxd")); return true; }
    if (method == "setmousemovementspeed")   { result = b.setmousemovementspeed(requireInt(params, "speedvalue")); return true; }

    return false;
}

} // namespace

int main() {
    // ── 硬件检测与后端选择 ────────────────────────────────
    bool hasDevice = false;
    const int openRet = ::opendevice(0);
    if (openRet == 1 && ::isconnected() != 0) {
        hasDevice = true;
    }

    if (hasDevice) {
        g_backend.reset(createGbilBackend());
        fmt::print(stderr, "[easymkm-native] backend: gbil (hardware detected)\n");
    } else {
        if (openRet == 1) ::closedevice();   // 打开了但没连上，确保释放
        g_backend.reset(createWin32Backend());
        fmt::print(stderr, "[easymkm-native] backend: win32 (no hardware, silently degraded)\n");
    }

    // 通知主进程后端已就绪
    json ready;
    ready["event"] = "ready";
    ready["backend"] = g_backend->name();
    std::cout << ready.dump() << std::endl;

    // ── stdin/stdout JSON-RPC 长驻循环 ────────────────────
    std::string line;
    while (std::getline(std::cin, line)) {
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

        const std::string method = req["method"].get<std::string>();
        const json id = req.value("id", json(nullptr));
        const json params = req.value("params", json::object());

        if (method == "shutdown") {
            respond(id, true, true);
            break;
        }

        json result;
        if (dispatch(method, params, result)) {
            respond(id, true, result);
        } else {
            respond(id, false, "unknown method: " + method);
        }
    }

    // ── 退出清理 ──────────────────────────────────────────
    if (hasDevice) {
        ::closedevice();
        fmt::print(stderr, "[easymkm-native] closedevice() called\n");
    }

    return 0;
}
