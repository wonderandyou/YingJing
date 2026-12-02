# -*- mode: python ; coding: utf-8 -*-
# 映惊 YingJing 打包配置
# 用 Python 3.11（pywebview / pythonnet 只支持到 3.11）

block_cipher = None

a = Analysis(
    ['launcher.py'],
    pathex=[],
    binaries=[],
    datas=[
        ('yingjing/web', 'yingjing/web'),
        ('yingjing-taskbar.ico', '.'),
        ('yingjing.ico', '.'),
        ('models.catalog.json', '.'),
    ],
    hiddenimports=[
        # uvicorn 是动态导入的，不列出来运行时会 ModuleNotFoundError
        'uvicorn.logging',
        'uvicorn.loops',
        'uvicorn.loops.auto',
        'uvicorn.loops.asyncio',
        'uvicorn.protocols',
        'uvicorn.protocols.http',
        'uvicorn.protocols.http.auto',
        'uvicorn.protocols.websockets',
        'uvicorn.protocols.websockets.auto',
        'uvicorn.lifespan',
        'uvicorn.lifespan.on',
        # 窗口外壳
        'webview',
        'webview.platforms.edgechromium',
        'clr',
        'pythonnet',
        # 解析与图片
        'multipart',
        'python_multipart',
        'PIL.Image',
        'PIL.ImageDraw',
        'psutil',
        'httpx',
        # 自己的包（保险起见全列）
        'yingjing.api',
        'yingjing.agent',
        'yingjing.llm',
        'yingjing.comfy',
        'yingjing.jobs',
        'yingjing.graph',
        'yingjing.downloads',
        'yingjing.media',
        'yingjing.capability',
        'yingjing.core',
        'yingjing.engine',
        'yingjing_taskbar',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'tkinter',
        'matplotlib',
        'numpy',
        'pandas',
        'scipy',
        'PyQt5',
        'PySide6',
        'test',
        'unittest',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='YingJing',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    icon='yingjing.ico',
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='YingJing',
)
