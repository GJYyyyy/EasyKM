#include "nativeImageMatch.h"

#include <opencv2/imgproc.hpp>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <limits>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace nativeImageMatch {

namespace {

constexpr double kEps = 1e-9;

double clamp01(double value) {
    if (!std::isfinite(value)) return 0.0;
    return std::clamp(value, 0.0, 1.0);
}

double percentOf(double unitScore) {
    return std::round(clamp01(unitScore) * 10000.0) / 100.0;
}

int threadCount() {
    unsigned hc = std::thread::hardware_concurrency();
    if (hc == 0) hc = 4;
    return static_cast<int>(std::clamp(hc, 1u, 8u));
}

cv::Mat ensureBgr(const cv::Mat& m) {
    if (m.type() == CV_8UC3 && m.isContinuous()) return m;
    cv::Mat out;
    if (m.channels() == 4) cv::cvtColor(m, out, cv::COLOR_BGRA2BGR);
    else if (m.channels() == 1) cv::cvtColor(m, out, cv::COLOR_GRAY2BGR);
    else out = m.clone();
    if (!out.isContinuous()) out = out.clone();
    return out;
}

struct TemplateCtx {
    int tw = 0;
    int th = 0;
    int npix = 0;
    int stride = 0;
    const uint8_t* data = nullptr;

    // 纯色模板（每个通道各自方差为 0）：使用归一化平方差。
    bool flat = false;
    double tc[3] = { 0.0, 0.0, 0.0 };
    double t2sum = 0.0; // sum over channels of (channel constant)^2

    // 非纯色模板：全局零均值 NCC（把所有通道像素合在一起去均值）。
    std::vector<float> tdev; // npix * 3
    double tnorm = 0.0;      // sqrt(sum(tdev^2))
};

TemplateCtx buildTemplateCtx(const cv::Mat& tmpl) {
    TemplateCtx ctx;
    ctx.tw = tmpl.cols;
    ctx.th = tmpl.rows;
    ctx.npix = ctx.tw * ctx.th;
    ctx.stride = tmpl.cols * 3;
    ctx.data = tmpl.data;

    double chanSum[3] = { 0.0, 0.0, 0.0 };
    double chanSq[3] = { 0.0, 0.0, 0.0 };
    const int n = ctx.npix;
    for (int y = 0; y < ctx.th; ++y) {
        const uint8_t* row = tmpl.ptr<uint8_t>(y);
        for (int x = 0; x < ctx.tw; ++x) {
            const uint8_t* p = row + x * 3;
            for (int c = 0; c < 3; ++c) {
                const double v = static_cast<double>(p[c]);
                chanSum[c] += v;
                chanSq[c] += v * v;
            }
        }
    }
    double chanVarSum = 0.0;
    for (int c = 0; c < 3; ++c) {
        const double mean = chanSum[c] / n;
        const double var = chanSq[c] / n - mean * mean;
        chanVarSum += std::max(0.0, var);
        ctx.tc[c] = mean;
    }
    ctx.flat = chanVarSum < 1e-6;

    double globalSum = 0.0;
    for (int c = 0; c < 3; ++c) globalSum += chanSum[c];
    const double globalMean = globalSum / (static_cast<double>(n) * 3.0);
    ctx.tdev.resize(static_cast<size_t>(n) * 3);
    double normSq = 0.0;
    size_t idx = 0;
    for (int y = 0; y < ctx.th; ++y) {
        const uint8_t* row = tmpl.ptr<uint8_t>(y);
        for (int x = 0; x < ctx.tw; ++x) {
            const uint8_t* p = row + x * 3;
            for (int c = 0; c < 3; ++c) {
                const float d = static_cast<float>(static_cast<double>(p[c]) - globalMean);
                ctx.tdev[idx++] = d;
                normSq += static_cast<double>(d) * static_cast<double>(d);
            }
        }
    }
    ctx.tnorm = std::sqrt(std::max(0.0, normSq));

    for (int c = 0; c < 3; ++c) ctx.t2sum += ctx.tc[c] * ctx.tc[c];
    return ctx;
}

struct WindowSums {
    double sum[3] = { 0.0, 0.0, 0.0 };
    double sumSq = 0.0;
};

// 计算 region 以 (x, y) 为左上角、宽高为模板大小的窗口得分（0~1）。
// sums 非空时复用已计算好的窗口像素和（避免重复累加）。
double windowScore(const cv::Mat& region, int x, int y, const TemplateCtx& ctx, const WindowSums* sums = nullptr) {
    const int tw = ctx.tw;
    const int th = ctx.th;
    const int npix = ctx.npix;

    WindowSums ws;
    if (sums) {
        ws = *sums;
    } else {
        for (int dy = 0; dy < th; ++dy) {
            const uint8_t* row = region.ptr<uint8_t>(y + dy) + x * 3;
            for (int dx = 0; dx < tw * 3; ++dx) {
                const double v = static_cast<double>(row[dx]);
                const int c = dx % 3;
                ws.sum[c] += v;
                ws.sumSq += v * v;
            }
        }
    }

    if (ctx.flat) {
        const double num = static_cast<double>(npix) * ctx.t2sum
            - 2.0 * (ctx.tc[0] * ws.sum[0] + ctx.tc[1] * ws.sum[1] + ctx.tc[2] * ws.sum[2])
            + ws.sumSq;
        const double denomSq = static_cast<double>(npix) * ctx.t2sum * ws.sumSq;
        if (denomSq <= kEps) {
            return num <= 1e-6 ? 1.0 : 0.0;
        }
        const double raw = num / std::sqrt(denomSq);
        return clamp01(1.0 - raw);
    }

    const double total = ws.sum[0] + ws.sum[1] + ws.sum[2];
    const double count = static_cast<double>(npix) * 3.0;
    const double iden = ws.sumSq - total * total / count;
    if (ctx.tnorm <= kEps || iden <= kEps) return 0.0;

    double cross = 0.0;
    for (int dy = 0; dy < th; ++dy) {
        const uint8_t* row = region.ptr<uint8_t>(y + dy) + x * 3;
        const float* tp = ctx.tdev.data() + static_cast<size_t>(dy) * tw * 3;
        const int len = tw * 3;
        for (int k = 0; k < len; ++k) {
            cross += static_cast<double>(tp[k]) * static_cast<double>(row[k]);
        }
    }
    const double idenom = std::sqrt(std::max(0.0, iden));
    if (idenom <= kEps) return 0.0;
    return clamp01(cross / (ctx.tnorm * idenom));
}

// 对区域内的所有位置 [minX..maxX] × [minY..maxY] 逐位置打分（行优先）。
// 使用按行滑动的窗口和，NCC 交叉项仍逐窗口计算；多线程按行切分。
std::vector<float> scoreGrid(const cv::Mat& region, int minX, int maxX, int minY, int maxY,
                             const TemplateCtx& ctx) {
    const int cols = maxX - minX + 1;
    const int rows = maxY - minY + 1;
    if (cols <= 0 || rows <= 0) return {};
    std::vector<float> scores(static_cast<size_t>(cols) * rows, 0.0f);

    const int nthreads = threadCount();
    auto worker = [&](int yBegin, int yEnd) {
        const int tw = ctx.tw;
        const int th = ctx.th;
        for (int y = yBegin; y < yEnd; ++y) {
            WindowSums ws;
            // 计算该行第一个窗口的像素和。
            for (int dy = 0; dy < th; ++dy) {
                const uint8_t* row = region.ptr<uint8_t>(y + dy) + minX * 3;
                for (int dx = 0; dx < tw * 3; ++dx) {
                    const double v = static_cast<double>(row[dx]);
                    ws.sum[dx % 3] += v;
                    ws.sumSq += v * v;
                }
            }
            for (int x = minX; x <= maxX; ++x) {
                scores[static_cast<size_t>(y - minY) * cols + (x - minX)] =
                    static_cast<float>(windowScore(region, x, y, ctx, &ws));
                if (x < maxX) {
                    // 滑动一列：减去左列、加上新右列。
                    for (int dy = 0; dy < th; ++dy) {
                        const uint8_t* row = region.ptr<uint8_t>(y + dy);
                        const uint8_t* left = row + x * 3;
                        const uint8_t* right = row + (x + tw) * 3;
                        for (int c = 0; c < 3; ++c) {
                            ws.sum[c] += static_cast<double>(right[c]) - static_cast<double>(left[c]);
                            ws.sumSq += static_cast<double>(right[c]) * right[c]
                                      - static_cast<double>(left[c]) * left[c];
                        }
                    }
                }
            }
        }
    };

    if (nthreads <= 1 || rows * cols < 4000) {
        worker(0, rows);
    } else {
        std::vector<std::thread> threads;
        const int chunk = (rows + nthreads - 1) / nthreads;
        for (int t = 0; t < nthreads; ++t) {
            const int yb = t * chunk;
            const int ye = std::min(rows, yb + chunk);
            if (yb >= ye) break;
            threads.emplace_back([&, yb, ye]() { worker(yb, ye); });
        }
        for (auto& th : threads) th.join();
    }
    return scores;
}

int chooseCoarseFactor(int width, int height, int tw, int th) {
    const long long area = static_cast<long long>(width) * height;
    if (area < 300000) return 1; // 小区域直接精确扫描
    for (int factor : { 8, 4, 2 }) {
        if (tw / factor < 8 || th / factor < 8) continue;
        const int cw = width / factor;
        const int ch = height / factor;
        const int ctw = tw / factor;
        const int cth = th / factor;
        if (cw < ctw || ch < cth) continue;
        const long long positions = static_cast<long long>(cw - ctw + 1) * (ch - cth + 1);
        if (positions <= 250000) return factor;
    }
    return 1;
}

cv::Mat downsampleBgr(const cv::Mat& src, int factor) {
    cv::Mat dst;
    cv::resize(src, dst, cv::Size(std::max(1, src.cols / factor), std::max(1, src.rows / factor)),
               0, 0, cv::INTER_AREA);
    return dst;
}

} // namespace

nlohmann::json compareBgr(const cv::Mat& matA, const cv::Mat& matB) {
    const cv::Mat a = ensureBgr(matA);
    const cv::Mat b = ensureBgr(matB);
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
        };
    }
    bool equal = false;
    if (a.isContinuous() && b.isContinuous()) {
        equal = std::memcmp(a.data, b.data, static_cast<size_t>(a.cols) * a.rows * 3) == 0;
    } else {
        equal = true;
        for (int y = 0; y < a.rows && equal; ++y) {
            if (std::memcmp(a.ptr(y), b.ptr(y), static_cast<size_t>(a.cols) * 3) != 0) equal = false;
        }
    }
    // 同尺寸比较始终按全局零均值 NCC 计算（与 OpenCV TM_CCOEFF_NORMED 的语义接近）。
    TemplateCtx ctx = buildTemplateCtx(b);
    double unit = 0.0;
    if (ctx.tnorm > kEps) {
        WindowSums ws;
        for (int dy = 0; dy < a.rows; ++dy) {
            const uint8_t* row = a.ptr<uint8_t>(dy);
            for (int dx = 0; dx < a.cols * 3; ++dx) {
                const double v = static_cast<double>(row[dx]);
                ws.sum[dx % 3] += v;
                ws.sumSq += v * v;
            }
        }
        const double total = ws.sum[0] + ws.sum[1] + ws.sum[2];
        const double count = static_cast<double>(a.cols) * a.rows * 3.0;
        const double iden = ws.sumSq - total * total / count;
        if (iden > kEps) {
            double cross = 0.0;
            for (int dy = 0; dy < ctx.th; ++dy) {
                const uint8_t* row = a.ptr<uint8_t>(dy);
                const float* tp = ctx.tdev.data() + static_cast<size_t>(dy) * ctx.tw * 3;
                const int len = ctx.tw * 3;
                for (int k = 0; k < len; ++k) {
                    cross += static_cast<double>(tp[k]) * static_cast<double>(row[k]);
                }
            }
            unit = clamp01(cross / (ctx.tnorm * std::sqrt(iden)));
        }
    }
    if (equal) unit = 1.0;
    return {
        { "ok", true },
        { "sameSize", true },
        { "equal", equal },
        { "score", percentOf(unit) },
        { "width", a.cols },
        { "height", a.rows },
    };
}

nlohmann::json findTemplate(const cv::Mat& regionMat, const cv::Mat& tmplMat, double thresholdPercent) {
    const cv::Mat region = ensureBgr(regionMat);
    const cv::Mat tmpl = ensureBgr(tmplMat);
    const int width = region.cols;
    const int height = region.rows;
    const int tw = tmpl.cols;
    const int th = tmpl.rows;
    if (tw > width || th > height) {
        return {
            { "ok", false },
            { "code", "template_too_large" },
            { "error", "预期图片（" + std::to_string(tw) + "×" + std::to_string(th)
                           + "）大于搜索区域（" + std::to_string(width) + "×" + std::to_string(height) + "）" },
        };
    }
    if (!std::isfinite(thresholdPercent)) thresholdPercent = 85.0;
    const double threshold = std::clamp(thresholdPercent, 0.0, 100.0) / 100.0;
    const int maxX = width - tw;
    const int maxY = height - th;

    const int factor = chooseCoarseFactor(width, height, tw, th);
    if (factor <= 1) {
        const TemplateCtx ctx = buildTemplateCtx(tmpl);
        const std::vector<float> scores = scoreGrid(region, 0, maxX, 0, maxY, ctx);
        const int cols = maxX + 1;
        double maxScore = 0.0;
        for (int y = 0; y <= maxY; ++y) {
            for (int x = 0; x <= maxX; ++x) {
                const double score = static_cast<double>(scores[static_cast<size_t>(y) * cols + x]);
                if (score > maxScore) maxScore = score;
                if (score + 1e-6 >= threshold) {
                    return {
                        { "ok", true },
                        { "found", true },
                        { "x", x },
                        { "y", y },
                        { "score", percentOf(score) },
                        { "width", tw },
                        { "height", th },
                    };
                }
            }
        }
        return {
            { "ok", true },
            { "found", false },
            { "score", percentOf(maxScore) },
            { "width", tw },
            { "height", th },
        };
    }

    // 粗搜索（降采样域）。
    const cv::Mat smallRegion = downsampleBgr(region, factor);
    const cv::Mat smallTmpl = downsampleBgr(tmpl, factor);
    const int coarseMaxX = smallRegion.cols - smallTmpl.cols;
    const int coarseMaxY = smallRegion.rows - smallTmpl.rows;
    const TemplateCtx coarseCtx = buildTemplateCtx(smallTmpl);
    const std::vector<float> coarseScores =
        scoreGrid(smallRegion, 0, coarseMaxX, 0, coarseMaxY, coarseCtx);
    const int coarseCols = coarseMaxX + 1;

    struct Cand { int cx; int cy; float score; };
    std::vector<Cand> all;
    all.reserve(coarseScores.size());
    const double margin = 0.12;
    for (int cy = 0; cy <= coarseMaxY; ++cy) {
        for (int cx = 0; cx <= coarseMaxX; ++cx) {
            const float s = coarseScores[static_cast<size_t>(cy) * coarseCols + cx];
            if (s + 1e-6 >= threshold - margin) all.push_back({ cx, cy, s });
        }
    }
    if (all.empty()) {
        // 没有接近阈值的位置：取粗搜索最高分作为未找到时的得分参考。
        size_t bestIdx = 0;
        float best = -1.0f;
        for (size_t i = 0; i < coarseScores.size(); ++i) {
            if (coarseScores[i] > best) { best = coarseScores[i]; bestIdx = i; }
        }
        const int cx = static_cast<int>(bestIdx % coarseCols);
        const int cy = static_cast<int>(bestIdx / coarseCols);
        all.push_back({ cx, cy, coarseScores[bestIdx] });
    }
    // 优先保留粗搜索得分最高的若干候选；数量上限避免精定位过慢。
    std::sort(all.begin(), all.end(), [](const Cand& a, const Cand& b) {
        if (a.score != b.score) return a.score > b.score;
        if (a.cy != b.cy) return a.cy < b.cy;
        return a.cx < b.cx;
    });
    const size_t kMaxCandidates = 32;
    if (all.size() > kMaxCandidates) all.resize(kMaxCandidates);

    // 精定位：每个候选在对应原分辨率位置 ±factor 邻域逐一计算。
    std::vector<std::pair<int, int>> positions;
    positions.reserve(all.size() * static_cast<size_t>(2 * factor + 1) * (2 * factor + 1));
    for (const auto& cand : all) {
        const int x0 = cand.cx * factor;
        const int y0 = cand.cy * factor;
        const int xb = std::max(0, x0 - factor);
        const int xe = std::min(maxX, x0 + factor);
        const int yb = std::max(0, y0 - factor);
        const int ye = std::min(maxY, y0 + factor);
        for (int y = yb; y <= ye; ++y) {
            for (int x = xb; x <= xe; ++x) positions.emplace_back(x, y);
        }
    }
    std::sort(positions.begin(), positions.end());
    positions.erase(std::unique(positions.begin(), positions.end()), positions.end());

    const TemplateCtx fullCtx = buildTemplateCtx(tmpl);
    std::vector<float> fullScores(positions.size(), 0.0f);
    const int nthreads = threadCount();
    if (nthreads <= 1 || positions.size() < 64) {
        for (size_t i = 0; i < positions.size(); ++i) {
            fullScores[i] = static_cast<float>(
                windowScore(region, positions[i].first, positions[i].second, fullCtx));
        }
    } else {
        std::vector<std::thread> threads;
        const size_t chunk = (positions.size() + nthreads - 1) / nthreads;
        for (int t = 0; t < nthreads; ++t) {
            const size_t begin = static_cast<size_t>(t) * chunk;
            const size_t end = std::min(positions.size(), begin + chunk);
            if (begin >= end) break;
            threads.emplace_back([&, begin, end]() {
                for (size_t i = begin; i < end; ++i) {
                    fullScores[i] = static_cast<float>(
                        windowScore(region, positions[i].first, positions[i].second, fullCtx));
                }
            });
        }
        for (auto& thd : threads) thd.join();
    }

    bool found = false;
    int hitX = 0;
    int hitY = 0;
    double hitScore = 0.0;
    double maxScore = 0.0;
    for (size_t i = 0; i < positions.size(); ++i) {
        const double score = static_cast<double>(fullScores[i]);
        if (score > maxScore) maxScore = score;
        if (score + 1e-6 >= threshold) {
            const int x = positions[i].first;
            const int y = positions[i].second;
            // 与「从上到下、从左到右第一次出现」保持一致：取行优先最靠前的位置。
            if (!found || y < hitY || (y == hitY && x < hitX)) {
                found = true;
                hitX = x;
                hitY = y;
                hitScore = score;
            }
        }
    }
    if (found) {
        return {
            { "ok", true },
            { "found", true },
            { "x", hitX },
            { "y", hitY },
            { "score", percentOf(hitScore) },
            { "width", tw },
            { "height", th },
        };
    }
    return {
        { "ok", true },
        { "found", false },
        { "score", percentOf(maxScore) },
        { "width", tw },
        { "height", th },
    };
}

} // namespace nativeImageMatch
