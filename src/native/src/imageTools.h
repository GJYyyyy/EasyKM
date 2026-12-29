#pragma once

#include <nlohmann/json.hpp>

#include <cstdint>
#include <string>
#include <vector>

// 基于 OpenCV 的屏幕区域取图 / 图片比较 / 模板查找。
// 抓屏与定格位图读取统一复用 screenColor（GDI），所有文件路径按 UTF-8 处理以支持中文目录。
namespace imageTools {

// 实时截取屏幕闭区间 [x1, x2] × [y1, y2]，保存为 PNG（不含 alpha，24 位 RGB）。
// 成功返回 { ok:true, width, height }；失败返回 { ok:false, error }。
nlohmann::json frozenRegionToPng(int x1, int y1, int x2, int y2, const std::string& utf8Path);

// 实时截取屏幕 [x, x+width) × [y, y+height)，保存为 PNG。
nlohmann::json captureRegionToPng(int x, int y, int width, int height, const std::string& utf8Path);

// 比较两张 PNG 图片：
//   equal   —— 尺寸相同且像素逐点完全一致；
//   sameSize —— 尺寸相同；
//   score   —— 相似度 0~100（同尺寸时归一化相关系数 ×100，不同尺寸为 0）。
// engine: opencv（默认，OpenCV matchTemplate）/ native（自研 NCC 实现）。
// 失败（读图失败等）返回 { ok:false, error }。
nlohmann::json compareImages(const std::string& utf8PathA, const std::string& utf8PathB,
                             const std::string& engine = "opencv");

// 在屏幕闭区间 [x1, x2] × [y1, y2] 内查找模板图（PNG）：
// 返回按从上到下、从左到右顺序第一个得分 >= thresholdPercent 的位置；
// 返回 { ok:true, found, x, y, score, width, height }，其中 x/y 为相对区域左上角的偏移，
// width/height 为模板尺寸，score 为命中位置（未命中时为区域最高分）的相似度 0~100。
// engine: opencv（默认，OpenCV matchTemplate）/ native（自研 NCC 粗到精匹配）。
// 模板大于区域等用法错误返回 { ok:false, code, error }。
nlohmann::json findTemplateInRegion(int x1, int y1, int x2, int y2,
                                    const std::string& utf8TemplatePath, double thresholdPercent,
                                    const std::string& engine = "opencv");

// 把图片文件解码为 top-down BGRA 像素（供 OCR 使用）。
bool decodeImageFileToBgra(const std::string& utf8Path,
                           std::vector<uint8_t>& out, int& width, int& height, std::string& error);

} // namespace imageTools
