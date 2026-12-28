#include "screenColor.h"

#define NOMINMAX
#include <windows.h>

#include <algorithm>
#include <cstdint>
#include <vector>

namespace screenColor {

namespace {

// 定格位图的进程级状态。取色窗口打开期间只保留一份快照。
HDC g_frozenDc = nullptr;
HBITMAP g_frozenBitmap = nullptr;
HGDIOBJ g_frozenOldObj = nullptr;
int g_originX = 0;
int g_originY = 0;
int g_width = 0;
int g_height = 0;

void releaseFrozen() {
    if (g_frozenDc && g_frozenOldObj) {
        SelectObject(g_frozenDc, g_frozenOldObj);
    }
    if (g_frozenBitmap) {
        DeleteObject(g_frozenBitmap);
        g_frozenBitmap = nullptr;
    }
    if (g_frozenDc) {
        DeleteDC(g_frozenDc);
        g_frozenDc = nullptr;
    }
    g_frozenOldObj = nullptr;
    g_originX = 0;
    g_originY = 0;
    g_width = 0;
    g_height = 0;
}

nlohmann::json colorAt(HDC dc, int x, int y) {
    COLORREF color = GetPixel(dc, x, y);
    if (color == CLR_INVALID) {
        return { { "ok", false },
                 { "error", "GetPixel failed (invalid coordinate or protected surface)" } };
    }
    return {
        { "r", static_cast<int>(GetRValue(color)) },
        { "g", static_cast<int>(GetGValue(color)) },
        { "b", static_cast<int>(GetBValue(color)) },
        { "a", 255 },
    };
}

} // namespace

nlohmann::json getPixel(int x, int y) {
    HDC hdc = GetDC(nullptr);
    if (!hdc) {
        return { { "ok", false }, { "error", "GetDC failed" } };
    }
    nlohmann::json result = colorAt(hdc, x, y);
    ReleaseDC(nullptr, hdc);
    return result;
}

nlohmann::json getVirtualScreen() {
    const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
    const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
    const int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    const int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
    if (vw <= 0 || vh <= 0) {
        return { { "ok", false }, { "error", "invalid virtual screen size" } };
    }
    return {
        { "ok", true },
        { "originX", vx },
        { "originY", vy },
        { "width", vw },
        { "height", vh },
    };
}

nlohmann::json freezeScreen() {
    const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
    const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
    const int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    const int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
    return freezeScreenRegion(vx, vy, vw, vh);
}

nlohmann::json freezeScreenRegion(int x, int y, int width, int height) {
    releaseFrozen();
    if (width <= 0 || height <= 0) {
        return { { "ok", false }, { "error", "invalid capture region size" } };
    }

    // 虚拟桌面：主屏在左侧时副屏坐标可能为负，必须按 virtual screen 原点取。
    const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
    const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
    const int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    const int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
    if (vw <= 0 || vh <= 0) {
        return { { "ok", false }, { "error", "invalid virtual screen size" } };
    }

    // 与虚拟桌面求交；窗口部分移出屏幕时只截可见部分，原点同步修正。
    const int left = std::max(x, vx);
    const int top = std::max(y, vy);
    const int right = std::min(x + width, vx + vw);
    const int bottom = std::min(y + height, vy + vh);
    if (right <= left || bottom <= top) {
        return { { "ok", false }, { "error", "capture region outside virtual screen" } };
    }
    const int cw = right - left;
    const int ch = bottom - top;

    HDC screenDc = GetDC(nullptr);
    if (!screenDc) {
        return { { "ok", false }, { "error", "GetDC failed" } };
    }

    HDC memDc = CreateCompatibleDC(screenDc);
    HBITMAP bitmap = CreateCompatibleBitmap(screenDc, cw, ch);
    if (!memDc || !bitmap) {
        if (memDc) DeleteDC(memDc);
        if (bitmap) DeleteObject(bitmap);
        ReleaseDC(nullptr, screenDc);
        return { { "ok", false }, { "error", "CreateCompatibleDC/Bitmap failed" } };
    }

    HGDIOBJ old = SelectObject(memDc, bitmap);
    // CAPTUREBLT 用于包含分层窗口；独占全屏/DirectX/DRM 仍可能取到黑屏，属机制限制。
    BOOL ok = BitBlt(memDc, 0, 0, cw, ch, screenDc, left, top, SRCCOPY | CAPTUREBLT);
    ReleaseDC(nullptr, screenDc);

    if (!ok) {
        SelectObject(memDc, old);
        DeleteObject(bitmap);
        DeleteDC(memDc);
        return { { "ok", false }, { "error", "BitBlt failed (protected surface?)" } };
    }

    // 位图必须保持选中状态，GetPixel 才能读到它；还原留到 unfreeze 时做。
    g_frozenDc = memDc;
    g_frozenBitmap = bitmap;
    g_frozenOldObj = old;
    g_originX = left;
    g_originY = top;
    g_width = cw;
    g_height = ch;

    return {
        { "ok", true },
        { "width", cw },
        { "height", ch },
        { "originX", left },
        { "originY", top },
    };
}

nlohmann::json getFrozenPixel(int x, int y) {
    if (!g_frozenDc || !g_frozenBitmap) {
        return { { "ok", false }, { "error", "screen not frozen" } };
    }
    // 屏幕坐标 → 位图坐标：减去虚拟桌面原点（原点可能为负）。
    const int bx = x - g_originX;
    const int by = y - g_originY;
    if (bx < 0 || by < 0 || bx >= g_width || by >= g_height) {
        return { { "ok", false }, { "error", "coordinate outside frozen screen" } };
    }
    return colorAt(g_frozenDc, bx, by);
}

nlohmann::json getFrozenRegion(int x, int y, int radius) {
    if (!g_frozenDc || !g_frozenBitmap) {
        return { { "ok", false }, { "error", "screen not frozen" } };
    }
    radius = std::clamp(radius, 1, 32);
    const int side = radius * 2 + 1;

    // 以 (x, y) 为中心取方阵；越界部分用黑色补齐，保证返回尺寸恒定。
    std::vector<uint8_t> data(static_cast<size_t>(side) * side * 4, 0);
    for (int row = 0; row < side; ++row) {
        for (int col = 0; col < side; ++col) {
            const int bx = x - g_originX + (col - radius);
            const int by = y - g_originY + (row - radius);
            if (bx < 0 || by < 0 || bx >= g_width || by >= g_height) continue;
            COLORREF color = GetPixel(g_frozenDc, bx, by);
            if (color == CLR_INVALID) continue;
            const size_t offset = (static_cast<size_t>(row) * side + col) * 4;
            data[offset] = static_cast<uint8_t>(GetRValue(color));
            data[offset + 1] = static_cast<uint8_t>(GetGValue(color));
            data[offset + 2] = static_cast<uint8_t>(GetBValue(color));
            data[offset + 3] = 255;
        }
    }

    nlohmann::json arr = nlohmann::json::array();
    for (uint8_t value : data) arr.push_back(value);

    return {
        { "width", side },
        { "height", side },
        { "data", std::move(arr) },
        { "originX", g_originX },
        { "originY", g_originY },
    };
}

nlohmann::json getFrozenOverview(int maxWidth, int maxHeight) {
    if (!g_frozenDc || !g_frozenBitmap) {
        return { { "ok", false }, { "error", "screen not frozen" } };
    }

    maxWidth = std::clamp(maxWidth, 32, 1600);
    maxHeight = std::clamp(maxHeight, 32, 1200);
    const double scale = std::min(
        static_cast<double>(maxWidth) / g_width,
        static_cast<double>(maxHeight) / g_height);
    const int ow = std::max(1, static_cast<int>(g_width * scale));
    const int oh = std::max(1, static_cast<int>(g_height * scale));

    HDC screenDc = GetDC(nullptr);
    if (!screenDc) {
        return { { "ok", false }, { "error", "GetDC failed" } };
    }
    HDC memDc = CreateCompatibleDC(screenDc);
    HBITMAP bitmap = CreateCompatibleBitmap(screenDc, ow, oh);
    if (!memDc || !bitmap) {
        if (memDc) DeleteDC(memDc);
        if (bitmap) DeleteObject(bitmap);
        ReleaseDC(nullptr, screenDc);
        return { { "ok", false }, { "error", "CreateCompatibleDC/Bitmap failed" } };
    }
    HGDIOBJ old = SelectObject(memDc, bitmap);
    SetStretchBltMode(memDc, COLORONCOLOR);
    BOOL ok = StretchBlt(memDc, 0, 0, ow, oh, g_frozenDc, 0, 0, g_width, g_height, SRCCOPY);

    std::vector<uint8_t> data(static_cast<size_t>(ow) * oh * 4, 0);
    if (ok) {
        BITMAPINFO bi{};
        bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bi.bmiHeader.biWidth = ow;
        bi.bmiHeader.biHeight = -oh; // top-down，第一行对应屏幕顶部
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB;
        ok = GetDIBits(memDc, bitmap, 0, oh, data.data(), &bi, DIB_RGB_COLORS) != 0;
    }

    SelectObject(memDc, old);
    DeleteObject(bitmap);
    DeleteDC(memDc);
    ReleaseDC(nullptr, screenDc);

    if (!ok) {
        return { { "ok", false }, { "error", "StretchBlt/GetDIBits failed" } };
    }

    // GDI 32bpp 输出为 BGRA，转成渲染层直接可用的 RGBA。
    for (size_t i = 0; i < data.size(); i += 4) {
        const uint8_t b = data[i];
        data[i] = data[i + 2];
        data[i + 2] = b;
        data[i + 3] = 255;
    }

    nlohmann::json arr = nlohmann::json::array();
    for (uint8_t value : data) arr.push_back(value);

    return {
        { "ok", true },
        { "width", ow },
        { "height", oh },
        { "data", std::move(arr) },
        { "originX", g_originX },
        { "originY", g_originY },
        { "fullWidth", g_width },
        { "fullHeight", g_height },
    };
}

nlohmann::json unfreezeScreen() {
    releaseFrozen();
    return { { "ok", true } };
}

// ── 原始像素读取 ─────────────────────────────────────────────
namespace {

// 把指定 DC 的 (sx, sy, w, h) 拷到 32bpp top-down BGRA 数组；A 固定 255。
bool readDcBgra(HDC srcDc, int sx, int sy, int w, int h,
                std::vector<uint8_t>& out, std::string& error) {
    if (!srcDc) {
        error = "source DC unavailable";
        return false;
    }
    if (w <= 0 || h <= 0) {
        error = "invalid region size";
        return false;
    }
    HDC memDc = CreateCompatibleDC(srcDc);
    HBITMAP bitmap = CreateCompatibleBitmap(srcDc, w, h);
    if (!memDc || !bitmap) {
        if (memDc) DeleteDC(memDc);
        if (bitmap) DeleteObject(bitmap);
        error = "CreateCompatibleDC/Bitmap failed";
        return false;
    }
    HGDIOBJ old = SelectObject(memDc, bitmap);
    BOOL ok = BitBlt(memDc, 0, 0, w, h, srcDc, sx, sy, SRCCOPY);
    std::vector<uint8_t> data(static_cast<size_t>(w) * h * 4, 0);
    if (ok) {
        BITMAPINFO bi{};
        bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bi.bmiHeader.biWidth = w;
        bi.bmiHeader.biHeight = -h; // top-down，第一行对应屏幕顶部
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB;
        ok = GetDIBits(memDc, bitmap, 0, static_cast<UINT>(h), data.data(), &bi, DIB_RGB_COLORS) != 0;
    }
    SelectObject(memDc, old);
    DeleteObject(bitmap);
    DeleteDC(memDc);
    if (!ok) {
        error = "BitBlt/GetDIBits failed (protected surface?)";
        return false;
    }
    // GDI 32bpp 输出为 BGRA 且 alpha 不保证为 255，这里统一补满不透明。
    for (size_t i = 3; i < data.size(); i += 4) data[i] = 255;
    out = std::move(data);
    return true;
}

} // namespace

bool captureScreenBgra(int x, int y, int width, int height,
                       std::vector<uint8_t>& out, std::string& error) {
    HDC screenDc = GetDC(nullptr);
    if (!screenDc) {
        error = "GetDC failed";
        return false;
    }
    // CAPTUREBLT 同 freeze：包含分层窗口；独占全屏 / DirectX / DRM 仍可能取到黑屏。
    const bool ok = readDcBgra(screenDc, x, y, width, height, out, error);
    ReleaseDC(nullptr, screenDc);
    return ok;
}

bool readFrozenBgra(int x1, int y1, int x2, int y2,
                    std::vector<uint8_t>& out, int& outWidth, int& outHeight, std::string& error) {
    if (!g_frozenDc || !g_frozenBitmap) {
        error = "screen not frozen";
        return false;
    }
    const int bx1 = std::min(x1, x2) - g_originX;
    const int by1 = std::min(y1, y2) - g_originY;
    const int bx2 = std::max(x1, x2) - g_originX;
    const int by2 = std::max(y1, y2) - g_originY;
    if (bx1 < 0 || by1 < 0 || bx2 >= g_width || by2 >= g_height) {
        error = "region outside frozen screen";
        return false;
    }
    const int w = bx2 - bx1 + 1;
    const int h = by2 - by1 + 1;
    if (!readDcBgra(g_frozenDc, bx1, by1, w, h, out, error)) return false;
    outWidth = w;
    outHeight = h;
    return true;
}

} // namespace screenColor
