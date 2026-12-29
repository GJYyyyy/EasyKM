#include "tesseractOcr.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <tesseract/baseapi.h>
#include <tesseract/resultiterator.h>

#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace tesseractOcr {

namespace {

namespace fs = std::filesystem;

constexpr const char* kLanguage = "chi_sim+eng";

std::string wideToUtf8(const std::wstring& text) {
    if (text.empty()) return {};
    const int len = WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()),
                                        nullptr, 0, nullptr, nullptr);
    if (len <= 0) return {};
    std::string out(static_cast<size_t>(len), '\0');
    WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()),
                        out.data(), len, nullptr, nullptr);
    return out;
}

std::string moduleDir() {
    std::wstring buf(4096, L'\0');
    const DWORD n = GetModuleFileNameW(nullptr, buf.data(), static_cast<DWORD>(buf.size()));
    if (n == 0 || n >= buf.size()) return {};
    buf.resize(n);
    return wideToUtf8(fs::path(buf).parent_path().wstring());
}

bool isCjkCodePoint(uint32_t cp) {
    return (cp >= 0x3400 && cp <= 0x4DBF) || (cp >= 0x4E00 && cp <= 0x9FFF)
        || (cp >= 0xF900 && cp <= 0xFAFF) || (cp >= 0x20000 && cp <= 0x2A6DF);
}

bool decodeUtf8At(const std::string& text, size_t pos, uint32_t& cp, size_t& len) {
    if (pos >= text.size()) return false;
    const unsigned char c0 = static_cast<unsigned char>(text[pos]);
    if (c0 < 0x80) {
        cp = c0; len = 1; return true;
    }
    auto cont = [&](size_t offset) -> bool {
        return pos + offset < text.size()
            && (static_cast<unsigned char>(text[pos + offset]) & 0xC0) == 0x80;
    };
    if ((c0 >> 5) == 0x06 && cont(1)) {
        cp = ((c0 & 0x1F) << 6) | (static_cast<unsigned char>(text[pos + 1]) & 0x3F);
        len = 2; return true;
    }
    if ((c0 >> 4) == 0x0E && cont(1) && cont(2)) {
        cp = ((c0 & 0x0F) << 12)
            | ((static_cast<unsigned char>(text[pos + 1]) & 0x3F) << 6)
            | (static_cast<unsigned char>(text[pos + 2]) & 0x3F);
        len = 3; return true;
    }
    if ((c0 >> 3) == 0x1E && cont(1) && cont(2) && cont(3)) {
        cp = ((c0 & 0x07) << 18)
            | ((static_cast<unsigned char>(text[pos + 1]) & 0x3F) << 12)
            | ((static_cast<unsigned char>(text[pos + 2]) & 0x3F) << 6)
            | (static_cast<unsigned char>(text[pos + 3]) & 0x3F);
        len = 4; return true;
    }
    cp = 0; len = 1; return false;
}

// 去掉夹在两个汉字之间的 ASCII 空格（Tesseract 中文模型也常在汉字间插空格）。
std::string collapseCjkSpaces(const std::string& text) {
    std::string out;
    out.reserve(text.size());
    uint32_t prev = 0;
    size_t pos = 0;
    while (pos < text.size()) {
        uint32_t cp = 0;
        size_t len = 0;
        const bool valid = decodeUtf8At(text, pos, cp, len);
        if (!valid) {
            out.push_back(text[pos]);
            prev = 0;
            pos += 1;
            continue;
        }
        if (cp == ' ' && isCjkCodePoint(prev)) {
            uint32_t nextCp = 0;
            size_t nextLen = 0;
            if (decodeUtf8At(text, pos + len, nextCp, nextLen) && isCjkCodePoint(nextCp)) {
                pos += len;
                continue;
            }
        }
        out.append(text, pos, len);
        prev = cp;
        pos += len;
    }
    return out;
}

std::string trimText(const std::string& text) {
    size_t begin = 0;
    size_t end = text.size();
    auto isSpace = [](unsigned char c) {
        return c == ' ' || c == '\t' || c == '\r' || c == '\n';
    };
    while (begin < end && isSpace(static_cast<unsigned char>(text[begin]))) ++begin;
    while (end > begin && isSpace(static_cast<unsigned char>(text[end - 1]))) --end;
    return text.substr(begin, end - begin);
}

bool fileExists(const fs::path& path) {
    std::error_code ec;
    return fs::is_regular_file(path, ec);
}

std::string pathUtf8(const fs::path& path) {
    const std::u8string u8 = path.u8string();
    return std::string(reinterpret_cast<const char*>(u8.data()), u8.size());
}

struct EngineCache {
    std::mutex mutex;
    std::unique_ptr<tesseract::TessBaseAPI> api;
    std::string dir;
};

EngineCache& engineCache() {
    static EngineCache cache;
    return cache;
}

// 调用方需已持有 cache.mutex；失败时返回 nullptr 并填充 error。
tesseract::TessBaseAPI* acquireEngine(const std::string& dir, std::string& error) {
    EngineCache& cache = engineCache();
    if (cache.api && cache.dir == dir) return cache.api.get();
    cache.api.reset();

    if (dir.empty()) {
        error = "未找到 Tesseract 语言包目录（tessdata）";
        return nullptr;
    }
    const fs::path base = fs::u8path(dir);
    for (const char* lang : { "chi_sim.traineddata", "eng.traineddata" }) {
        if (!fileExists(base / lang)) {
            error = std::string("Tesseract 语言包缺失：") + pathUtf8(base / lang)
                + "。请确认程序目录的 tessdata 文件夹包含 chi_sim.traineddata 与 eng.traineddata";
            return nullptr;
        }
    }

    auto api = std::make_unique<tesseract::TessBaseAPI>();
    if (api->Init(dir.c_str(), kLanguage, tesseract::OEM_LSTM_ONLY) != 0) {
        error = "Tesseract 初始化失败（语言包目录：" + dir + "）";
        return nullptr;
    }
    api->SetPageSegMode(tesseract::PSM_SPARSE_TEXT);
    api->SetVariable("preserve_interword_spaces", "0");
    cache.api = std::move(api);
    cache.dir = dir;
    return cache.api.get();
}

} // namespace

std::string tessdataDir() {
    wchar_t buf[2048];
    const DWORD n = GetEnvironmentVariableW(L"EASYKM_TESSDATA_DIR", buf, 2048);
    if (n > 0 && n < 2048) {
        return wideToUtf8(fs::path(std::wstring(buf, n)).wstring());
    }
    const std::string exeDir = moduleDir();
    if (exeDir.empty()) return {};
    return pathUtf8(fs::u8path(exeDir) / "tessdata");
}

nlohmann::json ocrBgra(const std::vector<uint8_t>& bgra, int width, int height, int scale) {
    if (width <= 0 || height <= 0 || bgra.size() < static_cast<size_t>(width) * height * 4) {
        return { { "ok", false }, { "code", "invalid_region" }, { "error", "OCR 区域无效" } };
    }
    try {
        // 预处理：BGRA → BGR → 灰度；小区域按需 2× 放大；暗底亮字自动反色。
        cv::Mat bgraMat(height, width, CV_8UC4, const_cast<uint8_t*>(bgra.data()));
        cv::Mat bgr;
        cv::cvtColor(bgraMat, bgr, cv::COLOR_BGRA2BGR);
        cv::Mat gray;
        cv::cvtColor(bgr, gray, cv::COLOR_BGR2GRAY);

        int factor = scale;
        if (factor != 1 && factor != 2) {
            const bool small = (width < 520 && height < 420);
            const long long maxDim = 4096;
            const bool fits = static_cast<long long>(width) * 2 <= maxDim
                && static_cast<long long>(height) * 2 <= maxDim;
            factor = (small && fits) ? 2 : 1;
        }
        if (factor == 2) {
            cv::Mat resized;
            cv::resize(gray, resized, cv::Size(width * 2, height * 2), 0, 0, cv::INTER_CUBIC);
            gray = resized;
        }
        const double mean = cv::mean(gray)[0];
        if (mean < 110.0) {
            cv::bitwise_not(gray, gray);
        }
        if (!gray.isContinuous()) gray = gray.clone();

        const std::string dir = tessdataDir();
        EngineCache& cache = engineCache();
        std::lock_guard<std::mutex> lock(cache.mutex);
        std::string error;
        tesseract::TessBaseAPI* api = acquireEngine(dir, error);
        if (!api) {
            return {
                { "ok", false },
                { "code", "ocr_unavailable" },
                { "error", error },
                { "engine", "tesseract" },
            };
        }

        api->SetImage(gray.data, gray.cols, gray.rows, 1, static_cast<int>(gray.step));
        const int rc = api->Recognize(nullptr);
        if (rc != 0) {
            return {
                { "ok", false },
                { "code", "ocr_failed" },
                { "error", "Tesseract 识别失败（错误码 " + std::to_string(rc) + "）" },
                { "engine", "tesseract" },
            };
        }

        struct Line {
            int top;
            int left;
            std::string text;
        };
        std::vector<Line> lines;
        std::unique_ptr<tesseract::ResultIterator> it(api->GetIterator());
        if (it) {
            do {
                int x1 = 0, y1 = 0, x2 = 0, y2 = 0;
                if (!it->BoundingBox(tesseract::RIL_TEXTLINE, &x1, &y1, &x2, &y2)) continue;
                std::unique_ptr<char[]> raw(it->GetUTF8Text(tesseract::RIL_TEXTLINE));
                if (!raw) continue;
                std::string text = trimText(collapseCjkSpaces(std::string(raw.get())));
                if (text.empty()) continue;
                lines.push_back({ y1, x1, std::move(text) });
            } while (it->Next(tesseract::RIL_TEXTLINE));
        }
        std::stable_sort(lines.begin(), lines.end(), [](const Line& a, const Line& b) {
            if (a.top != b.top) return a.top < b.top;
            return a.left < b.left;
        });
        std::string joined;
        for (size_t i = 0; i < lines.size(); ++i) {
            if (i > 0) joined += "\n";
            joined += lines[i].text;
        }
        if (joined.empty()) {
            return {
                { "ok", true },
                { "text", nullptr },
                { "language", kLanguage },
                { "scale", factor },
                { "engine", "tesseract" },
            };
        }
        return {
            { "ok", true },
            { "text", joined },
            { "language", kLanguage },
            { "scale", factor },
            { "engine", "tesseract" },
        };
    } catch (const std::exception& e) {
        return {
            { "ok", false },
            { "code", "ocr_failed" },
            { "error", std::string("Tesseract OCR 识别失败：") + e.what() },
            { "engine", "tesseract" },
        };
    } catch (...) {
        return {
            { "ok", false },
            { "code", "ocr_failed" },
            { "error", "Tesseract OCR 识别失败（未知错误）" },
            { "engine", "tesseract" },
        };
    }
}

nlohmann::json languages() {
    const std::string dir = tessdataDir();
    nlohmann::json out = nlohmann::json::array();
    std::error_code ec;
    const fs::path base = fs::u8path(dir);
    if (dir.empty() || !fs::is_directory(base, ec)) {
        return {
            { "ok", false },
            { "code", "ocr_unavailable" },
            { "error", std::string("未找到 Tesseract 语言包目录：") + dir },
            { "engine", "tesseract" },
        };
    }
    for (const auto& entry : fs::directory_iterator(base, ec)) {
        if (ec) break;
        if (!entry.is_regular_file()) continue;
        const std::string name = pathUtf8(entry.path().filename());
        const std::string suffix = ".traineddata";
        if (name.size() <= suffix.size()) continue;
        if (name.compare(name.size() - suffix.size(), suffix.size(), suffix) != 0) continue;
        const std::string tag = name.substr(0, name.size() - suffix.size());
        out.push_back({ { "tag", tag }, { "displayName", tag } });
    }
    return { { "ok", true }, { "engine", "tesseract" }, { "languages", out } };
}

} // namespace tesseractOcr
