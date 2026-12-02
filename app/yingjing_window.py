# -*- coding: utf-8 -*-
r"""映惊 YingJing 窗口

pywebview(WebView2) 原生窗口，无系统标题栏。

要点：
  1. frameless=True —— 只有界面自己那条顶部栏
  2. js_api 暴露 minimize/close/move，注入 JS 补上 window.yingjingDesktop
     （前端按钮原本调的是 Electron 的 API，在 WebView2 里不存在）
  3. start(icon=...) 传图标；另外用 WM_SETICON 兜底
  4. 为窗口单独设置任务栏 ID 和图标，让 Windows 使用窗口提供的启动信息
"""

import ctypes
import os
import socket
import subprocess
import sys
import time
from ctypes import wintypes
from pathlib import Path

# PyInstaller 打包后 pythonnet 找不到 .NET：
# 报错 "Failed to resolve Python.Runtime.Loader.Initialize from ...Python.Runtime.dll"。
# 源码环境下 pythonnet 能自动探测，打包后必须显式告诉它运行时在哪。
# 本机两种都有：.NET Framework 4.8（自带 System.Windows.Forms）+ .NET 6.0.5（不含）。
# pywebview 的 winforms 后端要 System.Windows.Forms，所以必须用 netfx，
# 用 coreclr 会报 "Could not load file or assembly 'System.Windows.Forms'"。
for _k, _v in (
    ("DOTNET_ROOT", r"C:\Program Files\dotnet"),
    ("PYTHONNET_RUNTIME", "netfx"),
):
    os.environ.setdefault(_k, _v)

PORT = 17890
BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))


def _resolve_pythonw(env_name, fallback):
    """找 pythonw.exe：环境变量 → PATH → 本机已知位置。

    原来这里把本机的绝对路径写死了，换台电脑就跑不起来。
    保留 fallback 是为了让本机不装 PATH 也能直接双开。
    """
    import shutil as _shutil

    # 顺序很重要：环境变量 → 本机已知位置 → PATH。
    # 如果把 which 放前面，本机 PATH 里的 pythonw（3.11）会抢先匹配，
    # 后端就拿 3.11 去跑，依赖不在那儿，起不来。
    for cand in (os.getenv(env_name), fallback, _shutil.which("pythonw.exe")):
        if cand and os.path.isfile(cand):
            return cand
    return fallback


BACKEND_PY = _resolve_pythonw(
    "YJ_WINDOW_PYTHON",
    r"C:\Users\q3153\AppData\Local\Programs\Python\Python311\pythonw.exe",
)
BACKEND_SCRIPT_PY = _resolve_pythonw(
    "YJ_BACKEND_PYTHON",
    r"C:\Users\q3153\AppData\Local\Programs\Python\Python312\pythonw.exe",
)
ICON = os.path.join(BACKEND_DIR, "yingjing-taskbar.ico")
LOG_DIR = os.path.join(os.path.expanduser("~"), "AppData", "Local", "YingJing")
LOG = os.path.join(LOG_DIR, "window.log")
TITLE = "映惊 YingJing"
# Matching the pythonw Start-menu shortcut makes Explorer reuse its blank group icon.
APP_USER_MODEL_ID = "YingJing.Player.Window"


def log(msg):
    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(time.strftime("[%Y-%m-%d %H:%M:%S] ") + str(msg) + "\n")
    except Exception:
        pass


def port_open():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(0.4)
    try:
        s.connect(("127.0.0.1", PORT))
        return True
    except Exception:
        return False
    finally:
        try:
            s.close()
        except Exception:
            pass


def start_backend():
    # 打包成 exe 后，磁盘上没有 pythonw.exe 和 backend.py，
    # 只能拿"自己"加 --backend 参数再起一个进程当后端。
    if getattr(sys, "frozen", False):
        cmd = [sys.executable, "--backend", "--port", str(PORT), "--no-open"]
        cwd = os.path.dirname(sys.executable)
    else:
        script = os.path.join(BACKEND_DIR, "backend.py")
        if not os.path.isfile(script) or not os.path.isfile(BACKEND_SCRIPT_PY):
            log("后端文件缺失")
            return False
        cmd = [BACKEND_SCRIPT_PY, script, "--port", str(PORT), "--no-open"]
        cwd = BACKEND_DIR
    # 日志文件可能被占用（上一个实例没退干净），打不开就换地方，再不行就丢弃，
    # 绝不能让"记日志"这件事把整个程序拦下来。
    out = subprocess.DEVNULL
    for path in (
        os.path.join(LOG_DIR, "backend.log"),
        os.path.join(os.environ.get("TEMP", "."), "yingjing-backend.log"),
    ):
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            out = open(path, "ab", buffering=0)
            break
        except Exception as e:
            log("后端日志文件打不开: " + repr(e))
            out = subprocess.DEVNULL
    subprocess.Popen(
        cmd,
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        stdout=out,
        stderr=out,
        creationflags=0x08000000,
        close_fds=True,
    )
    log("已请求启动后端")
    return True


def ensure_backend():
    if port_open():
        log("后端已在运行")
        return True
    if not start_backend():
        return False
    for _ in range(120):
        time.sleep(0.5)
        if port_open():
            log("后端就绪")
            return True
    log("等待后端超时")
    return False


# ---------- Win32 ----------
WM_SETICON = 0x0080
ICON_SMALL = 0
ICON_BIG = 1
IMAGE_ICON = 1
LR_LOADFROMFILE = 0x0010
LR_DEFAULTSIZE = 0x0040
GA_ROOT = 2

# ★ 必须持有 LoadImageW 返回的图标句柄。
# 一旦这个句柄被释放，任务栏会立刻回退成 pythonw.exe 的默认图标
# （就是那个时钟 / 白纸）。鲸落工坊 launcher/galapp.py 第 587 行记的同一个坑。
_HICON_KEEP = None


def root_of(hwnd):
    """校正到顶层窗口。

    WebView2 的控件是子窗口，在子控件上 SendMessage(WM_SETICON) 只改窗口内部
    一小块区域，任务栏根本不认 —— 必须用 GetAncestor(GA_ROOT) 找到顶层。
    """
    if not hwnd:
        return 0
    try:
        root = ctypes.windll.user32.GetAncestor(wintypes.HWND(hwnd), GA_ROOT)
        if root:
            return int(root)
    except Exception as e:
        log("GetAncestor 失败: " + repr(e))
    return hwnd


def ensure_not_topmost(hwnd):
    """确保窗口不是置顶状态。

    本鲸调试时用过 SetWindowPos(hwnd, -1, ...)，而 -1 就是 HWND_TOPMOST，
    会让窗口永远压在别的窗口上面（点别的窗口也切不过去）。
    这里显式清掉 WS_EX_TOPMOST，并把窗口放回普通层级。
    """
    if not hwnd:
        return
    try:
        user32 = ctypes.windll.user32
        GWL_EXSTYLE = -20
        WS_EX_TOPMOST = 0x00000008
        HWND_NOTOPMOST = -2
        SWP_NOSIZE = 0x0001
        SWP_NOMOVE = 0x0002
        SWP_NOACTIVATE = 0x0010
        ex = user32.GetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE)
        if ex & WS_EX_TOPMOST:
            user32.SetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE, ex & ~WS_EX_TOPMOST)
            user32.SetWindowPos(
                wintypes.HWND(hwnd),
                wintypes.HWND(HWND_NOTOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE,
            )
            log("已取消窗口置顶（原 EXSTYLE=0x%X）" % ex)
        else:
            log("窗口未置顶，无需处理")
    except Exception as e:
        log("取消置顶失败: " + repr(e))


def _work_area():
    """当前显示器的工作区 (left, top, right, bottom)，已排除任务栏。"""
    try:
        SPI_GETWORKAREA = 0x0030
        rect = wintypes.RECT()
        ok = ctypes.windll.user32.SystemParametersInfoW(
            SPI_GETWORKAREA, 0, ctypes.byref(rect), 0
        )
        if ok:
            return rect.left, rect.top, rect.right, rect.bottom
    except Exception as e:
        log("取工作区失败: " + repr(e))
    return 0, 0, 0, 0


def clamp_to_workarea(x, y, w, h):
    """把窗口坐标夹进工作区。

    拖拽是前端算 dx/dy 交给这里的，没有任何边界，很容易把窗口拖到
    任务栏下面或屏幕外，底部工具栏/输入框就被永久盖住了。
    """
    left, top, right, bottom = _work_area()
    if right <= left or bottom <= top:
        return int(x), int(y)
    w = int(w or 0)
    h = int(h or 0)
    max_x = max(left, right - w) if w else right
    max_y = max(top, bottom - h) if h else bottom
    nx = min(max(int(x), left), max_x)
    ny = min(max(int(y), top), max_y)
    return nx, ny


def apply_icon(hwnd):
    global _HICON_KEEP
    if not hwnd or not os.path.isfile(ICON):
        log("apply_icon: hwnd=%s icon=%s" % (hwnd, os.path.isfile(ICON)))
        return
    hwnd = root_of(hwnd)
    try:
        user32 = ctypes.windll.user32
        user32.LoadImageW.restype = wintypes.HANDLE
        user32.LoadImageW.argtypes = [
            wintypes.HINSTANCE,
            wintypes.LPCWSTR,
            wintypes.UINT,
            ctypes.c_int,
            ctypes.c_int,
            wintypes.UINT,
        ]
        hicon = user32.LoadImageW(None, ICON, IMAGE_ICON, 0, 0, LR_LOADFROMFILE)
        if not hicon:
            log("LoadImageW 失败 err=%d" % ctypes.get_last_error())
            return
        hp = wintypes.WPARAM(int(hicon))
        old_small = user32.SendMessageW(
            wintypes.HWND(hwnd), WM_SETICON, wintypes.WPARAM(ICON_SMALL), wintypes.LPARAM(hp.value)
        )
        old_big = user32.SendMessageW(
            wintypes.HWND(hwnd), WM_SETICON, wintypes.WPARAM(ICON_BIG), wintypes.LPARAM(hp.value)
        )
        # ★ 保住引用，否则任务栏会退回 pythonw 的默认图标
        _HICON_KEEP = hicon
        log(
            "图标已设置 hwnd=0x%X 原小图标=%s 原大图标=%s（句柄已持有）"
            % (hwnd, old_small, old_big)
        )
    except Exception as e:
        log("apply_icon 失败: " + repr(e))


def find_window():
    """按进程 PID 找本进程的主窗口。

    不能用 FindWindowW(title)：frameless 窗口的标题会被页面 title 覆盖，
    拿不到就找不到窗口，图标那一步会静默失效。
    """
    pid = os.getpid()
    found = []

    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, _lparam):
        try:
            wpid = wintypes.DWORD()
            ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(wpid))
            if wpid.value == pid and ctypes.windll.user32.IsWindowVisible(hwnd):
                # 排除不可见的辅助窗口：要求有非零尺寸
                rect = wintypes.RECT()
                if ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(rect)):
                    if (rect.right - rect.left) > 200 and (rect.bottom - rect.top) > 200:
                        found.append(hwnd)
        except Exception:
            pass
        return True

    try:
        ctypes.windll.user32.EnumWindows(WNDENUMPROC(cb), 0)
    except Exception as e:
        log("EnumWindows 失败: " + repr(e))
    if found:
        log("找到主窗口 hwnd=0x%X（本进程）" % found[0])
        return found[0]
    return 0


# ---------- 窗口控制 ----------
_window = None


class Api:
    def minimize(self):
        try:
            _window.minimize()
            return True
        except Exception as e:
            log("minimize 失败: " + repr(e))
            return False

    def close(self):
        # 关窗口就把后台服务一起收掉，不然任务管理器里一直挂着 pythonw.exe。
        # 后端是独立进程，光 destroy 窗口杀不掉它，必须显式请求 /shutdown。
        # 想让它常驻（调试 / 网页访问）就设环境变量 YJ_KEEP_BACKEND=1。
        if os.getenv("YJ_KEEP_BACKEND") != "1":
            try:
                import urllib.request

                req = urllib.request.Request(
                    "http://127.0.0.1:%d/api/shutdown" % PORT,
                    data=b"{}",
                    method="POST",
                    headers={"Content-Type": "application/json"},
                )
                urllib.request.urlopen(req, timeout=2).read()
                log("已请求后端退出")
            except Exception as e:
                log("请求后端退出失败: " + repr(e))
        else:
            log("YJ_KEEP_BACKEND=1，保留后端")
        try:
            _window.destroy()
            return True
        except Exception as e:
            log("close 失败: " + repr(e))
            return False

    def move(self, dx, dy):
        try:
            x = _window.x if _window.x is not None else 0
            y = _window.y if _window.y is not None else 0
            w = _window.width or 0
            h = _window.height or 0
            nx, ny = clamp_to_workarea(int(x + dx), int(y + dy), w, h)
            if nx == int(x) and ny == int(y):
                # 已经顶到边界，别反复下发同样的移动
                return True
            _window.move(nx, ny)
            return True
        except Exception as e:
            log("move 失败: " + repr(e))
            return False

    def ping(self):
        return "pong"

    # ---- 桌面桥补齐 ----
    # 前端调的是驼峰名（getVersion / selectDirectory / openPath / showItemInFolder），
    # pywebview 会把 Python 方法名原样暴露给 JS，所以这里就用驼峰，别改成下划线。
    def getVersion(self):
        return "1.0"

    def getLogDir(self):
        try:
            return str(LOG_DIR)
        except Exception:
            return ""

    def selectDirectory(self):
        """弹系统目录选择框，返回选中路径；取消返回空串。"""
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            path = filedialog.askdirectory(title="选择文件夹")
            root.destroy()
            return path or ""
        except Exception as e:
            log("selectDirectory 失败: " + repr(e))
            return ""

    def openPath(self, path):
        """在资源管理器打开一个目录（支持 %LOCALAPPDATA% 这类环境变量）。"""
        try:
            p = Path(os.path.expandvars(str(path)))
            if not p.exists():
                return {"ok": False, "error": "路径不存在: " + str(p)}
            os.startfile(str(p))
            return {"ok": True}
        except Exception as e:
            log("openPath 失败: " + repr(e))
            return {"ok": False, "error": repr(e)}

    def showItemInFolder(self, path):
        """在资源管理器里定位（选中）一个文件。"""
        try:
            p = Path(path)
            if not p.exists():
                return {"ok": False, "error": "文件不存在: " + str(p)}
            subprocess.Popen(["explorer", "/select,", str(p)])
            return {"ok": True}
        except Exception as e:
            log("showItemInFolder 失败: " + repr(e))
            return {"ok": False, "error": repr(e)}


INJECT_JS = """
(function () {
  if (window.__yjInjected) return;
  window.__yjInjected = true;

  window.yingjingDesktop = {
    minimize: function () {
      try {
        if (window.pywebview && window.pywebview.api) { window.pywebview.api.minimize(); }
      } catch (e) {}
    },
    close: function () {
      try {
        if (window.pywebview && window.pywebview.api) { window.pywebview.api.close(); }
      } catch (e) {}
    },
    // 下面这几个是前端真正在用的桥方法。缺了它们，
    // 设置页的 getVersion() 会直接 TypeError 把整页打白。
    getVersion: function () {
      try {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.getVersion) {
          return window.pywebview.api.getVersion();
        }
      } catch (e) {}
      return Promise.resolve("1.0");
    },
    getLogDir: function () {
      try {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.getLogDir) {
          return window.pywebview.api.getLogDir();
        }
      } catch (e) {}
      return Promise.resolve("");
    },
    selectDirectory: function () {
      try {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.selectDirectory) {
          return window.pywebview.api.selectDirectory();
        }
      } catch (e) {}
      return Promise.resolve("");
    },
    openPath: function (path) {
      try {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.openPath) {
          return window.pywebview.api.openPath(path);
        }
      } catch (e) {}
      return Promise.resolve({ ok: false, error: "桌面桥不可用" });
    },
    showItemInFolder: function (path) {
      try {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.showItemInFolder) {
          return window.pywebview.api.showItemInFolder(path);
        }
      } catch (e) {}
      return Promise.resolve({ ok: false, error: "桌面桥不可用" });
    },
    isElectron: false,
    isPyWebView: true
  };

  var bar = document.querySelector('.titlebar');
  if (!bar) { return; }
  var dragging = false, lastX = 0, lastY = 0;

  bar.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    if (e.target.closest('button, nav, input, select, textarea, a, .no-drag')) return;
    dragging = true;
    lastX = e.screenX;
    lastY = e.screenY;
    e.preventDefault();
  });

  document.addEventListener('mousemove', function (e) {
    if (!dragging) return;
    var dx = e.screenX - lastX;
    var dy = e.screenY - lastY;
    if (dx === 0 && dy === 0) return;
    lastX = e.screenX;
    lastY = e.screenY;
    try {
      if (window.pywebview && window.pywebview.api) { window.pywebview.api.move(dx, dy); }
    } catch (err) {}
  });

  document.addEventListener('mouseup', function () { dragging = false; });
  window.addEventListener('blur', function () { dragging = false; });
})();
"""

DIAG_JS = """
(function(){
  try {
    var r = document.querySelector('#root');
    var first = '';
    if (r && r.firstElementChild) {
      var c = r.firstElementChild;
      var cs = getComputedStyle(c);
      first = (c.className || '').toString().slice(0, 60) + ' | display=' + cs.display + ' ' + cs.width + 'x' + cs.height;
    }
    var rules = -1;
    try {
      rules = (document.styleSheets[0] && document.styleSheets[0].cssRules) ? document.styleSheets[0].cssRules.length : -1;
    } catch (e) { rules = 'blocked'; }
    return {
      bodyLen: document.body ? document.body.innerHTML.length : -1,
      textLen: document.body ? document.body.innerText.length : -1,
      text: (document.body ? document.body.innerText : '').slice(0, 300),
      hasRoot: !!r,
      rootLen: r ? r.innerHTML.length : -1,
      rootDisplay: r ? getComputedStyle(r).display : 'none',
      firstChild: first,
      styles: document.styleSheets.length,
      cssRules: rules,
      title: document.title,
      pyt: typeof window.pywebview,
      hasApi: !!(window.pywebview && window.pywebview.api),
      desk: typeof window.yingjingDesktop,
      winBtns: document.querySelectorAll('.win-btn').length,
      winBtnBox: (function(){
        var b = document.querySelector('.win-btn');
        if (!b) return 'none';
        var r = b.getBoundingClientRect();
        var s = getComputedStyle(b);
        return 'x=' + Math.round(r.x) + ' y=' + Math.round(r.y) + ' w=' + Math.round(r.width) + ' h=' + Math.round(r.height) + ' display=' + s.display + ' opacity=' + s.opacity;
      })(),
      appShellW: (function(){
        var a = document.querySelector('.app-shell');
        return a ? Math.round(a.getBoundingClientRect().width) : -1;
      })(),
      innerW: window.innerWidth,
      url: location.href
    };
  } catch (e) { return { err: String(e) }; }
})();
"""


def clamp_window_now(hwnd):
    """启动时把窗口夹回工作区。

    默认位置在高 DPI 缩放或小屏上可能把底部压到任务栏下面，
    工具栏和聊天输入框就被永久盖住，必须开机就校正。
    """
    if not hwnd:
        return
    try:
        user32 = ctypes.windll.user32
        rect = wintypes.RECT()
        if not user32.GetWindowRect(wintypes.HWND(hwnd), ctypes.byref(rect)):
            return
        w = rect.right - rect.left
        h = rect.bottom - rect.top
        nx, ny = clamp_to_workarea(rect.left, rect.top, w, h)
        if nx == rect.left and ny == rect.top:
            return
        SWP_NOSIZE = 0x0001
        SWP_NOZORDER = 0x0004
        SWP_NOACTIVATE = 0x0010
        user32.SetWindowPos(
            wintypes.HWND(hwnd),
            wintypes.HWND(0),
            nx,
            ny,
            0,
            0,
            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
        )
        log("窗口已夹回工作区: (%d,%d) -> (%d,%d)" % (rect.left, rect.top, nx, ny))
    except Exception as e:
        log("夹窗口位置失败: " + repr(e))


def configure_taskbar():
    try:
        from yingjing_taskbar import configure
        if getattr(sys, "frozen", False):
            command = subprocess.list2cmdline([sys.executable])
        else:
            command = subprocess.list2cmdline([BACKEND_PY, os.path.abspath(__file__)])
        configure(_window.native.Handle.ToInt64(), APP_USER_MODEL_ID, TITLE, ICON, command)
    except Exception as e:
        log("设置任务栏图标失败: " + repr(e))


def on_loaded():
    for _ in range(10):
        hwnd = find_window()
        if hwnd:
            ensure_not_topmost(hwnd)
            clamp_window_now(hwnd)
            apply_icon(hwnd)
            break
        time.sleep(0.3)

    import threading

    def inject():
        for attempt in range(8):
            ok = False
            try:
                ok = _window.evaluate_js("!!document.querySelector('.titlebar')")
            except Exception:
                ok = False
            if ok:
                try:
                    _window.evaluate_js(INJECT_JS)
                    log("JS 注入完成（第 %d 次）" % (attempt + 1))
                except Exception as e:
                    log("JS 注入失败: " + repr(e))
                time.sleep(1.5)
                try:
                    diag = _window.evaluate_js(DIAG_JS)
                    log("DOM 诊断: " + str(diag))
                except Exception as e:
                    log("DOM 诊断失败: " + repr(e))
                return
            time.sleep(0.7)
        log("JS 注入放弃：一直没找到 .titlebar")

    threading.Thread(target=inject, daemon=True).start()


def main():
    global _window
    log("=== 启动窗口 ===")

    lock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        lock.bind(("127.0.0.1", 17891))
        lock.listen(1)
    except OSError:
        log("已有实例在跑，退出")
        return

    if not ensure_backend():
        try:
            ctypes.windll.user32.MessageBoxW(0, "后端启动失败，日志：\n" + LOG, TITLE, 0x10)
        except Exception:
            pass
        return

    try:
        shell = ctypes.OleDLL("shell32")
        set_app_id = shell.SetCurrentProcessExplicitAppUserModelID
        set_app_id.argtypes = [wintypes.LPCWSTR]
        set_app_id(APP_USER_MODEL_ID)
    except OSError as e:
        log("设置任务栏应用 ID 失败: " + repr(e))

    try:
        import webview
    except Exception as e:
        log("pywebview 不可用: " + repr(e))
        return

    # WebView2 参数。
    # 历史：之前为了治白屏加了 --disable-gpu + --disable-features=DirectComposition，
    # 白屏是好了，但代价是操作时会闪出一个全黑小窗（GPU 合成被关掉的副作用）。
    # 现在先完全不传参数试一次：如果白屏不复现，就彻底干净；
    # 如果白屏回来，再把 DirectComposition 那条加回来（它不像 disable-gpu 那样闪黑窗）。
    _extra = os.getenv("YJ_WEBVIEW_ARGS", "")
    if _extra:
        os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = _extra
    log("WebView2 参数: " + (os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") or "（默认，不加任何参数）"))

    try:
        _window = webview.create_window(
            TITLE,
            "http://127.0.0.1:%d/" % PORT,
            width=1440,
            height=900,
            min_size=(1100, 700),
            frameless=True,
            easy_drag=False,
            js_api=Api(),
            text_select=True,
        )
        log("窗口对象已创建（frameless）")
        _window.events.before_show += configure_taskbar
        webview.start(on_loaded, icon=ICON if os.path.isfile(ICON) else None)
        log("窗口关闭")
    except Exception as e:
        log("窗口启动失败: " + repr(e))
        try:
            ctypes.windll.user32.MessageBoxW(0, "窗口启动失败：\n" + repr(e), TITLE, 0x10)
        except Exception:
            pass


if __name__ == "__main__":
    main()
