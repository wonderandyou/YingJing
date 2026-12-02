# -*- coding: utf-8 -*-
"""映惊 YingJing 安装向导。

自带 payload（整个 YingJing 目录），不依赖 Inno Setup / NSIS 这类第三方工具：
  映惊安装程序.exe            -> 安装界面
  映惊安装程序.exe --uninstall -> 静默卸载
"""
import os
import shutil
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

APP_NAME = "映惊 YingJing"
APP_ID = "YingJing"
APP_VERSION = "1.0"
EXE_NAME = "YingJing.exe"
UNINST_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\%s" % APP_ID
NO_WINDOW = 0x08000000


def here():
    """打包后是 _MEIPASS，没打包就是脚本所在目录。"""
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))


def payload_dir():
    return os.path.join(here(), "payload")


def default_install_dir():
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(base, "Programs", APP_ID)


def start_menu_dir():
    base = os.environ.get("APPDATA") or os.path.expanduser("~")
    return os.path.join(base, "Microsoft", "Windows", "Start Menu", "Programs")


def desktop_dir():
    # 优先用真实的桌面路径（有人改过）
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
            capture_output=True, text=True, creationflags=NO_WINDOW, timeout=20,
        ).stdout.strip()
        if out and os.path.isdir(out):
            return out
    except Exception:
        pass
    return os.path.join(os.path.expanduser("~"), "Desktop")


def make_shortcut(lnk_path, target, workdir=None, icon=None):
    """用 WScript.Shell 建快捷方式，避免依赖 pywin32。"""
    os.makedirs(os.path.dirname(lnk_path), exist_ok=True)
    parts = [
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%s');" % lnk_path,
        "$s.TargetPath='%s';" % target,
        "$s.WorkingDirectory='%s';" % (workdir or os.path.dirname(target)),
        "$s.Description='%s';" % APP_NAME,
    ]
    if icon and os.path.isfile(icon):
        parts.append("$s.IconLocation='%s';" % icon)
    parts.append("$s.Save();")
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", "".join(parts)],
        capture_output=True, creationflags=NO_WINDOW, timeout=30,
    )


def write_uninstall_registry(install_dir):
    """写「应用和功能」里的卸载条目。

    卸载入口用安装目录里的 uninstall.exe（安装时把安装器自己复制过去的），
    比指望主程序解析 --uninstall 参数可靠。
    """
    uninst_exe = os.path.join(install_dir, "uninstall.exe")
    if not os.path.isfile(uninst_exe):
        uninst_exe = os.path.join(install_dir, EXE_NAME)
    size_kb = 0
    for root, _dirs, files in os.walk(install_dir):
        for name in files:
            try:
                size_kb += os.path.getsize(os.path.join(root, name)) // 1024
            except Exception:
                pass
    ps = (
        "$p='HKCU:\\%s';"
        "New-Item -Path $p -Force | Out-Null;"
        "Set-ItemProperty -Path $p -Name DisplayName -Value '%s';"
        "Set-ItemProperty -Path $p -Name DisplayVersion -Value '%s';"
        "Set-ItemProperty -Path $p -Name Publisher -Value 'wonderandyou';"
        "Set-ItemProperty -Path $p -Name InstallLocation -Value '%s';"
        "Set-ItemProperty -Path $p -Name DisplayIcon -Value '%s';"
        "Set-ItemProperty -Path $p -Name UninstallString -Value '\"%s\" --uninstall';"
        "Set-ItemProperty -Path $p -Name EstimatedSize -Value %d -Type DWord;"
        "Set-ItemProperty -Path $p -Name NoModify -Value 1 -Type DWord;"
        "Set-ItemProperty -Path $p -Name NoRepair -Value 1 -Type DWord"
    ) % (UNINST_KEY, APP_NAME, APP_VERSION, install_dir, uninst_exe, uninst_exe, size_kb)
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps],
        capture_output=True, creationflags=NO_WINDOW, timeout=30,
    )


def install_uninstaller(target):
    """把安装器自己复制一份到安装目录，专门用来卸载。"""
    try:
        me = sys.executable
        if not me or not os.path.isfile(me):
            return False
        dest = os.path.join(target, "uninstall.exe")
        shutil.copy2(me, dest)
        return os.path.isfile(dest)
    except Exception:
        return False


def copy_tree_with_progress(src, dst, progress_cb):
    total = 0
    for root, _dirs, files in os.walk(src):
        total += len(files)
    done = 0
    os.makedirs(dst, exist_ok=True)
    for root, dirs, files in os.walk(src):
        rel = os.path.relpath(root, src)
        target_root = dst if rel == "." else os.path.join(dst, rel)
        os.makedirs(target_root, exist_ok=True)
        for name in files:
            s = os.path.join(root, name)
            d = os.path.join(target_root, name)
            shutil.copy2(s, d)
            done += 1
            if progress_cb and total:
                progress_cb(done, total)


# ---------------- 卸载 ----------------

def do_uninstall():
    """从注册表里读出安装位置，删目录和快捷方式。"""
    silent = "--silent" in sys.argv[1:]
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINST_KEY) as k:
            install_dir = winreg.QueryValueEx(k, "InstallLocation")[0]
    except Exception:
        if not silent:
            root = tk.Tk()
            root.withdraw()
            messagebox.showerror(APP_NAME, "找不到安装记录，可能已经卸载过了。")
            root.destroy()
        return False

    root = None
    if not silent:
        root = tk.Tk()
        root.withdraw()
        if not messagebox.askyesno(APP_NAME, "确定要卸载 %s 吗？\n\n安装位置：\n%s" % (APP_NAME, install_dir)):
            root.destroy()
            return False

    # 顺手关掉正在跑的实例
    for name in (EXE_NAME, "映惊.exe"):
        subprocess.run(
            ["taskkill", "/F", "/IM", name],
            capture_output=True, creationflags=NO_WINDOW,
        )
    import time as _t

    if silent:
        _t.sleep(1)

    # 快捷方式和注册表可以立刻删
    for lnk in (
        os.path.join(desktop_dir(), "%s.lnk" % APP_ID),
        os.path.join(start_menu_dir(), "%s.lnk" % APP_ID),
    ):
        try:
            os.remove(lnk)
        except Exception:
            pass
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", "Remove-Item -Path 'HKCU:\\%s' -Recurse -Force" % UNINST_KEY],
        capture_output=True, creationflags=NO_WINDOW,
    )

    if silent:
        # 自己就在要删的目录里，必须先退出，再让批处理去删。
        bat = os.path.join(os.environ.get("TEMP") or ".", "yingjing_purge.bat")
        lines = [
            "@echo off",
            "chcp 65001 >nul 2>&1",
            "timeout /t 2 /nobreak >nul",
            'rmdir /s /q "%s"' % install_dir,
            'del "%%~f0"',
        ]
        with open(bat, "w", encoding="gbk", newline="\r\n") as f:
            f.write("\n".join(lines))
        subprocess.Popen(["cmd", "/c", bat], creationflags=NO_WINDOW, close_fds=True)
        os._exit(0)

    # 非静默：目录能删就删，删不掉的（自己占着）交给批处理收尾
    try:
        shutil.rmtree(install_dir, ignore_errors=True)
    except Exception:
        pass
    if os.path.isdir(install_dir):
        try:
            bat = os.path.join(os.environ.get("TEMP") or ".", "yingjing_purge.bat")
            with open(bat, "w", encoding="gbk", newline="\r\n") as f:
                f.write(
                    "\n".join(
                        [
                            "@echo off",
                            "timeout /t 2 /nobreak >nul",
                            'rmdir /s /q "%s"' % install_dir,
                            'del "%%~f0"',
                        ]
                    )
                )
            subprocess.Popen(["cmd", "/c", bat], creationflags=NO_WINDOW, close_fds=True)
        except Exception:
            pass

    if not silent:
        messagebox.showinfo(APP_NAME, "已卸载。\n\n用户数据（项目、素材、产物）还留在：\n%LOCALAPPDATA%\\YingJing\n\n要彻底清干净就手动删这个目录。")
        root.destroy()
    return True


# ---------------- 安装界面 ----------------

class Installer(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("%s 安装向导" % APP_NAME)
        self.resizable(False, False)
        self.configure(bg="#ffffff")
        self.geometry("620x420")
        try:
            self.iconbitmap(os.path.join(here(), "yingjing.ico"))
        except Exception:
            pass

        self.target = tk.StringVar(value=default_install_dir())
        self.desktop_lnk = tk.BooleanVar(value=True)
        self.launch_after = tk.BooleanVar(value=True)

        pad = {"padx": 26}

        tk.Label(self, text="映惊 YingJing", font=("Microsoft YaHei UI", 20, "bold"),
                 bg="#ffffff", fg="#1a1a1a", anchor="w").pack(fill="x", pady=(24, 0), **pad)
        tk.Label(self, text="本地 AI 视频创作工作站 · 版本 %s" % APP_VERSION,
                 font=("Microsoft YaHei UI", 9), bg="#ffffff", fg="#888888", anchor="w").pack(fill="x", pady=(2, 18), **pad)

        tk.Label(self, text="安装位置", font=("Microsoft YaHei UI", 9), bg="#ffffff", anchor="w").pack(fill="x", **pad)
        row = tk.Frame(self, bg="#ffffff")
        row.pack(fill="x", pady=(6, 14), **pad)
        tk.Entry(row, textvariable=self.target, font=("Consolas", 9), relief="solid", bd=1).pack(
            side="left", fill="x", expand=True, ipady=4)
        tk.Button(row, text="浏览…", command=self.browse, width=8).pack(side="left", padx=(8, 0))

        opts = tk.Frame(self, bg="#ffffff")
        opts.pack(fill="x", **pad)
        tk.Checkbutton(opts, text="创建桌面快捷方式", variable=self.desktop_lnk,
                       bg="#ffffff", activebackground="#ffffff").pack(anchor="w")
        tk.Checkbutton(opts, text="安装完成后立即运行", variable=self.launch_after,
                       bg="#ffffff", activebackground="#ffffff").pack(anchor="w")

        self.bar = ttk.Progressbar(self, mode="determinate", length=560)
        self.bar.pack(fill="x", pady=(16, 6), **pad)
        self.status = tk.Label(self, text="准备就绪", font=("Microsoft YaHei UI", 9),
                               bg="#ffffff", fg="#666666", anchor="w")
        self.status.pack(fill="x", **pad)

        foot = tk.Frame(self, bg="#ffffff")
        foot.pack(fill="x", side="bottom", pady=20, **pad)
        self.btn_install = tk.Button(foot, text="开始安装", command=self.start_install,
                                     font=("Microsoft YaHei UI", 10), bg="#2155d4", fg="#ffffff",
                                     activebackground="#1a46b0", activeforeground="#ffffff",
                                     relief="flat", width=14, cursor="hand2")
        self.btn_install.pack(side="right")
        tk.Button(foot, text="取消", command=self.destroy, width=8, relief="flat").pack(side="right", padx=(0, 10))

    def browse(self):
        d = filedialog.askdirectory(title="选择安装位置", initialdir=os.path.dirname(self.target.get()))
        if d:
            self.target.set(os.path.join(d, APP_ID))

    def start_install(self):
        target = self.target.get().strip()
        if not target:
            messagebox.showwarning(APP_NAME, "请填安装位置")
            return
        if " " in target:
            if not messagebox.askyesno(APP_NAME, "路径里有空格，可能出现问题。\n确定继续吗？\n\n%s" % target):
                return
        if os.path.isdir(target) and os.path.isfile(os.path.join(target, EXE_NAME)):
            if not messagebox.askyesno(APP_NAME, "这个位置已经装过了。\n覆盖安装吗？\n\n%s" % target):
                return
        self.btn_install.config(state="disabled")
        threading.Thread(target=self._install, args=(target,), daemon=True).start()

    def set_progress(self, done, total):
        self.bar["value"] = done * 100.0 / max(total, 1)
        self.status.config(text="复制文件 %d / %d" % (done, total))
        self.update_idletasks()

    def _install(self, target):
        try:
            src = payload_dir()
            if not os.path.isdir(src):
                raise RuntimeError("安装包损坏：找不到 payload 目录\n%s" % src)

            self.status.config(text="正在复制文件…")
            if os.path.isdir(target):
                # 覆盖安装：先清掉旧的可执行文件，别留锁住的老 exe
                for name in (EXE_NAME, "映惊.exe"):
                    old = os.path.join(target, name)
                    if os.path.isfile(old):
                        subprocess.run(["taskkill", "/F", "/IM", name],
                                       capture_output=True, creationflags=NO_WINDOW)
                        try:
                            os.remove(old)
                        except Exception:
                            pass
            copy_tree_with_progress(src, target, self.set_progress)

            self.status.config(text="写入卸载器…")
            install_uninstaller(target)

            exe = os.path.join(target, EXE_NAME)
            icon = os.path.join(target, "yingjing.ico")

            self.status.config(text="创建快捷方式…")
            make_shortcut(os.path.join(start_menu_dir(), "%s.lnk" % APP_ID), exe, target, icon)
            if self.desktop_lnk.get():
                make_shortcut(os.path.join(desktop_dir(), "%s.lnk" % APP_ID), exe, target, icon)

            self.status.config(text="写入卸载信息…")
            write_uninstall_registry(target)

            self.bar["value"] = 100
            self.status.config(text="安装完成")
            self.after(200, lambda: self._finish(exe, target))
        except Exception as e:
            self.status.config(text="安装失败")
            messagebox.showerror(APP_NAME, "安装失败：\n%s" % e)
            self.btn_install.config(state="normal")

    def _finish(self, exe, target):
        messagebox.showinfo(
            APP_NAME,
            "安装完成！\n\n位置：%s\n\n开始菜单和桌面都有快捷方式了。\n"
            "第一次打开会慢几秒（要初始化数据目录）。\n\n"
            "注意：要真正生成视频，还得装 ComfyUI 和模型。" % target,
        )
        if self.launch_after.get():
            try:
                subprocess.Popen([exe], cwd=target, close_fds=True)
            except Exception:
                pass
        self.destroy()


def arg_value(name, default=None):
    argv = sys.argv[1:]
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return default


def silent_install():
    """静默安装：给自动化测试和批量部署用。"""
    target = arg_value("--dir", default_install_dir())
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    log_path = os.path.join(base, "YingJing", "install.log")
    lines = []

    def say(msg):
        lines.append(msg)
        try:
            os.makedirs(os.path.dirname(log_path), exist_ok=True)
            with open(log_path, "a", encoding="utf-8") as f:
                f.write(msg + "\n")
        except Exception:
            pass

    try:
        say("静默安装到: %s" % target)
        src = payload_dir()
        say("payload: %s 存在=%s" % (src, os.path.isdir(src)))
        if os.path.isdir(target):
            for name in (EXE_NAME, "映惊.exe"):
                old = os.path.join(target, name)
                if os.path.isfile(old):
                    subprocess.run(["taskkill", "/F", "/IM", name],
                                   capture_output=True, creationflags=NO_WINDOW)
                    try:
                        os.remove(old)
                    except Exception:
                        pass
        copy_tree_with_progress(src, target, None)
        say("复制完成")
        say("卸载器=%s" % install_uninstaller(target))
        exe = os.path.join(target, EXE_NAME)
        icon = os.path.join(target, "yingjing.ico")
        make_shortcut(os.path.join(start_menu_dir(), "%s.lnk" % APP_ID), exe, target, icon)
        if "--desktop" in sys.argv[1:]:
            make_shortcut(os.path.join(desktop_dir(), "%s.lnk" % APP_ID), exe, target, icon)
            say("已建桌面快捷方式")
        write_uninstall_registry(target)
        say("已写卸载信息")
        say("安装完成: exe 存在=%s" % os.path.isfile(exe))
        return 0
    except Exception as e:
        import traceback

        say("安装失败: %s\n%s" % (e, traceback.format_exc()))
        return 1


def main():
    if "--uninstall" in sys.argv[1:]:
        do_uninstall()
        return
    if "--silent" in sys.argv[1:]:
        raise SystemExit(silent_install())
    Installer().mainloop()


if __name__ == "__main__":
    main()
