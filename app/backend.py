import argparse
import multiprocessing
import os
import subprocess
import sys
import threading
import webbrowser

import uvicorn

from yingjing.api import create_app

BROWSERS = [
    r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
    r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
    r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
    r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
]


def _open_window(port, delay=1.5):
    """用浏览器的 app 模式打开：没有地址栏和标签页，是独立窗口，看起来就是原生应用。"""

    def go():
        url = f"http://127.0.0.1:{port}/"
        for pattern in BROWSERS:
            exe = os.path.expandvars(pattern)
            if os.path.isfile(exe):
                try:
                    subprocess.Popen(
                        [exe, f"--app={url}", "--window-size=1440,900", "--no-first-run", "--no-default-browser-check"],
                        close_fds=True,
                    )
                    return
                except Exception:
                    continue
        webbrowser.open(url)

    threading.Timer(delay, go).start()


def _ensure_streams():
    """pythonw.exe 下 sys.stdout / sys.stderr 是 None。

    这时任何一个 print() 都会抛 AttributeError 让进程直接退出，
    所以先把它们指向日志文件，顺便把 uvicorn 的日志也留下来。
    """
    if sys.stdout is not None and sys.stderr is not None:
        return
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    log_dir = os.path.join(base, "YingJing")
    try:
        os.makedirs(log_dir, exist_ok=True)
        stream = open(os.path.join(log_dir, "backend.log"), "a", encoding="utf-8", buffering=1)
    except Exception:
        return
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


if __name__ == "__main__":
    _ensure_streams()
    multiprocessing.freeze_support()
    parser = argparse.ArgumentParser(description="映惊本地后端")
    parser.add_argument("--port", type=int, default=17890)
    parser.add_argument("--no-open", action="store_true", help="启动后不自动打开窗口")
    parser.add_argument("--browser", action="store_true", help="强制用普通浏览器标签页打开")
    args = parser.parse_args()
    print(f"映惊 YingJing 已启动：http://127.0.0.1:{args.port}/")
    print("（关闭这个窗口就退出；也可用 Ctrl+C）")
    if not args.no_open:
        if args.browser:
            threading.Timer(1.5, lambda: webbrowser.open(f"http://127.0.0.1:{args.port}/")).start()
        else:
            _open_window(args.port)
    uvicorn.run(create_app(), host="127.0.0.1", port=args.port, workers=1)
