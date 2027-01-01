@echo off
setlocal
if not defined DEVECO_HOME if exist "D:\APP\DevEco Studio\tools\node\node.exe" set "DEVECO_HOME=D:\APP\DevEco Studio"
if not defined DEVECO_HOME set "DEVECO_HOME=D:\DevEcoStudio"
set "DEVECO_SDK_HOME=%DEVECO_HOME%\sdk"
set "JAVA_HOME=%DEVECO_HOME%\jbr"
set "NODE_HOME=%DEVECO_HOME%\tools\node"
set "PATH=%NODE_HOME%;%JAVA_HOME%\bin;%DEVECO_HOME%\tools\ohpm\bin;%PATH%"
pushd "%~dp0"
"%NODE_HOME%\node.exe" --max-old-space-size=4096 tools\build-project.mjs
set "BUILD_EXIT=%ERRORLEVEL%"
popd
endlocal & exit /b %BUILD_EXIT%
