#pragma once

#include <nlohmann/json.hpp>

#include <cstdint>
#include <string>
#include <vector>

namespace screenColor {

// 读取虚拟屏幕坐标 (x, y) 处的像素颜色（实时取屏幕，不依赖定格位图）。
// 取色属于读屏幕像素，与 gbil/win32 键鼠后端无关，故独立于 Backend 抽象。
// 成功返回 { r, g, b, a }（GDI 无 alpha 通道，a 固定 255）；
// 失败返回 { ok:false, error }（坐标无效或受保护画面如独占全屏/DRM）。
nlohmann::json getPixel(int x, int y);

// 读取虚拟桌面在物理像素坐标系中的边界（native 已声明 Per-Monitor V2 DPI 感知）。
// 用于取色窗口未截屏时的占位比例，避免与 Electron DIP 尺寸混用。
// 成功返回 { ok:true, originX, originY, width, height }；失败返回 { ok:false, error }。
nlohmann::json getVirtualScreen();

// ── 定格位图（全屏抓取一次，后续取色/放大镜都读这份快照） ──
// 用途：鼠标 hover 会改变点位颜色，先定格再取色才能拿到 hover 前的原始像素。
// 抓整个虚拟桌面到内存位图；多屏时虚拟桌面原点可能为负（originX/originY）。
// 成功返回 { ok:true, width, height, originX, originY }；失败返回 { ok:false, error }。
nlohmann::json freezeScreen();

// 只抓虚拟桌面内的指定矩形区域（用于按窗口矩形裁剪截屏）。
// 区域会裁剪到虚拟桌面范围内；成功返回裁剪后的实际 originX/originY/width/height。
nlohmann::json freezeScreenRegion(int x, int y, int width, int height);

// 从定格位图读取虚拟屏幕坐标 (x, y) 处的像素。必须先调用 freezeScreen()。
// 成功返回 { r, g, b, a }；失败返回 { ok:false, error }。
nlohmann::json getFrozenPixel(int x, int y);

// 取准星周围 (2*radius+1) 方阵的像素，扁平化为 [r,g,b,a, ...] 供渲染层画放大镜。
// 返回 { width, height, data:[...], originX, originY }；失败返回 { ok:false, error }。
nlohmann::json getFrozenRegion(int x, int y, int radius);

// 把定格全屏位图缩放成整体视图，供 UI 展示准星位置并点击定位。
// maxWidth/maxHeight 为缩略图的最大边；返回
// { ok:true, width, height, data:[r,g,b,a, ...], originX, originY, fullWidth, fullHeight }；
// 失败返回 { ok:false, error }。
nlohmann::json getFrozenOverview(int maxWidth, int maxHeight);

// 释放定格位图占用的 GDI 对象。可重复调用。
nlohmann::json unfreezeScreen();

// ── 原始像素读取（供 PNG 保存 / OCR / 图片匹配复用同一套抓屏与定格位图） ──
// 把屏幕矩形 [x, x+width) × [y, y+height) 抓为 top-down BGRA 像素（每像素 B,G,R,A，A 固定 255）。
// 区域必须完整位于虚拟桌面内（调用方先按 getvirtualscreen 校验）；失败返回 false 并写 error。
bool captureScreenBgra(int x, int y, int width, int height,
                       std::vector<uint8_t>& out, std::string& error);

// 读取定格位图中屏幕坐标闭区间 [x1, x2] × [y1, y2] 的 BGRA 像素。
// 须先 freezeScreen/freezeScreenRegion，且区域完整位于快照内；失败返回 false 并写 error。
bool readFrozenBgra(int x1, int y1, int x2, int y2,
                    std::vector<uint8_t>& out, int& outWidth, int& outHeight, std::string& error);

} // namespace screenColor
