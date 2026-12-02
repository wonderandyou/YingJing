@echo off
chcp 65001 >nul 2>&1
setlocal enabledelayedexpansion
cd /d "%~dp0"
title 映惊 YingJing

echo ============================================================
echo    映惊 YingJing  -  本地 AI 视频工作站
echo ============================================================
echo.

rem ---------- 1. 找 Python ----------
set "PY="
for %%V in (3.12 3.11 3.10) do (
  if not defined PY (
    py -%%V --version >nul 2>&1 && set "PY=py -%%V"
  )
)
if not defined PY (
  python --version >nul 2>&1 && set "PY=python"
)
if not defined PY (
  echo [需要 Python] 这台电脑没找到 Python。
  echo.
  echo   1^) 打开 https://www.python.org/downloads/
  echo   2^) 下载 Python 3.12 并安装
  echo   3^) 安装界面底部务必勾选 "Add python.exe to PATH"
  echo   4^) 装完关掉这个窗口，重新双击 启动.bat
  echo.
  pause
  exit /b 1
)
echo [1/3] Python 已找到
%PY% --version

rem ---------- 2. 检查依赖（真导入一次，比标记文件靠谱） ----------
%PY% -c "import fastapi, uvicorn, httpx, psutil, PIL" >nul 2>&1
if errorlevel 1 (
  echo [2/3] 首次运行，安装依赖 - 大约 1 分钟，请等它跑完
  %PY% -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple --trusted-host pypi.tuna.tsinghua.edu.cn --no-warn-script-location
  if errorlevel 1 (
    echo.
    echo [依赖安装失败] 试试手动执行：
    echo     %PY% -m pip install -r requirements.txt
    echo.
    pause
    exit /b 1
  )
  echo       依赖装好了
) else (
  echo [2/3] 依赖已就绪
)

rem ---------- 3. 起服务 ----------
echo [3/3] 正在启动，几秒后浏览器会自动打开...
echo.
echo   地址：http://127.0.0.1:17890/
echo   关掉这个黑窗口 = 退出程序
echo.
%PY% backend.py --port 17890
set "CODE=%ERRORLEVEL%"

echo.
echo ============================================================
if not "%CODE%"=="0" (
  echo   非正常退出，退出码 %CODE%
  echo   把上面几行报错发出来
) else (
  echo   已退出
)
echo ============================================================
pause
