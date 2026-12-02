# Builds the Windows plugin (VST3 + standalone) with the 2.0 web interface inside, runs the sound tests, the bridge
# check and the real web view, and makes the installer. ui2/dist must already be built.
param([string]$BuildNumber = "0")
$ErrorActionPreference = "Stop"

$base = (Select-String -Path CMakeLists.txt -Pattern 'set\(MU_VERSION_BASE "([^"]+)"\)').Matches[0].Groups[1].Value
$version = "$base.$BuildNumber"

# The WebView2 headers and loader library come from Microsoft's NuGet package (JUCE looks for it at configure time).
$packages = Join-Path $PWD "webview2-package"
if (!(Test-Path $packages)) {
    nuget install Microsoft.Web.WebView2 -Version 1.0.1901.177 -OutputDirectory $packages -NonInteractive
    if ($LASTEXITCODE -ne 0) { throw "could not fetch the WebView2 package" }
}

cmake -B build -G "Visual Studio 17 2022" -A x64 -DMU_BUILD_TESTS=ON -DMU_COPY_AFTER_BUILD=OFF -DMU_REQUIRE_UI2=ON "-DMU_BUILD_NUMBER=$BuildNumber" "-DJUCE_WEBVIEW2_PACKAGE_LOCATION=$packages"
if ($LASTEXITCODE -ne 0) { throw "configure failed" }

cmake --build build --config Release --target MusicallyUnorthodox_VST3 MusicallyUnorthodox_Standalone MUTests MUWebCheck --parallel
if ($LASTEXITCODE -ne 0) { throw "build failed" }

$tests = Get-ChildItem -Recurse build -Filter MUTests.exe | Select-Object -First 1
& $tests.FullName
if ($LASTEXITCODE -ne 0) { throw "sound tests failed" }

$check = Get-ChildItem -Recurse build -Filter MUWebCheck.exe | Select-Object -First 1
& $check.FullName bridge
if ($LASTEXITCODE -ne 0) { throw "bridge check failed" }

# The real web view. A build machine may have no usable graphics, so a failure here is recorded, not fatal.
New-Item -ItemType Directory -Force dist-checks | Out-Null
& $check.FullName web 2>&1 | Tee-Object -FilePath dist-checks\webcheck-windows.log
"exit code $LASTEXITCODE" | Add-Content dist-checks\webcheck-windows.log
$global:LASTEXITCODE = 0

$artefacts = Join-Path $PWD "build\MusicallyUnorthodox_artefacts\Release"
if (!(Test-Path (Join-Path $artefacts "VST3\Musically Unorthodox.vst3"))) { throw "the VST3 was not built where expected" }
if (!(Test-Path (Join-Path $artefacts "Standalone\Musically Unorthodox.exe"))) { throw "the standalone app was not built where expected" }

$iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (!(Test-Path $iscc)) { choco install innosetup -y --no-progress; if ($LASTEXITCODE -ne 0) { throw "could not install Inno Setup" } }
New-Item -ItemType Directory -Force dist | Out-Null
& $iscc "/DAppVersion=$version" "/DArtefacts=$artefacts" "/O$(Join-Path $PWD 'dist')" scripts\windows_installer.iss
if ($LASTEXITCODE -ne 0) { throw "installer failed" }
Copy-Item dist\MusicallyUnorthodox-Windows-Setup.exe "dist\MusicallyUnorthodox-$version-build$BuildNumber-Windows-Setup.exe"
Get-ChildItem dist
