"""Build a source-only ZIP from the maintained project files."""

import hashlib
import json
import os
import stat
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parent.parent
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
destination = root / "releases" / f"DiscordAsistan-{version}-Source.zip"
prefix = "discordasistan/"
root_files = (
    ".gitignore", "LICENSE", "README.md", "README.tr.md", "KULLANIM.md",
    "GUNCELLEME.md", "INDIRME-KORUMASI.md", "LOCALIZATION.md",
    "THIRD-PARTY-NOTICES.md", "package.json", "package-lock.json",
    "tsconfig.json", "vite.config.ts", "index.html", "update-config.json",
    "Build-Windows.ps1", "Package-Windows.ps1", "Verify-Package.ps1",
)
source_dirs = ("src", "src-tauri", "public", "scripts", "tests", "docs")
source_extensions = {
    ".css", ".html", ".ico", ".js", ".json", ".lock", ".md", ".mjs",
    ".png", ".ps1", ".py", ".rs", ".svg", ".toml", ".ts", ".tsx",
    ".ttf", ".txt", ".woff", ".woff2",
}
generated_dirs = {"target", "node_modules", "gen", "__pycache__"}
private_dirs = {"accounts", "library", "sessions", "vault"}


def check_regular(path):
    metadata = path.lstat()
    attributes = getattr(metadata, "st_file_attributes", 0)
    if path.is_symlink() or attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise RuntimeError(f"Unexpected linked source: {path.relative_to(root)}")


files = [root / name for name in root_files]
for folder in source_dirs:
    for current, dirs, names in os.walk(root / folder):
        directory = Path(current)
        check_regular(directory)
        dirs[:] = [
            name for name in dirs
            if not name.startswith(".") and name not in generated_dirs | private_dirs
        ]
        for name in names:
            path = directory / name
            if not name.startswith(".") and path.suffix.lower() in source_extensions:
                files.append(path)

expected = {
    "package-lock.json", "README.md", "README.tr.md", "LICENSE",
    "public/Inter-Regular.ttf", "public/Inter-SemiBold.ttf",
    "src-tauri/Cargo.toml", "src-tauri/src/main.rs", "src/main.tsx",
}
relative_paths = {path.relative_to(root).as_posix() for path in files}
if missing := expected - relative_paths:
    raise RuntimeError(f"Missing source: {', '.join(sorted(missing))}")
for path in files:
    check_regular(path)
    if not path.is_file():
        raise RuntimeError(f"Missing source file: {path.relative_to(root)}")

destination.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(files):
        archive.write(path, prefix + path.relative_to(root).as_posix())

with zipfile.ZipFile(destination) as archive:
    if archive.testzip() is not None or set(archive.namelist()) != {prefix + name for name in relative_paths}:
        raise RuntimeError("Source ZIP verification failed")

digest = hashlib.sha256(destination.read_bytes()).hexdigest().upper()
destination.with_suffix(".zip.sha256").write_text(f"{digest}  {destination.name}\n", encoding="ascii")
print(f"Validated {len(files)} source files; {destination.stat().st_size} bytes; SHA256 {digest}")
