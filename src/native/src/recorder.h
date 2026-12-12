#pragma once

#include <functional>
#include <string>
#include <vector>

namespace recorder {

void setEmitCallback(std::function<void(const std::string& line)> emit);

bool start(const std::vector<int>& excludedVks, std::string& error);
bool stop(std::string& error);
bool isRunning();

} // namespace recorder
