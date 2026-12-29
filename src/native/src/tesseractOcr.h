#pragma once

#include <nlohmann/json.hpp>

#include <cstdint>
#include <string>
#include <vector>

// 第三方 Tesseract 5 OCR（离线，语言包放在程序目录的 tessdata 下）。
namespace tesseractOcr {

// 对 BGRA top-down 像素做 OCR。scale <= 0 时自动（小区域放大 2 倍），1/2 为强制倍率。
// 返回结构与 Windows OCR 一致：{ ok:true, text:string|null, language, scale, engine }。
nlohmann::json ocrBgra(const std::vector<uint8_t>& bgra, int width, int height, int scale);

// 列出 tessdata 目录中已安装的语言（训练数据文件名去掉 .traineddata）。
// 返回 { ok:true, engine:"tesseract", languages:[{ tag, displayName }] }；
// 语言包目录缺失时返回 { ok:false, code, error }。
nlohmann::json languages();

// 当前 tessdata 目录（优先环境变量 EASYKM_TESSDATA_DIR，其次 exe 同目录下的 tessdata）。
std::string tessdataDir();

} // namespace tesseractOcr
