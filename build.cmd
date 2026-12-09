@echo off
setlocal
if not defined DEVECO_HOME set "DEVECO_HOME=D:\DevEcoStudio"
set "DEVECO_SDK_HOME=%DEVECO_HOME%\sdk"
set "JAVA_HOME=%DEVECO_HOME%\jbr"
set "NODE_HOME=%DEVECO_HOME%\tools\node"
set "PATH=%NODE_HOME%;%JAVA_HOME%\bin;%DEVECO_HOME%\tools\ohpm\bin;%PATH%"
pushd "%~dp0"
call "%DEVECO_HOME%\tools\ohpm\bin\ohpm.bat" install --all
if errorlevel 1 goto done
"%NODE_HOME%\node.exe" --max-old-space-size=4096 "%DEVECO_HOME%\tools\hvigor\bin\hvigorw.js" --mode module -p product=default -p module=entry@default -p buildMode=debug assembleHap --no-daemon
:done
set "BUILD_EXIT=%ERRORLEVEL%"
popd
endlocal & exit /b %BUILD_EXIT%
