@echo off
set "PATH=%APPDATA%\fnm\node-versions\v22.24.0\installation;%PATH%"
cd /d "%~dp0frontend"
if not exist node_modules call npm.cmd install
call npm.cmd run dev
