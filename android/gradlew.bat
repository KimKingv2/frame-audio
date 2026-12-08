@echo off
setlocal
set "GRADLE_VERSION=8.13"
set "GRADLE_SHA256=20f1b1176237254a6fc204d8434196fa11a4cfb387567519c61556e8710aed78"
if "%GRADLE_USER_HOME%"=="" set "GRADLE_USER_HOME=%USERPROFILE%\.gradle"
set "INSTALL_DIR=%GRADLE_USER_HOME%\wrapper\dists\frame-audio\gradle-%GRADLE_VERSION%"
set "GRADLE_BIN=%INSTALL_DIR%\gradle-%GRADLE_VERSION%\bin\gradle.bat"
set "ZIP_FILE=%INSTALL_DIR%\gradle-%GRADLE_VERSION%-bin.zip"

if not exist "%GRADLE_BIN%" (
    if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $zip='%ZIP_FILE%'; if (!(Test-Path $zip)) { Invoke-WebRequest -UseBasicParsing -Uri 'https://services.gradle.org/distributions/gradle-%GRADLE_VERSION%-bin.zip' -OutFile ($zip+'.part'); Move-Item -Force ($zip+'.part') $zip }; $actual=(Get-FileHash -Algorithm SHA256 $zip).Hash.ToLowerInvariant(); if ($actual -ne '%GRADLE_SHA256%') { Remove-Item -Force $zip; throw 'Gradle distribution checksum mismatch' }; Expand-Archive -Force $zip '%INSTALL_DIR%'"
    if errorlevel 1 exit /b 1
)

call "%GRADLE_BIN%" -p "%~dp0" %*
exit /b %ERRORLEVEL%
