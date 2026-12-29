#pragma once

#include <nlohmann/json.hpp>

#include <string>

// OCR 引擎：windows = Windows 内置 OCR（Windows.Media.Ocr，离线、随系统语言包提供）；
// tesseract = 随程序分发的 Tesseract 5（离线，语言包在 exe 同目录 tessdata）。
namespace ocrTools {

// 识别实时屏幕区域 [x, x+width) × [y, y+height) 内的文字。
// scale <= 0 时自动决定是否放大（小区域放大 2 倍提升小字识别率），1/2 为强制倍率。
// 成功返回 { ok:true, text: string|null, language, engine }：没有识别到文字时 text 为 null；
// 引擎不可用 / 抓屏失败等异常返回 { ok:false, code, error }。
nlohmann::json ocrRegion(int x, int y, int width, int height, int scale,
                         const std::string& engine = "windows");

// 识别指定图片文件内的文字（主要用于诊断/测试）。
nlohmann::json ocrFile(const std::string& utf8Path, int scale,
                       const std::string& engine = "windows");

// 查询可用 OCR 语言：{ ok:true, engine, languages:[{ tag, displayName }] }。
nlohmann::json languages(const std::string& engine = "windows");

} // namespace ocrTools
