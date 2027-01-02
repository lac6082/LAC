# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller build script for LAC (run from the repository root: pyinstaller LAC.spec)."""
from pathlib import Path
from PyInstaller.utils.hooks import collect_all

ROOT = Path(SPECPATH)

datas = [(str(ROOT / 'ui'), 'ui'), (str(ROOT / 'assets' / 'lhm'), 'assets' / 'lhm')]
binaries = []
hiddenimports = ['webview.platforms.edgechromium', 'clr_loader', 'clr', 'pythonnet', 'PIL.ImageOps', 'psutil']

for package in ('sounddevice', 'webview', 'pypdf', 'soundfile', 'imageio_ffmpeg', 'rapidocr_onnxruntime', 'onnxruntime'):
    try:
        tmp_ret = collect_all(package)
        datas += tmp_ret[0]
        binaries += tmp_ret[1]
        hiddenimports += tmp_ret[2]
    except Exception:
        continue
hiddenimports += ['fitz', 'pymupdf', 'cv2', 'shapely', 'pyclipper', 'lac_ext', 'lac_v27']

a = Analysis(
    [str(ROOT / 'app.py')],
    pathex=[str(ROOT)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='LAC',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=[str(ROOT / 'assets' / 'icon.ico')],
)