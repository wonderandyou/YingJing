# -*- mode: python ; coding: utf-8 -*-
# 安装器打包配置：把 dist/YingJing 整个塞进安装程序里当 payload
import os

block_cipher = None

PAYLOAD = os.path.join('dist', 'YingJing')
if not os.path.isdir(PAYLOAD):
    raise SystemExit('还没打包本体，先跑 PyInstaller yingjing.spec')

a = Analysis(
    ['installer.py'],
    pathex=[],
    binaries=[],
    datas=[
        (PAYLOAD, 'payload'),
        ('yingjing.ico', '.'),
    ],
    hiddenimports=['tkinter', 'tkinter.ttk', 'tkinter.filedialog', 'tkinter.messagebox', 'winreg'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['numpy', 'pandas', 'matplotlib', 'PIL', 'psutil', 'httpx', 'fastapi', 'uvicorn', 'webview'],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='YingJing-Setup',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    icon='yingjing.ico',
)
