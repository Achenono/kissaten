@echo off
chcp 65001 >nul
node "%~dp0dist\install.mjs" %*
set "ks_exit=%errorlevel%"
pause
exit /b %ks_exit%
