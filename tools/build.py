#!/usr/bin/env python3
"""Build a self-contained Linux folder and a native Apple Silicon bundle."""
import hashlib
import json
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
WORK = ROOT / '.build'
CACHE = WORK / 'cache'
VERSION = '45.8.2'
NAME = 'Emotify Deck'
APP = ROOT / 'app'
APP_VERSION = json.loads((APP / 'package.json').read_text())['version']
SHA256 = {
    'darwin-arm64': '4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e',
    'linux-x64': 'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3',
}


def run(*args):
    subprocess.run([str(a) for a in args], check=True)


def runtime(kind, directory):
    name = f'electron-v{VERSION}-{kind}.zip'
    path = CACHE / name
    if not path.exists():
        print('Downloading', name, flush=True)
        with urllib.request.urlopen(f'https://github.com/electron/electron/releases/download/v{VERSION}/{name}', timeout=120) as r:
            with path.with_suffix('.part').open('wb') as f:
                shutil.copyfileobj(r, f)
        path.with_suffix('.part').replace(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256[kind]:
        raise RuntimeError(f'Checksum mismatch for {path}')
    directory.mkdir(parents=True, exist_ok=True)
    run('unzip', '-q', path, '-d', directory)


def resources(dest):
    (dest / 'default_app.asar').unlink(missing_ok=True)
    shutil.copytree(APP, dest / 'app', ignore=shutil.ignore_patterns('.*', '*.log'))


def linux(scratch):
    package = scratch / 'EmotifyDeck'
    dest = package / 'runtime'
    runtime('linux-x64', dest)
    (dest / 'electron').rename(dest / 'emotify-deck')
    resources(dest / 'resources')
    shutil.copytree(ROOT / 'artwork', package / 'artwork')
    for file in ('run.sh', 'install.sh'):
        shutil.copy2(ROOT / 'packaging' / file, package / file)
        (package / file).chmod(0o755)
    for file in ('README.md', 'docs/decky-panel.png'):
        (package / file).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / file, package / file)
    archive = OUT / 'EmotifyDeck-linux-x64.tar.gz'
    with tarfile.open(archive, 'w:gz', compresslevel=5) as tar:
        tar.add(package, arcname='EmotifyDeck')
    print(archive, flush=True)


def mac(scratch):
    if sys.platform != 'darwin':
        raise RuntimeError('Build macOS bundles on macOS')
    base = scratch / 'darwin'
    runtime('darwin-arm64', base)
    bundle = base / (NAME + '.app')
    (base / 'Electron.app').rename(bundle)
    main = bundle / 'Contents'
    dest = main / 'Resources'
    resources(dest)
    for file in ['LICENSE', 'LICENSES.chromium.html']:
        shutil.copy2(base / file, dest / file)
    (main / 'MacOS/Electron').rename(main / 'MacOS' / NAME)
    plist = main / 'Info.plist'
    info = plistlib.loads(plist.read_bytes())
    for key in ['ElectronAsarIntegrity', 'NSBluetoothAlwaysUsageDescription',
                'NSBluetoothPeripheralUsageDescription', 'NSCameraUsageDescription', 'NSAudioCaptureUsageDescription']:
        info.pop(key, None)
    info.update(CFBundleName=NAME, CFBundleExecutable=NAME, CFBundleDisplayName=NAME,
                CFBundleIdentifier='local.emotify.deck', CFBundleShortVersionString=APP_VERSION,
                CFBundleVersion=APP_VERSION, CFBundleIconFile='EmotifyDeck.icns',
                NSMicrophoneUsageDescription='Микрофон нужен для голосовых комнат Emotify и локальной проверки звука.',
                LSApplicationCategoryType='public.app-category.social-networking')
    plist.write_bytes(plistlib.dumps(info))
    # Electron locates these helpers relative to CFBundleExecutable.
    for helper in (main / 'Frameworks').glob('Electron Helper*.app'):
        f = helper / 'Contents' / 'Info.plist'
        props = plistlib.loads(f.read_bytes())
        new = helper.stem.replace('Electron', NAME, 1)
        binary = helper / 'Contents/MacOS' / props.get('CFBundleExecutable', helper.stem)
        binary.rename(binary.with_name(new))
        props.update(CFBundleName=new, CFBundleExecutable=new, CFBundleDisplayName=new,
                     CFBundleIdentifier=props['CFBundleIdentifier'].replace('com.github.Electron','local.emotify.deck'))
        f.write_bytes(plistlib.dumps(props))
        helper.rename(helper.with_name(new + '.app'))
    iconset = scratch / 'EmotifyDeck.iconset'
    iconset.mkdir()
    for size in (16, 32, 128, 256, 512):
        for factor, suffix in ((1, ''), (2, '@2x')):
            target = iconset / f'icon_{size}x{size}{suffix}.png'
            run('sips', '-s', 'format', 'png', '-z', size * factor, size * factor, APP / 'icon.png', '--out', target)
    run('iconutil', '-c', 'icns', iconset, '-o', dest / 'EmotifyDeck.icns')
    run('codesign', '--force', '--deep', '--sign', '-', bundle)
    run('codesign', '--verify', '--strict', '--deep', bundle)
    final = OUT / bundle.name
    if final.exists():
        existing = plistlib.loads((final / 'Contents/Info.plist').read_bytes())
        if existing.get('CFBundleIdentifier') != 'local.emotify.deck':
            raise RuntimeError('Another application already exists at the target path.')
        final.rename(scratch / 'previous.app')
    bundle.rename(final)
    print(final, flush=True)


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        for target in sys.argv[1:] or (['linux', 'mac'] if sys.platform == 'darwin' else ['linux']):
            {'linux': linux, 'mac': mac}[target](Path(tmp))
