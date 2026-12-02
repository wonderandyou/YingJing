@echo off
chcp 65001 >nul 2>&1
setlocal enabledelayedexpansion
cd /d "%~dp0"
title 映惊 YingJing - 原生窗口

echo ============================================================
echo    映惊 YingJing  -  原生窗口模式
echo ============================================================
echo.
echo   这个模式用 pywebview 开无边框窗口，需要 Python 3.11。
echo   只想用界面的话，直接双击 启动.bat 更简单。
echo.

set "PY="
py -3.11 --version >nul 2>&1 && set "PY=py -3.11"
if not defined PY (
  echo [需要 Python 3.11] 没找到，窗口模式跑不起来。
  echo   去 https://www.python.org/downloads/ 装 3.11，勾上 Add to PATH
  echo   或者改用 启动.bat（浏览器模式，不需要 3.11）
  echo.
  pause
  exit /b 1
)

%PY% -c "import webview" >nul 2>&1
if errorlevel 1 (
  echo 安装窗口依赖 pywebview...
  %PY% -m pip install pywebview -i https://pypi.tuna.tsinghua.edu.cn/simple --no-warn-script-location
  if errorlevel 1 (
    echo [失败] pywebview 装不上，改用 启动.bat 吧。
    pause
    exit /b 1
  )
)

echo 启动中...
%PY% yingjing_window.py
pause
