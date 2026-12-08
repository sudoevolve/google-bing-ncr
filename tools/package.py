#!/usr/bin/env python3
"""生成商店上架包。

只收录扩展运行必需的文件，排除 tools/、README、install.js、preview.png 等。
商店审核看到包里有构建脚本会追问源码说明，多一事不如少一事。

用法：
    python tools/package.py
产出：
    dist/google-bing-ncr-<version>.zip   （manifest.json 在 zip 根目录）
    dist/extension/                       （解压后的目录，供本地复核 / 截图使用）
"""

import hashlib
import json
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

# 上架包内容：与 install.js 的 FILES 保持一致
FILES = [
    "manifest.json",
    "domains.js",
    "background.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "icons/icon16.png",
    "icons/icon48.png",
    "icons/icon128.png",
]


def main() -> int:
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    name = f"google-bing-ncr-{version}"

    # 只清理本脚本自己的产物。
    # 不能 rmtree 整个 dist —— dist/screenshots 是 make_screenshots.py 的输出，
    # 一并删掉会让已经做完的商店素材凭空消失。
    ext_dir = DIST / "extension"
    if ext_dir.exists():
        shutil.rmtree(ext_dir)
    for old in DIST.glob("google-bing-ncr-*.zip"):
        old.unlink()
    ext_dir.mkdir(parents=True)

    missing = []
    for rel in FILES:
        src = ROOT / rel
        if not src.exists():
            missing.append(rel)
            continue
        dst = ext_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    if missing:
        print("缺少文件，打包中止：")
        for m in missing:
            print("  -", m)
        return 1

    # manifest 里的每个引用都要能在包里找到，否则审核直接拒
    refs = []
    for key in ("background",):
        if "service_worker" in manifest.get(key, {}):
            refs.append(manifest[key]["service_worker"])
    refs.append(manifest["action"]["default_popup"])
    refs.extend(manifest["icons"].values())
    refs.extend(manifest["action"]["default_icon"].values())
    broken = [r for r in refs if not (ext_dir / r).exists()]
    if broken:
        print("manifest 引用的资源在包内不存在：")
        for b in broken:
            print("  -", b)
        return 1

    zip_path = DIST / f"{name}.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in FILES:
            zf.write(ext_dir / rel, rel)

    size = zip_path.stat().st_size
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()

    print(f"版本      {version}")
    print(f"文件数    {len(FILES)}")
    print(f"包大小    {size:,} 字节")
    print(f"SHA-256   {digest}")
    print(f"输出      {zip_path}")
    print()
    print("包内结构：")
    with zipfile.ZipFile(zip_path) as zf:
        for info in zf.infolist():
            print(f"  {info.filename:<24} {info.file_size:>7,} B")
    return 0


if __name__ == "__main__":
    sys.exit(main())
