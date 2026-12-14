@echo off
setlocal
set "SRC=%~dp0"
set "OUT=%~dp0..\..\electron\bin\virtualcam"
if not exist "%OUT%" mkdir "%OUT%"

call :Build64
if errorlevel 1 exit /b 1

call :Build32
if errorlevel 1 exit /b 0

echo BUILT DriverHub VirtualCam binaries OK
exit /b 0

:Build64
setlocal
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x64 >nul
if errorlevel 1 ( endlocal & exit /b 1 )
cl /nologo /O2 /MT /EHsc /W3 /DUNICODE /D_UNICODE /Fo:"%TEMP%\dh_vcam64.obj" "%SRC%DriverHubVirtualCam.cpp" /LD ^
   /Fe:"%OUT%\DriverHubVirtualCam64.dll" ^
   /link /IMPLIB:"%TEMP%\dh_vcam64.lib" /DEF:"%SRC%DriverHubVirtualCam.def" ^
   ole32.lib oleaut32.lib advapi32.lib user32.lib gdi32.lib strmiids.lib winmm.lib mfplat.lib mf.lib mfuuid.lib
if errorlevel 1 ( endlocal & exit /b 1 )
cl /nologo /O2 /MT /EHsc /W3 /DUNICODE /D_UNICODE /Fo:"%TEMP%\dh_camhost.obj" "%SRC%DriverHubCamHost.cpp" ^
   /Fe:"%OUT%\DriverHubCamHost.exe" ^
   /link ole32.lib oleaut32.lib advapi32.lib strmiids.lib mfplat.lib mf.lib mfuuid.lib wmcodecdspuuid.lib
set "ERR=%errorlevel%"
endlocal & exit /b %ERR%

:Build32
setlocal
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x86 >nul
if errorlevel 1 ( endlocal & exit /b 1 )
cl /nologo /O2 /MT /EHsc /W3 /DUNICODE /D_UNICODE /Fo:"%TEMP%\dh_vcam32.obj" "%SRC%DriverHubVirtualCam.cpp" /LD ^
   /Fe:"%OUT%\DriverHubVirtualCam32.dll" ^
   /link /IMPLIB:"%TEMP%\dh_vcam32.lib" /DEF:"%SRC%DriverHubVirtualCam.def" ^
   ole32.lib oleaut32.lib advapi32.lib user32.lib gdi32.lib strmiids.lib winmm.lib mfplat.lib mf.lib mfuuid.lib
set "ERR=%errorlevel%"
endlocal & exit /b %ERR%
