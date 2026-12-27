@echo off
setlocal
pushd "%~dp0"
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /win32icon:..\build\icon.ico /out:launcher.exe /reference:System.Windows.Forms.dll /reference:System.dll launcher.cs
set EXITCODE=%ERRORLEVEL%
popd
exit /b %EXITCODE%
