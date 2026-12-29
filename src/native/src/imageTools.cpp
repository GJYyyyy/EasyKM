#include "imageTools.h"
#include "nativeImageMatch.h"
#include "screenColor.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <opencv2/core.hpp>
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>

#include <algorithm>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

namespace imageTools {

namespace {

namespace fs = std::filesystem;

std::wstring utf8ToWide(const std::string& text) {
    if (text.empty()) return {};
    const int len = MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0);
    if (len <= 0) return {};
    std::wstring out(static_cast<size_t>(len), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), len);
    return out;
}

fs::path toFsPath(const std::string& utf8Path) {
    return fs::path(utf8ToWide(utf8Path));
}

std::string utf8PathText(const std::string& utf8Path) {
    return utf8Path;
}

bool readFileBytes(const std::string& utf8Path, std::vector<uint8_t>& out, std::string& error) {
    const fs::path p = toFsPath(utf8Path);
    std::ifstream in(p, std::ios::binary | std::ios::ate);
    if (!in) {
        error = "无法读取图片文件：" + utf8PathText(utf8Path);
        return false;
    }
    const std::streamoff size = in.tellg();
    if (size <= 0) {
        error = "图片文件为空：" + utf8PathText(utf8Path);
        return false;
    }
    out.resize(static_cast<size_t>(size));
    in.seekg(0, std::ios::beg);
    if (!in.read(reinterpret_cast<char*>(out.data()), size)) {
        error = "读取图片文件失败：" + utf8PathText(utf8Path);
        return false;
    }
    return true;
}

bool writeFileBytes(const std::string& utf8Path, const std::vector<uint8_t>& data, std::string& error) {
    const fs::path p = toFsPath(utf8Path);
    std::error_code ec;
    if (p.has_parent_path()) fs::create_directories(p.parent_path(), ec);
    std::ofstream out(p, std::ios::binary | std::ios::trunc);
    if (!out) {
        error = "无法写入图片文件：" + utf8PathText(utf8Path);
        return false;
    }
    out.write(reinterpret_cast<const char*>(data.data()), static_cast<std::streamsize>(data.size()));
    if (!out) {
        error = "写入图片文件失败：" + utf8PathText(utf8Path);
        return false;
    }
    return true;
}

// BGRA top-down 原始像素 → 3 通道 BGR Mat（GDI 抓屏结果不含 alpha 语义）。
cv::Mat bgraToBgr(const std::vector<uint8_t>& bgra, int width, int height) {
    cv::Mat mat(height, width, CV_8UC4);
    const size_t rowBytes = static_cast<size_t>(width) * 4;
    for (int y = 0; y < height; ++y) {
        std::memcpy(mat.ptr(y), bgra.data() + static_cast<size_t>(y) * rowBytes, rowBytes);
    }
    cv::Mat bgr;
    cv::cvtColor(mat, bgr, cv::COLOR_BGRA2BGR);
    return bgr;
}

bool encodePng(const cv::Mat& bgr, std::vector<uint8_t>& out, std::string& error) {
    try {
        std::vector<uchar> buf;
        if (!cv::imencode(".png", bgr, buf)) {
            error = "PNG 编码失败";
            return false;
        }
        out.assign(buf.begin(), buf.end());
        return true;
    } catch (const std::exception& e) {
        error = std::string("PNG 编码失败：") + e.what();
        return false;
    }
}

bool decodeImageBgr(const std::string& utf8Path, cv::Mat& out, std::string& error) {
    std::vector<uint8_t> bytes;
    if (!readFileBytes(utf8Path, bytes, error)) return false;
    try {
        out = cv::imdecode(bytes, cv::IMREAD_COLOR);
    } catch (const std::exception& e) {
        error = std::string("图片解码失败：") + e.what();
        return false;
    }
    if (out.empty()) {
        error = "无法识别的图片格式：" + utf8PathText(utf8Path);
        return false;
    }
    return true;
}

nlohmann::json saveCaptureAsPng(const std::vector<uint8_t>& bgra, int width, int height, const std::string& utf8Path) {
    std::string error;
    try {
        const cv::Mat bgr = bgraToBgr(bgra, width, height);
        std::vector<uint8_t> png;
        if (!encodePng(bgr, png, error)) return { { "ok", false }, { "error", error } };
        if (!writeFileBytes(utf8Path, png, error)) return { { "ok", false }, { "error", error } };
    } catch (const std::exception& e) {
        return { { "ok", false }, { "error", std::string("保存图片失败：") + e.what() } };
    }
    return { { "ok", true }, { "width", width }, { "height", height } };
}

double clampScore(double value) {
    if (!std::isfinite(value)) return 0.0;
    return std::clamp(value, 0.0, 1.0);
}

double percentOf(double unitScore) {
    // 保留两位小数，避免浮点噪声影响阈值比较与界面展示。
    return std::round(clampScore(unitScore) * 10000.0) / 100.0;
}

} // namespace

nlohmann::json frozenRegionToPng(int x1, int y1, int x2, int y2, const std::string& utf8Path) {
    std::vector<uint8_t> bgra;
    int width = 0;
    int height = 0;
    std::string error;
    if (!screenColor::readFrozenBgra(x1, y1, x2, y2, bgra, width, height, error)) {
        return { { "ok", false }, { "error", error } };
    }
    return saveCaptureAsPng(bgra, width, height, utf8Path);
}

nlohmann::json captureRegionToPng(int x, int y, int width, int height, const std::string& utf8Path) {
    if (width <= 0 || height <= 0) {
        return { { "ok", false }, { "error", "截取区域宽高必须大于 0" } };
    }
    // 防止误传超大区域导致内存暴涨（如 1e9 像素）。
    if (static_cast<long long>(width) * height > 200LL * 1024 * 1024) {
        return { { "ok", false }, { "error", "截取区域过大" } };
    }
    std::vector<uint8_t> bgra;
    std::string error;
    if (!screenColor::captureScreenBgra(x, y, width, height, bgra, error)) {
        return { { "ok", false }, { "error", error } };
    }
    return saveCaptureAsPng(bgra, width, height, utf8Path);
}

bool isKnownImageEngine(const std::string& engine) {
    return engine == "opencv" || engine == "native";
}

nlohmann::json invalidImageEngine(const std::string& engine) {
    return {
        { "ok", false },
        { "code", "invalid_engine" },
        { "error", "未知的图片识别引擎：" + engine },
    };
}

nlohmann::json compareImages(const std::string& utf8PathA, const std::string& utf8PathB,
                             const std::string& engine) {
    if (!isKnownImageEngine(engine)) return invalidImageEngine(engine);
    std::string error;
    cv::Mat a;
    cv::Mat b;
    if (!decodeImageBgr(utf8PathA, a, error)) return { { "ok", false }, { "error", error } };
    if (!decodeImageBgr(utf8PathB, b, error)) return { { "ok", false }, { "error", error } };
    if (engine == "native") {
        nlohmann::json result = nativeImageMatch::compareBgr(a, b);
        result["engine"] = "native";
        return result;
    }
    const bool sameSize = a.cols == b.cols && a.rows == b.rows;
    if (!sameSize) {
        return {
            { "ok", true },
            { "sameSize", false },
            { "equal", false },
            { "score", 0.0 },
            { "widthA", a.cols },
            { "heightA", a.rows },
            { "widthB", b.cols },
            { "heightB", b.rows },
            { "engine", "opencv" },
        };
    }
    bool equal = false;
    if (a.isContinuous() && b.isContinuous()) {
        equal = std::memcmp(a.data, b.data, a.total() * a.elemSize()) == 0;
    } else {
        cv::Mat diff;
        cv::absdiff(a, b, diff);
        equal = cv::countNonZero(diff.reshape(1)) == 0;
    }
    double unitScore = 0.0;
    try {
        // 同尺寸匹配只有一个位置：归一化相关系数（对整体亮度/对比度的线性变化不敏感）。
        cv::Mat result;
        cv::matchTemplate(a, b, result, cv::TM_CCOEFF_NORMED);
        if (!result.empty() && result.type() == CV_32F) {
            unitScore = clampScore(static_cast<double>(result.at<float>(0, 0)));
        }
    } catch (const std::exception&) {
        unitScore = 0.0;
    }
    if (equal) unitScore = 1.0; // 常量图等相关系数无定义时，逐像素相等直接视为 100。
    return {
        { "ok", true },
        { "sameSize", true },
        { "equal", equal },
        { "score", percentOf(unitScore) },
        { "width", a.cols },
        { "height", a.rows },
        { "engine", "opencv" },
    };
}

nlohmann::json findTemplateInRegion(int x1, int y1, int x2, int y2,
                                    const std::string& utf8TemplatePath, double thresholdPercent,
                                    const std::string& engine) {
    if (!isKnownImageEngine(engine)) return invalidImageEngine(engine);
    const int left = std::min(x1, x2);
    const int top = std::min(y1, y2);
    const int right = std::max(x1, x2);
    const int bottom = std::max(y1, y2);
    const int width = right - left + 1;
    const int height = bottom - top + 1;
    if (width <= 0 || height <= 0) {
        return { { "ok", false }, { "error", "搜索区域无效" } };
    }
    if (static_cast<long long>(width) * height > 120LL * 1024 * 1024) {
        return { { "ok", false }, { "error", "搜索区域过大" } };
    }
    std::string error;
    cv::Mat tmpl;
    if (!decodeImageBgr(utf8TemplatePath, tmpl, error)) {
        return { { "ok", false }, { "error", error } };
    }
    if (tmpl.cols > width || tmpl.rows > height) {
        return {
            { "ok", false },
            { "code", "template_too_large" },
            { "error", "预期图片（" + std::to_string(tmpl.cols) + "×" + std::to_string(tmpl.rows)
                           + "）大于搜索区域（" + std::to_string(width) + "×" + std::to_string(height) + "）" },
        };
    }
    std::vector<uint8_t> bgra;
    if (!screenColor::captureScreenBgra(left, top, width, height, bgra, error)) {
        return { { "ok", false }, { "error", error } };
    }
    if (!std::isfinite(thresholdPercent)) thresholdPercent = 85.0;
    const double threshold = std::clamp(thresholdPercent, 0.0, 100.0) / 100.0;

    try {
        const cv::Mat region = bgraToBgr(bgra, width, height);
        if (engine == "native") {
            nlohmann::json result = nativeImageMatch::findTemplate(region, tmpl, thresholdPercent);
            result["engine"] = "native";
            return result;
        }
        // 纯色模板（方差为 0）时相关系数无定义，改用平方差归一化匹配。
        cv::Scalar mean;
        cv::Scalar stddev;
        cv::meanStdDev(tmpl, mean, stddev);
        const double variance = stddev[0] * stddev[0] + stddev[1] * stddev[1] + stddev[2] * stddev[2];
        const bool flatTemplate = variance < 1e-6;
        const int method = flatTemplate ? cv::TM_SQDIFF_NORMED : cv::TM_CCOEFF_NORMED;

        cv::Mat result;
        cv::matchTemplate(region, tmpl, result, method);
        if (result.empty()) {
            return { { "ok", false }, { "error", "图片匹配失败" } };
        }
        double maxScore = 0.0;
        // matchTemplate 结果按行优先：外层行（自上而下）、内层列（自左而右），
        // 第一个达到阈值的位置即「从上到下、从左到右第一次出现」。
        for (int row = 0; row < result.rows; ++row) {
            const float* line = result.ptr<float>(row);
            for (int col = 0; col < result.cols; ++col) {
                const double raw = static_cast<double>(line[col]);
                const double score = flatTemplate ? (1.0 - raw) : raw;
                const double unit = clampScore(score);
                if (unit > maxScore) maxScore = unit;
                if (std::isfinite(raw) && unit + 1e-6 >= threshold) {
                    return {
                        { "ok", true },
                        { "found", true },
                        { "x", col },
                        { "y", row },
                        { "score", percentOf(unit) },
                        { "width", tmpl.cols },
                        { "height", tmpl.rows },
                        { "engine", "opencv" },
                    };
                }
            }
        }
        return {
            { "ok", true },
            { "found", false },
            { "score", percentOf(maxScore) },
            { "width", tmpl.cols },
            { "height", tmpl.rows },
            { "engine", "opencv" },
        };
    } catch (const std::exception& e) {
        return { { "ok", false }, { "error", std::string("图片匹配失败：") + e.what() } };
    }
}

bool decodeImageFileToBgra(const std::string& utf8Path,
                           std::vector<uint8_t>& out, int& width, int& height, std::string& error) {
    cv::Mat bgr;
    if (!decodeImageBgr(utf8Path, bgr, error)) return false;
    cv::Mat bgra;
    cv::cvtColor(bgr, bgra, cv::COLOR_BGR2BGRA);
    width = bgra.cols;
    height = bgra.rows;
    out.resize(static_cast<size_t>(width) * height * 4);
    const size_t rowBytes = static_cast<size_t>(width) * 4;
    for (int y = 0; y < height; ++y) {
        std::memcpy(out.data() + static_cast<size_t>(y) * rowBytes, bgra.ptr(y), rowBytes);
    }
    return true;
}

} // namespace imageTools
