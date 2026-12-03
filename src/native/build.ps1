# 初始化 VS 2022 x64 开发者环境（等价于 VsDevCmd.bat -arch=x64）
# 这样无需先用 bat 启动 VS Code，普通方式打开也能构建
$devShellDll = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\Microsoft.VisualStudio.DevShell.dll'
Import-Module $devShellDll
Enter-VsDevShell -VsInstallPath 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools' -Arch amd64 -SkipAutomaticLocation

Set-Location $PSScriptRoot

# 配置：toolchain / Ninja / x64-windows 均由 CMakePresets.json 提供
cmake --preset=msvc-ninja
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 构建
cmake --build --preset msvc-ninja-build
exit $LASTEXITCODE
