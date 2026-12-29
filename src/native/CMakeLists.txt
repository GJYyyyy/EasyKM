cmake_minimum_required(VERSION 3.25)

project(easymkm-native LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# 静态链接 CRT：避免目标机缺少 VC++ 运行库时进程在入口点前崩溃
# 对应 vcpkg triplet 必须为 x64-windows-static（见 CMakePresets.json）
if(MSVC)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

# vcpkg toolchain（由 CMakePresets.json 或环境变量提供）
if(DEFINED ENV{VCPKG_ROOT})
  set(CMAKE_TOOLCHAIN_FILE "$ENV{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake"
      CACHE STRING "")
endif()

find_package(fmt CONFIG REQUIRED)
find_package(nlohmann_json CONFIG REQUIRED)
find_package(OpenCV CONFIG REQUIRED)
find_package(Tesseract CONFIG REQUIRED)

# ── 第三方键鼠 SDK DLL ────────────────────────────────────────
# 只保留 DLL 文件（运行时 LoadLibrary 用），不再使用 .lib 静态链接。
set(GBIL_DIR ${CMAKE_SOURCE_DIR}/gbil)

if(CMAKE_SIZEOF_VOID_P EQUAL 8)
  set(GBIL_DLL ${GBIL_DIR}/gbild64.dll)
else()
  set(GBIL_DLL ${GBIL_DIR}/gbild32.dll)
endif()

add_executable(easymkm-native
  src/main.cpp
  src/backend_gbil.cpp
  src/backend_win32.cpp
  src/gbil_api.cpp
  src/recorder.cpp
  src/screenColor.cpp
  src/windowControl.cpp
  src/imageTools.cpp
  src/nativeImageMatch.cpp
  src/ocrTools.cpp
  src/tesseractOcr.cpp
  src/migrateHelper.cpp
)

# 源码按 UTF-8 编译（新的错误提示与注释含中文），避免系统代码页导致乱码。
if(MSVC)
  target_compile_options(easymkm-native PRIVATE /utf-8)
endif()

# 注意：gbild64.dll 不再静态链接（不链 gbild64.lib）。
# 静态链接会让 DLL 在进程入口点之前被 Windows 加载器加载，DllMain 崩溃时
# 主进程毫无降级机会（0xc0000409 闪退）。现在改为运行时 LoadLibrary，
# 并先用 --probe 子进程隔离检测，失败则静默降级 Win32。
# 因此这里不再 include ${GBIL_DIR} 的头文件，也不需要 ${GBIL_LIB}。
target_link_libraries(easymkm-native
  PRIVATE fmt::fmt
  PRIVATE nlohmann_json::nlohmann_json
  PRIVATE opencv_core
  PRIVATE opencv_imgproc
  PRIVATE opencv_imgcodecs
  PRIVATE Tesseract::libtesseract
  PRIVATE dwmapi
  # 安装目录迁移辅助：快捷方式 COM（IShellLink）与注册表
  PRIVATE shell32
  PRIVATE ole32
  PRIVATE uuid
  PRIVATE advapi32
  # Windows 内置 OCR（C++/WinRT）
  PRIVATE windowsapp
)

# 构建后复制 DLL 与 Tesseract 语言包到输出目录
add_custom_command(TARGET easymkm-native POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_if_different
    ${GBIL_DLL} $<TARGET_FILE_DIR:easymkm-native>
  COMMAND ${CMAKE_COMMAND} -E copy_directory
    ${CMAKE_SOURCE_DIR}/tessdata $<TARGET_FILE_DIR:easymkm-native>/tessdata
  COMMENT "Copying gbil DLL and tessdata to output directory"
)
