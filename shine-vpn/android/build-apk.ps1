<#
.SYNOPSIS
    Builds Shine VPN for Android into an installable APK.

.DESCRIPTION
    Everything the build needs is located on this machine rather than
    downloaded, so the script works offline once the SDK is installed:

      JDK 17      %LOCALAPPDATA%\Android\toolchain\jdk-17.0.20.1+1
      Gradle      %LOCALAPPDATA%\Android\toolchain\gradle-8.10.2
      Android SDK %LOCALAPPDATA%\Android\Sdk   (platforms;android-36)

    Override any of them with the -JavaHome / -Gradle / -Sdk parameters.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File build-apk.ps1

    Result: app\build\outputs\apk\debug\app-debug.apk
#>
[CmdletBinding()]
param(
    [string]$JavaHome = "$env:LOCALAPPDATA\Android\toolchain\jdk-17.0.20.1+1",
    [string]$Gradle   = "$env:LOCALAPPDATA\Android\toolchain\gradle-8.10.2",
    [string]$Sdk      = "$env:LOCALAPPDATA\Android\Sdk",
    [switch]$Release,
    [switch]$Install
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

foreach ($pair in @(
    @('JDK', $JavaHome),
    @('Gradle', $Gradle),
    @('Android SDK', $Sdk)
)) {
    if (-not (Test-Path $pair[1])) {
        throw "Could not find the $($pair[0]) at '$($pair[1])'. Pass it explicitly with a parameter."
    }
}

$env:JAVA_HOME = $JavaHome
$env:ANDROID_HOME = $Sdk
$env:ANDROID_SDK_ROOT = $Sdk
# Gradle and the Android Gradle plugin both want this on PATH-free machines.
$env:PATH = (Join-Path $JavaHome 'bin') + ';' + $env:PATH

$gradleBat = Join-Path $Gradle 'bin\gradle.bat'
if (-not (Test-Path $gradleBat)) { throw "gradle.bat not found at '$gradleBat'." }

Push-Location $here
try {
    $task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
    Write-Host "Building $task ..." -ForegroundColor Cyan
    & $gradleBat $task --console=plain --stacktrace
    if ($LASTEXITCODE -ne 0) { throw "Gradle exited with code $LASTEXITCODE." }

    $apkDir = Join-Path $here 'app\build\outputs\apk'
    $apk = Get-ChildItem $apkDir -Recurse -Filter '*.apk' |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1

    if (-not $apk) { throw 'Build reported success but no APK was produced.' }

    Write-Host ''
    Write-Host "APK: $($apk.FullName)" -ForegroundColor Green
    Write-Host ("Size: {0:N1} MB" -f ($apk.Length / 1MB)) -ForegroundColor Green

    if ($Install) {
        $adb = Join-Path $Sdk 'platform-tools\adb.exe'
        if (-not (Test-Path $adb)) { throw "adb not found at '$adb'." }
        Write-Host 'Installing...' -ForegroundColor Cyan
        & $adb install -r $apk.FullName
    }
}
finally {
    Pop-Location
}
