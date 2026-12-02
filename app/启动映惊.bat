@echo off
chcp 65001 >nul 2>&1
setlocal
cd /d "%~dp0"
title 映惊 YingJing

echo ==================================================
echo   映惊 YingJing
echo ==================================================
echo.
echo   用本机已签名的 Python 运行，不会被智能应用控制拦截。
echo.

where py >nul 2>&1
if errorlevel 1 (
  echo [错误] 这台电脑没找到 Python 启动器 py.exe
  echo.
  echo   请先安装 Python 3.10+：https://www.python.org/downloads/
  echo   安装时记得勾选 "Add Python to PATH"
  echo.
  pause
  exit /b 1
)

echo [1/3] 检查 Python...
py -3.12 --version >nul 2>&1
if errorlevel 1 (
  py -3.11 --version >nul 2>&1
  if errorlevel 1 (
    echo [错误] 没找到 Python 3.11 / 3.12
    pause
    exit /b 1
  )
  set PY=py -3.11
) else (
  set PY=py -3.12
)
echo      %PY%
%PY% --version

echo [2/3] 检查依赖...
if not exist ".deps_ok" (
  echo      首次运行，正在安装依赖（只需一次，约一分钟）...
  %PY% -m pip install --user fastapi "uvicorn[standard]" python-multipart psutil httpx pillow websocket-client -i https://pypi.tuna.tsinghua.edu.cn/simple --trusted-host pypi.tuna.tsinghua.edu.cn --no-warn-script-location -q
  if errorlevel 1 (
    echo [错误] 依赖安装失败。检查网络，或手动运行：
    echo         %PY% -m pip install --user -r requirements.txt
    pause
    exit /b 1
  )
  echo ok> ".deps_ok"
  echo       完成
) else (
  echo       已就绪
)

echo [3/3] 启动...
echo.
echo       界面会自动弹出来。关掉这个窗口就退出。
echo.
%PY% backend.py --port 17890
set CODE=%ERRORLEVEL%

echo.
echo ==================================================
echo   已退出，退出码: %CODE%
if not "%CODE%"=="0" echo   把上面的报错发给我。
echo ==================================================
pause
