# -*- coding: utf-8 -*-
"""映惊 YingJing 打包入口。

同一个 exe 扮演两个角色：
  映惊.exe               -> 开原生窗口（顺带把后端拉起来）
  映惊.exe --backend ... -> 只起后端（窗口会在后台这样调自己）
"""
import os
import sys


def ensure_streams():
    """打包成 windowed 程序后 sys.stdout / stderr 是 None。

    注意用独立的 launcher.log：窗口进程再把 backend.log 交给后端子进程用。
    两个进程抢同一个文件会 PermissionError（踩过，exe 直接弹异常框）。
    """
    if sys.stdout is not None and sys.stderr is not None:
        return
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    log_dir = os.path.join(base, "YingJing")
    stream = None
    for path in (
        os.path.join(log_dir, "yingjing-launcher.log"),
        os.path.join(os.path.dirname(sys.executable), "yingjing-launcher.log"),
        os.path.join(os.environ.get("TEMP", "."), "yingjing-launcher.log"),
    ):
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            stream = open(path, "a", encoding="utf-8", buffering=1)
            break
        except Exception:
            stream = None
    if stream is None:
        return
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


def arg_value(name, default=None):
    argv = sys.argv[1:]
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return default


def trace(msg):
    """打包后排障用：逐步写文件，定位卡在哪一步。"""
    try:
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        p = os.path.join(base, "YingJing", "trace.log")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "a", encoding="utf-8") as f:
            f.write("[%s] %s\n" % (sys.argv[1:], msg))
    except Exception:
        pass


def run_backend():
    trace("run_backend: start")
    import uvicorn

    trace("run_backend: uvicorn %s" % uvicorn.__version__)
    from yingjing.api import create_app

    trace("run_backend: api imported")
    port = int(arg_value("--port", "17890"))
    app = create_app()
    trace("run_backend: app created, listening on %d" % port)
    print("映惊后端启动：http://127.0.0.1:%d/" % port)
    try:
        uvicorn.run(app, host="127.0.0.1", port=port, workers=1)
    except Exception:
        import traceback

        trace("run_backend: uvicorn 崩了\n" + traceback.format_exc())
        raise


def desktop_path():
    """读真实的桌面路径（用户可能改过，比如 Desktop_new）。"""
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
        ) as k:
            raw = winreg.QueryValueEx(k, "Desktop")[0]
        return os.path.expandvars(raw)
    except Exception:
        return os.path.join(os.path.expanduser("~"), "Desktop")


def uninstall():
    """卸载：确认后交给一个批处理延时删除（自己占着 exe 删不掉自己）。"""
    try:
        import ctypes

        target = os.path.dirname(sys.executable)
        if "--silent" not in sys.argv[1:]:
            msg = (
                "确定要卸载映惊 YingJing 吗？\n\n"
                "安装位置：\n%s\n\n"
                "你的项目、素材、生成的视频会保留在：\n%%LOCALAPPDATA%%\\YingJing" % target
            )
            # 4 = MB_YESNO, 0x20 = MB_ICONQUESTION
            if ctypes.windll.user32.MessageBoxW(0, msg, "映惊 YingJing", 0x04 | 0x20) != 6:
                return False
        appdata = os.environ.get("APPDATA") or os.path.expanduser("~")
        lines = [
            "@echo off",
            "chcp 65001 >nul 2>&1",
            "timeout /t 2 /nobreak >nul",
            'reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\YingJing" /f >nul 2>&1',
            'del "%s" >nul 2>&1' % os.path.join(desktop_path(), "YingJing.lnk"),
            'del "%s" >nul 2>&1'
            % os.path.join(appdata, "Microsoft", "Windows", "Start Menu", "Programs", "YingJing.lnk"),
            'rmdir /s /q "%s"' % target,
            'del "%%~f0"',
        ]
        bat = os.path.join(os.environ.get("TEMP") or ".", "yingjing_uninstall.bat")
        with open(bat, "w", encoding="gbk", newline="\r\n") as f:
            f.write("\n".join(lines))
        if "--silent" in sys.argv[1:]:
            # 静默模式也绝对不能等批处理：批处理要删的正是这个 exe 所在的目录，
            # 自己不退出就永远删不掉（踩过，卡死在那里）。
            subprocess.Popen(["cmd", "/c", bat], creationflags=0x08000000, close_fds=True)
            return True
        subprocess.Popen(
            ["cmd", "/c", bat],
            creationflags=0x08000000,
            close_fds=True,
        )
        os._exit(0)
    except Exception:
        import traceback

        try:
            import ctypes

            ctypes.windll.user32.MessageBoxW(0, traceback.format_exc()[-1200:], "卸载失败", 0x10)
        except Exception:
            pass
        return False


def run_window():
    import yingjing_window

    yingjing_window.main()


def main():
    try:
        ensure_streams()
        args = sys.argv[1:]
        if "--uninstall" in args:
            uninstall()
        elif "--backend" in args:
            run_backend()
        else:
            run_window()
    except Exception:
        # 打包成 windowed 后没有控制台，异常必须自己接住写下来，
        # 否则用户只看到一个「Unhandled exception in script」框，什么线索都没有。
        import traceback

        tb = traceback.format_exc()
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        crash = os.path.join(base, "YingJing", "crash.log")
        try:
            os.makedirs(os.path.dirname(crash), exist_ok=True)
            with open(crash, "a", encoding="utf-8") as f:
                f.write("\n===== %s =====\n%s\n" % (sys.executable, tb))
        except Exception:
            pass
        try:
            import ctypes

            ctypes.windll.user32.MessageBoxW(
                0,
                "启动失败，详细原因已写入：\n%s\n\n%s" % (crash, tb[-1200:]),
                "映惊 YingJing",
                0x10,
            )
        except Exception:
            pass


if __name__ == "__main__":
    main()
