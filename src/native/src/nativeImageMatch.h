#pragma once

#include <nlohmann/json.hpp>
#include <opencv2/core.hpp>

// 自研图像识图算法（不依赖 OpenCV matchTemplate）：
//  - compareBgr：同尺寸图片的归一化互相关（NCC）相似度；
//  - findTemplate：模板匹配，非纯色模板用 NCC，纯色模板用归一化平方差；
//    大区域采用「降采样粗搜索 + 原分辨率精定位」加速，多线程并行。
namespace nativeImageMatch {

// 输入为 CV_8UC3（BGR）Mat。返回结构与 imageTools 的图片比较一致：
// { ok:true, sameSize, equal, score, widthA/heightA/widthB/heightB }（不同尺寸）
// 或 { ok:true, sameSize:true, equal, score, width, height }（同尺寸）。
nlohmann::json compareBgr(const cv::Mat& a, const cv::Mat& b);

// 在 region（CV_8UC3，已截取）内查找 tmpl（CV_8UC3）。
// 返回 { ok:true, found, x, y, score, width, height }（x/y 相对 region 左上角）。
nlohmann::json findTemplate(const cv::Mat& region, const cv::Mat& tmpl, double thresholdPercent);

} // namespace nativeImageMatch
