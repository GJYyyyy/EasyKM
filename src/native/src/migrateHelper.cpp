#include "migrateHelper.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>
#include <objbase.h>
#include <shlobj.h>
#include <shlguid.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cwchar>
#include <filesystem>
#include <fstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {

using std::wstring;

struct MigrateParams {
    wstring src;
    wstring dst;
    wstring exeRel;
    wstring stubName;
    wstring versionDir;
    wstring uninstallKey;
    wstring shortcutRoots;
    wstring logPath;
    wstring readyPath;
    DWORD pid = 0;
};

wstring envW(const wchar_t* name) {
    DWORD n = ::GetEnvironmentVariableW(name, nullptr, 0);
    if (n == 0) return L"";
    wstring out(n, L'\0');
    DWORD copied = ::GetEnvironmentVariableW(name, out.data(), n);
    if (copied == 0) return L"";
    out.resize(copied);
    return out;
}

wstring utf8ToWide(const std::string& text) {
    if (text.empty()) return L"";
    int n = ::MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0);
    if (n <= 0) return L"";
    wstring out(static_cast<size_t>(n), L'\0');
    ::MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), n);
    return out;
}

std::string wideToUtf8(const wstring& text) {
    if (text.empty()) return "";
    int n = ::WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0, nullptr, nullptr);
    if (n <= 0) return "";
    std::string out(static_cast<size_t>(n), '\0');
    ::WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), n, nullptr, nullptr);
    return out;
}

wstring quoteArg(const wstring& value) {
    return L"\"" + value + L"\"";
}

bool fileExists(const wstring& path) {
    return !path.empty() && ::GetFileAttributesW(path.c_str()) != INVALID_FILE_ATTRIBUTES;
}

bool dirExists(const wstring& path) {
    if (path.empty()) return false;
    DWORD attr = ::GetFileAttributesW(path.c_str());
    return attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_DIRECTORY) != 0;
}

void appendLog(const wstring& logPath, const std::string& message) {
    if (logPath.empty()) return;
    std::ofstream out(std::filesystem::path(logPath), std::ios::binary | std::ios::app);
    if (!out) return;
    SYSTEMTIME st{};
    ::GetLocalTime(&st);
    char ts[32];
    std::snprintf(ts, sizeof(ts), "%04d-%02d-%02d %02d:%02d:%02d ", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    out << ts << message << "\n";
}

void writeReadyMarker(const wstring& readyPath) {
    if (readyPath.empty()) return;
    HANDLE h = ::CreateFileW(readyPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_DELETE,
                             nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) ::CloseHandle(h);
}

bool waitProcessExit(DWORD pid, DWORD timeoutMs) {
    if (pid == 0) return true;
    HANDLE h = ::OpenProcess(SYNCHRONIZE, FALSE, pid);
    if (!h) return true; // 进程已经不存在
    DWORD wait = ::WaitForSingleObject(h, timeoutMs);
    ::CloseHandle(h);
    return wait == WAIT_OBJECT_0;
}

bool runRobocopy(const wstring& src, const wstring& dst, DWORD& exitCode) {
    wchar_t sysDir[MAX_PATH];
    UINT n = ::GetSystemDirectoryW(sysDir, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return false;
    wstring exe = wstring(sysDir) + L"\\robocopy.exe";
    wstring cmd = quoteArg(exe) + L" " + quoteArg(src) + L" " + quoteArg(dst) +
                  L" /E /COPY:DAT /DCOPY:DAT /R:3 /W:1 /NFL /NDL /NJH /NJS /NP";
    std::vector<wchar_t> buf(cmd.begin(), cmd.end());
    buf.push_back(L'\0');
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    if (!::CreateProcessW(exe.c_str(), buf.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW,
                          nullptr, nullptr, &si, &pi)) {
        return false;
    }
    ::WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 1;
    ::GetExitCodeProcess(pi.hProcess, &code);
    ::CloseHandle(pi.hThread);
    ::CloseHandle(pi.hProcess);
    exitCode = code;
    return true;
}

bool launchApp(const wstring& exePath, const wstring& workDir) {
    if (!fileExists(exePath)) return false;
    wstring cmd = quoteArg(exePath);
    std::vector<wchar_t> buf(cmd.begin(), cmd.end());
    buf.push_back(L'\0');
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_SHOWNORMAL;
    PROCESS_INFORMATION pi{};
    if (!::CreateProcessW(exePath.c_str(), buf.data(), nullptr, nullptr, FALSE, 0, nullptr,
                          workDir.empty() ? nullptr : workDir.c_str(), &si, &pi)) {
        return false;
    }
    ::CloseHandle(pi.hThread);
    ::CloseHandle(pi.hProcess);
    return true;
}

wstring knownFolder(REFKNOWNFOLDERID id) {
    PWSTR raw = nullptr;
    if (FAILED(::SHGetKnownFolderPath(id, 0, nullptr, &raw)) || !raw) return L"";
    wstring out(raw);
    ::CoTaskMemFree(raw);
    return out;
}

void collectLnk(const wstring& dir, bool recursive, std::vector<wstring>& out) {
    if (dir.empty()) return;
    std::error_code ec;
    if (!std::filesystem::exists(std::filesystem::path(dir), ec)) return;
    if (!recursive) {
        wstring candidate = dir;
        if (!candidate.empty() && candidate.back() != L'\\' && candidate.back() != L'/') candidate.push_back(L'\\');
        candidate += L"EasyKM.lnk";
        if (fileExists(candidate)) out.push_back(candidate);
        return;
    }
    std::filesystem::recursive_directory_iterator it(
        std::filesystem::path(dir), std::filesystem::directory_options::skip_permission_denied, ec);
    std::filesystem::recursive_directory_iterator end;
    while (!ec && it != end) {
        std::error_code fec;
        if (it->is_regular_file(fec) && _wcsicmp(it->path().filename().c_str(), L"EasyKM.lnk") == 0) {
            out.push_back(it->path().wstring());
        }
        it.increment(ec);
    }
}

bool updateOneShortcut(const wstring& lnkPath, const wstring& target, const wstring& workDir,
                       const wstring& icon, bool setIcon) {
    IShellLinkW* link = nullptr;
    HRESULT hr = ::CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                                    IID_IShellLinkW, reinterpret_cast<void**>(&link));
    if (FAILED(hr) || !link) return false;
    IPersistFile* file = nullptr;
    hr = link->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&file));
    if (FAILED(hr) || !file) {
        link->Release();
        return false;
    }
    bool ok = SUCCEEDED(file->Load(lnkPath.c_str(), STGM_READWRITE));
    if (ok) {
        ok = SUCCEEDED(link->SetPath(target.c_str()))
            && SUCCEEDED(link->SetWorkingDirectory(workDir.c_str()));
        if (ok && setIcon && !icon.empty()) {
            ok = SUCCEEDED(link->SetIconLocation(icon.c_str(), 0));
        }
        if (ok) ok = SUCCEEDED(file->Save(lnkPath.c_str(), TRUE));
    }
    file->Release();
    link->Release();
    return ok;
}

bool setRegString(HKEY key, const wchar_t* name, const wstring& value) {
    DWORD bytes = static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t));
    return ::RegSetValueExW(key, name, 0, REG_SZ, reinterpret_cast<const BYTE*>(value.c_str()), bytes) == ERROR_SUCCESS;
}

void updateRegistry(const MigrateParams& p, const wstring& root) {
    if (p.uninstallKey.empty()) return;
    HKEY key = nullptr;
    LONG open = ::RegOpenKeyExW(HKEY_CURRENT_USER, p.uninstallKey.c_str(), 0, KEY_SET_VALUE, &key);
    if (open == ERROR_FILE_NOT_FOUND) return; // 非 Squirrel 安装（测试/便携）时跳过
    if (open != ERROR_SUCCESS || !key) {
        throw std::runtime_error("打开卸载注册表项失败，错误码 " + std::to_string(open));
    }
    wstring icon = root + L"\\app.ico";
    wstring updateExe = root + L"\\Update.exe";
    bool ok = setRegString(key, L"DisplayIcon", icon)
           && setRegString(key, L"InstallLocation", root)
           && setRegString(key, L"UninstallString", quoteArg(updateExe) + L" --uninstall")
           && setRegString(key, L"QuietUninstallString", quoteArg(updateExe) + L" --uninstall -s");
    ::RegCloseKey(key);
    if (!ok) throw std::runtime_error("更新卸载注册表项失败");
}

void updateRegistration(const MigrateParams& p, const wstring& root) {
    wstring stub = root + L"\\" + p.stubName;
    wstring workDir = root + L"\\" + p.versionDir;
    wstring icon = root + L"\\app.ico";
    bool setIcon = fileExists(icon);

    std::vector<wstring> links;
    if (!p.shortcutRoots.empty()) {
        size_t start = 0;
        while (start <= p.shortcutRoots.size()) {
            size_t pos = p.shortcutRoots.find(L';', start);
            wstring part = pos == wstring::npos ? p.shortcutRoots.substr(start) : p.shortcutRoots.substr(start, pos - start);
            if (!part.empty()) collectLnk(part, true, links);
            if (pos == wstring::npos) break;
            start = pos + 1;
        }
    } else {
        collectLnk(knownFolder(FOLDERID_Programs), true, links);
        collectLnk(knownFolder(FOLDERID_Desktop), false, links);
        collectLnk(knownFolder(FOLDERID_PublicDesktop), false, links);
    }
    std::sort(links.begin(), links.end());
    links.erase(std::unique(links.begin(), links.end()), links.end());

    for (const wstring& lnk : links) {
        if (!updateOneShortcut(lnk, stub, workDir, icon, setIcon)) {
            throw std::runtime_error("更新快捷方式失败：" + wideToUtf8(lnk));
        }
        appendLog(p.logPath, "shortcut updated: " + wideToUtf8(lnk));
    }
    updateRegistry(p, root);
    if (!p.uninstallKey.empty()) appendLog(p.logPath, "registry updated");
}

MigrateParams readParams() {
    MigrateParams p;
    p.src = envW(L"EASYKM_MIGRATE_SRC");
    p.dst = envW(L"EASYKM_MIGRATE_DST");
    p.exeRel = envW(L"EASYKM_MIGRATE_EXE_REL");
    p.stubName = envW(L"EASYKM_MIGRATE_STUB");
    p.versionDir = envW(L"EASYKM_MIGRATE_VERSION_DIR");
    p.uninstallKey = envW(L"EASYKM_MIGRATE_UNINSTALL_KEY");
    p.shortcutRoots = envW(L"EASYKM_MIGRATE_SHORTCUT_ROOTS");
    p.logPath = envW(L"EASYKM_MIGRATE_LOG");
    p.readyPath = envW(L"EASYKM_MIGRATE_READY");
    p.pid = static_cast<DWORD>(_wtoi(envW(L"EASYKM_MIGRATE_PID").c_str()));
    if (p.stubName.empty()) p.stubName = L"EasyKM.exe";
    return p;
}

} // namespace

int runMigrationHelper() {
    MigrateParams p = readParams();
    const bool noUi = envW(L"EASYKM_MIGRATE_NO_UI") == L"1";
    HRESULT comInit = ::CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);

    appendLog(p.logPath, "start: " + wideToUtf8(p.src) + " -> " + wideToUtf8(p.dst));
    writeReadyMarker(p.readyPath);

    try {
        if (p.src.empty() || p.dst.empty() || p.exeRel.empty() || p.versionDir.empty()) {
            throw std::runtime_error("迁移参数不完整");
        }
        if (!waitProcessExit(p.pid, 90000)) {
            throw std::runtime_error("等待 EasyKM 退出超时");
        }
        // 等待旧进程完全释放单实例锁与文件句柄。
        ::Sleep(600);

        if (!fileExists(p.src + L"\\Update.exe")) {
            throw std::runtime_error("当前目录不是有效的安装目录（缺少 Update.exe）");
        }
        if (fileExists(p.dst)) {
            if (!dirExists(p.dst)) throw std::runtime_error("目标路径不是文件夹");
            std::error_code ec;
            bool empty = std::filesystem::is_empty(std::filesystem::path(p.dst), ec);
            if (ec || !empty) throw std::runtime_error("目标目录不是空目录");
        } else {
            std::error_code ec;
            std::filesystem::create_directories(std::filesystem::path(p.dst), ec);
            if (ec) throw std::runtime_error("创建目标目录失败");
        }

        DWORD rc = 0;
        if (!runRobocopy(p.src, p.dst, rc)) {
            throw std::runtime_error("启动 robocopy 失败");
        }
        if (rc >= 8) {
            throw std::runtime_error("复制安装文件失败（robocopy 退出码 " + std::to_string(rc) + "）");
        }

        wstring dstExe = p.dst + L"\\" + p.exeRel;
        if (!fileExists(dstExe)) {
            throw std::runtime_error("复制校验失败：新目录中缺少主程序");
        }

        updateRegistration(p, p.dst);

        // 先启动新位置的应用，再清理旧目录：复制与注册信息均已就绪，
        // 后续清理失败不会影响新应用运行。
        if (!launchApp(dstExe, p.dst + L"\\" + p.versionDir)) {
            throw std::runtime_error("启动新位置应用失败");
        }
        ::Sleep(400);

        bool removed = false;
        for (int i = 0; i < 8; ++i) {
            std::error_code ec;
            std::filesystem::remove_all(std::filesystem::path(p.src), ec);
            if (!ec && !fileExists(p.src)) {
                removed = true;
                break;
            }
            ::Sleep(400);
        }
        if (!removed) {
            appendLog(p.logPath, "warning: old directory cleanup failed: " + wideToUtf8(p.src));
        }

        appendLog(p.logPath, "success");
        ::Sleep(300);
        ::DeleteFileW(p.logPath.c_str());
        if (SUCCEEDED(comInit)) ::CoUninitialize();
        return 0;
    } catch (const std::exception& err) {
        wstring message = utf8ToWide(err.what());
        appendLog(p.logPath, std::string("failed: ") + err.what());
        try {
            if (fileExists(p.src + L"\\Update.exe")) updateRegistration(p, p.src);
        } catch (const std::exception& rollbackErr) {
            appendLog(p.logPath, std::string("rollback registration failed: ") + rollbackErr.what());
        }
        try {
            std::error_code ec;
            if (fileExists(p.dst)) std::filesystem::remove_all(std::filesystem::path(p.dst), ec);
        } catch (...) { /* ignore */ }
        wstring oldExe = p.src + L"\\" + p.exeRel;
        launchApp(oldExe, p.src + L"\\" + p.versionDir);
        if (!noUi) {
            wstring text = L"迁移安装目录失败：\r\n" + message + L"\r\n\r\n日志：" + p.logPath;
            ::MessageBoxW(nullptr, text.c_str(), L"EasyKM", MB_OK | MB_ICONERROR);
        }
        if (SUCCEEDED(comInit)) ::CoUninitialize();
        return 1;
    }
}
