"""Package only runtime files, with the directory structure used by Decky."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent
target = root.parent / "dist" / "Emotify-Decky.zip"
target.parent.mkdir(exist_ok=True)
with ZipFile(target, "w") as archive:
    for relative in ("plugin.json", "package.json", "main.py", "dist/index.js"):
        info = ZipInfo(f"Emotify/{relative}")
        info.external_attr = 0o100644 << 16
        archive.writestr(info, (root / relative).read_bytes(), ZIP_DEFLATED)
print(sha256(target.read_bytes()).hexdigest(), target.name)
