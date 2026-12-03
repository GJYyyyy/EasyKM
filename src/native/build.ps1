param(
    [switch]$Debug
)

# Init VS 2022 x64 developer environment (equivalent to VsDevCmd.bat -arch=x64)
$devShellDll = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\Microsoft.VisualStudio.DevShell.dll'
Import-Module $devShellDll
Enter-VsDevShell -VsInstallPath 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools' -Arch amd64 -SkipAutomaticLocation

Set-Location $PSScriptRoot

if ($Debug) {
    $configurePreset = 'msvc-ninja-debug'
    $buildPreset = 'msvc-ninja-debug-build'
    Write-Host '=== Building DEBUG (with symbols) ==='
} else {
    $configurePreset = 'msvc-ninja'
    $buildPreset = 'msvc-ninja-build'
    Write-Host '=== Building RELEASE ==='
}

cmake --preset=$configurePreset --fresh
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

cmake --build --preset $buildPreset
exit $LASTEXITCODE