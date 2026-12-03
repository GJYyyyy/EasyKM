cmake_minimum_required(VERSION 3.25)

project(easymkm-native LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# vcpkg toolchain（由 CMakePresets.json 或环境变量提供）
if(DEFINED ENV{VCPKG_ROOT})
  set(CMAKE_TOOLCHAIN_FILE "$ENV{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake"
      CACHE STRING "")
endif()

find_package(fmt CONFIG REQUIRED)
find_package(nlohmann_json CONFIG REQUIRED)

# ── 第三方键鼠 SDK ────────────────────────────────────────────
set(GBIL_DIR ${CMAKE_SOURCE_DIR}/gbil)

if(CMAKE_SIZEOF_VOID_P EQUAL 8)
  set(GBIL_LIB ${GBIL_DIR}/gbild64.lib)
  set(GBIL_DLL ${GBIL_DIR}/gbild64.dll)
else()
  set(GBIL_LIB ${GBIL_DIR}/gbild32.lib)
  set(GBIL_DLL ${GBIL_DIR}/gbild32.dll)
endif()

add_executable(easymkm-native
  src/main.cpp
  src/backend_gbil.cpp
  src/backend_win32.cpp
)

target_include_directories(easymkm-native PRIVATE ${GBIL_DIR})

target_link_libraries(easymkm-native
  PRIVATE fmt::fmt
  PRIVATE nlohmann_json::nlohmann_json
  PRIVATE ${GBIL_LIB}
)

# 构建后复制 DLL 到输出目录
add_custom_command(TARGET easymkm-native POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_if_different
    ${GBIL_DLL} $<TARGET_FILE_DIR:easymkm-native>
  COMMENT "Copying gbil DLL to output directory"
)
