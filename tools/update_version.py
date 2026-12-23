"""site/ の中身から版の番号を計算し、sw.js の VERSION に書き込みます。

使い方:
    python tools/update_version.py          書き込みます
    python tools/update_version.py --check  合っているかだけを確かめます(合っていなければ 1 を返します)

VERSION が変わると、利用者のブラウザは古い保存分を捨てて、新しいファイルを保存し直します。
"""

import hashlib
import pathlib
import re
import sys

SITE = pathlib.Path(__file__).resolve().parent.parent / "site"
PATTERN = re.compile(r"const VERSION = '([0-9a-f]+)';")


def compute() -> str:
    """版の番号を返します。戻り値: sw.js の VERSION を除いた、すべてのファイルの中身から計算した12文字です。"""
    digest = hashlib.sha256()
    for path in sorted(p for p in SITE.rglob("*") if p.is_file()):
        data = path.read_bytes()
        if path.name == "sw.js":
            data = PATTERN.sub("const VERSION = '0';", data.decode("utf-8")).encode("utf-8")
        digest.update(path.relative_to(SITE).as_posix().encode("utf-8") + b"\0" + data + b"\0")
    return digest.hexdigest()[:12]


def main() -> int:
    """版の番号を書き込むか、確かめます。戻り値: 合っていれば 0、合っていなければ 1 です。"""
    path = SITE / "sw.js"
    text = path.read_text(encoding="utf-8")
    version = compute()
    if "--check" in sys.argv:
        return 0 if PATTERN.search(text).group(1) == version else 1
    path.write_text(PATTERN.sub(f"const VERSION = '{version}';", text), encoding="utf-8")
    print(version)
    return 0


if __name__ == "__main__":
    sys.exit(main())
