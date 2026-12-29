#include "ocrTools.h"
#include "imageTools.h"
#include "screenColor.h"
#include "tesseractOcr.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Globalization.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <winrt/Windows.Media.Ocr.h>
#include <winrt/Windows.Security.Cryptography.h>
#include <winrt/Windows.Storage.Streams.h>

#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>

namespace ocrTools {

namespace {

namespace imaging = winrt::Windows::Graphics::Imaging;
namespace ocr = winrt::Windows::Media::Ocr;
namespace globalization = winrt::Windows::Globalization;
namespace streams = winrt::Windows::Storage::Streams;
namespace crypto = winrt::Windows::Security::Cryptography;

bool ensureApartment() {
    static std::once_flag flag;
    static bool ok = false;
    std::call_once(flag, []() {
        try {
            winrt::init_apartment(winrt::apartment_type::multi_threaded);
            ok = true;
        } catch (const winrt::hresult_error& e) {
            // 已由其它模块以 STA 初始化（RPC_E_CHANGED_MODE）时继续尝试调用；其余错误视为不可用。
            ok = (e.code() == RPC_E_CHANGED_MODE);
        } catch (...) {
            ok = false;
        }
    });
    return ok;
}

ocr::OcrEngine createEngine(std::string& languageTag) {
    ocr::OcrEngine engine = nullptr;
    try {
        engine = ocr::OcrEngine::TryCreateFromUserProfileLanguages();
        if (engine) {
            languageTag = winrt::to_string(engine.RecognizerLanguage().LanguageTag());
            return engine;
        }
        for (const wchar_t* tag : { L"zh-Hans-CN", L"zh-Hans", L"en-US" }) {
            try {
                const globalization::Language lang(tag);
                engine = ocr::OcrEngine::TryCreateFromLanguage(lang);
                if (engine) {
                    languageTag = winrt::to_string(engine.RecognizerLanguage().LanguageTag());
                    return engine;
                }
            } catch (const winrt::hresult_error&) {
                // 该语言不可用，继续尝试下一种。
            }
        }
    } catch (const winrt::hresult_error&) {
        engine = nullptr;
    }
    return nullptr;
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

// Windows OCR 对中文常在相邻汉字之间插入空格（如「文 字 识 别」），
// 去掉位于两个汉字/汉字扩展区字符之间的 ASCII 空格，避免文本匹配被误伤；英文/数字间的空格保持不变。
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
                pos += len; // 跳过该空格
                continue;
            }
        }
        out.append(text, pos, len);
        prev = cp;
        pos += len;
    }
    return out;
}

nlohmann::json ensureEngine(nlohmann::json result, const std::string& engine) {
    if (result.is_object() && !result.contains("engine")) result["engine"] = engine;
    return result;
}

bool isKnownEngine(const std::string& engine) {
    return engine == "windows" || engine == "tesseract";
}

nlohmann::json invalidEngine(const std::string& engine) {
    return {
        { "ok", false },
        { "code", "invalid_engine" },
        { "error", "未知的 OCR 引擎：" + engine },
        { "engine", engine },
    };
}

nlohmann::json ocrBgra(const std::vector<uint8_t>& bgra, int width, int height, int scale) {
    if (width <= 0 || height <= 0 || bgra.size() < static_cast<size_t>(width) * height * 4) {
        return { { "ok", false }, { "code", "invalid_region" }, { "error", "OCR 区域无效" } };
    }
    if (!ensureApartment()) {
        return { { "ok", false }, { "code", "winrt_unavailable" }, { "error", "Windows OCR 组件不可用" } };
    }
    try {
        std::string languageTag;
        ocr::OcrEngine engine = createEngine(languageTag);
        if (!engine) {
            return {
                { "ok", false },
                { "code", "ocr_unavailable" },
                { "error", "未检测到可用的 Windows 内置 OCR 语言包，请在系统设置「时间和语言 → 语言和区域」中安装中文或英文语言包（含 OCR 组件）后重试" },
            };
        }
        const uint32_t maxDim = ocr::OcrEngine::MaxImageDimension();
        if (static_cast<uint32_t>(width) > maxDim || static_cast<uint32_t>(height) > maxDim) {
            return {
                { "ok", false },
                { "code", "region_too_large" },
                { "error", "OCR 区域尺寸超过系统上限（最大 " + std::to_string(maxDim) + " 像素）" },
            };
        }

        // 小区域放大 2 倍提升小字号识别率；强制 scale 或自动判断。
        int factor = scale;
        if (factor != 1 && factor != 2) {
            const bool small = (width < 520 && height < 420);
            const bool fits = static_cast<long long>(width) * 2 <= maxDim && static_cast<long long>(height) * 2 <= maxDim;
            factor = (small && fits) ? 2 : 1;
        }

        std::vector<uint8_t> pixels = bgra;
        int outW = width;
        int outH = height;
        if (factor == 2) {
            cv::Mat src(height, width, CV_8UC4);
            const size_t rowBytes = static_cast<size_t>(width) * 4;
            for (int y = 0; y < height; ++y) {
                std::memcpy(src.ptr(y), pixels.data() + static_cast<size_t>(y) * rowBytes, rowBytes);
            }
            cv::Mat dst;
            cv::resize(src, dst, cv::Size(width * 2, height * 2), 0, 0, cv::INTER_CUBIC);
            outW = dst.cols;
            outH = dst.rows;
            pixels.resize(static_cast<size_t>(outW) * outH * 4);
            for (int y = 0; y < outH; ++y) {
                std::memcpy(pixels.data() + static_cast<size_t>(y) * outW * 4, dst.ptr(y), static_cast<size_t>(outW) * 4);
            }
        }

        const streams::IBuffer buffer = crypto::CryptographicBuffer::CreateFromByteArray(
            winrt::array_view<const uint8_t>(pixels.data(), pixels.data() + pixels.size()));
        const imaging::SoftwareBitmap bitmap = imaging::SoftwareBitmap::CreateCopyFromBuffer(
            buffer, imaging::BitmapPixelFormat::Bgra8, outW, outH, imaging::BitmapAlphaMode::Premultiplied);
        const ocr::OcrResult result = engine.RecognizeAsync(bitmap).get();

        std::string joined;
        int lineCount = 0;
        for (const auto& line : result.Lines()) {
            std::string text = collapseCjkSpaces(winrt::to_string(line.Text()));
            while (!text.empty() && (text.back() == '\r' || text.back() == '\n' || text.back() == ' ' || text.back() == '\t')) {
                text.pop_back();
            }
            if (text.empty()) continue;
            if (lineCount > 0) joined += "\n";
            joined += text;
            lineCount += 1;
        }
        if (lineCount == 0 || joined.empty()) {
            return { { "ok", true }, { "text", nullptr }, { "language", languageTag }, { "scale", factor } };
        }
        return { { "ok", true }, { "text", joined }, { "language", languageTag }, { "scale", factor } };
    } catch (const winrt::hresult_error& e) {
        return {
            { "ok", false },
            { "code", "ocr_failed" },
            { "error", "Windows OCR 识别失败：" + winrt::to_string(e.message()) },
        };
    } catch (const std::exception& e) {
        return { { "ok", false }, { "code", "ocr_failed" }, { "error", std::string("OCR 识别失败：") + e.what() } };
    } catch (...) {
        return { { "ok", false }, { "code", "ocr_failed" }, { "error", "OCR 识别失败（未知错误）" } };
    }
}

} // namespace

nlohmann::json ocrRegion(int x, int y, int width, int height, int scale, const std::string& engine) {
    if (!isKnownEngine(engine)) return invalidEngine(engine);
    if (width <= 0 || height <= 0) {
        return ensureEngine({ { "ok", false }, { "code", "invalid_region" }, { "error", "OCR 区域宽高必须大于 0" } }, engine);
    }
    if (static_cast<long long>(width) * height > 120LL * 1024 * 1024) {
        return ensureEngine({ { "ok", false }, { "code", "region_too_large" }, { "error", "OCR 区域过大" } }, engine);
    }
    std::vector<uint8_t> bgra;
    std::string error;
    if (!screenColor::captureScreenBgra(x, y, width, height, bgra, error)) {
        return ensureEngine({ { "ok", false }, { "code", "capture_failed" }, { "error", "OCR 截屏失败：" + error } }, engine);
    }
    if (engine == "tesseract") return tesseractOcr::ocrBgra(bgra, width, height, scale);
    return ensureEngine(ocrBgra(bgra, width, height, scale), engine);
}

nlohmann::json ocrFile(const std::string& utf8Path, int scale, const std::string& engine) {
    if (!isKnownEngine(engine)) return invalidEngine(engine);
    std::vector<uint8_t> bgra;
    int width = 0;
    int height = 0;
    std::string error;
    if (!imageTools::decodeImageFileToBgra(utf8Path, bgra, width, height, error)) {
        return ensureEngine({ { "ok", false }, { "code", "invalid_image" }, { "error", error } }, engine);
    }
    if (engine == "tesseract") return tesseractOcr::ocrBgra(bgra, width, height, scale);
    return ensureEngine(ocrBgra(bgra, width, height, scale), engine);
}

nlohmann::json languages(const std::string& engine) {
    if (!isKnownEngine(engine)) return invalidEngine(engine);
    if (engine == "tesseract") return tesseractOcr::languages();
    nlohmann::json out = nlohmann::json::array();
    try {
        if (ensureApartment()) {
            for (const auto& lang : ocr::OcrEngine::AvailableRecognizerLanguages()) {
                out.push_back({
                    { "tag", winrt::to_string(lang.LanguageTag()) },
                    { "displayName", winrt::to_string(lang.DisplayName()) },
                });
            }
            return { { "ok", true }, { "engine", "windows" }, { "languages", out } };
        }
    } catch (const winrt::hresult_error& e) {
        return { { "ok", false }, { "error", winrt::to_string(e.message()) }, { "engine", "windows" } };
    } catch (...) {
    }
    return { { "ok", false }, { "error", "Windows OCR 不可用" }, { "engine", "windows" } };
}

} // namespace ocrTools
