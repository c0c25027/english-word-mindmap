"""公開する前に、サイトのファイルを機械で点検します。

使い方:
    python tools/check_site.py

調べること:
    - sw.js の VERSION が、サイトの中身と合っていること
    - 外部のファイルやサーバーを読み込んでいないこと
    - 辞書のファイルの数と中身の形が正しく、候補に出さないと決めた語が入っていないこと
    - 文字の色のコントラストが 4.5:1 以上であること

戻り値: 0 は問題なし、1 は問題ありです。
"""

import json
import pathlib
import re
import sys

import update_version

SITE = update_version.SITE
TOOLS = pathlib.Path(__file__).resolve().parent
PAIRS = [
    ("#333333", "#ffffff"), ("#333333", "#f4f7f8"), ("#333333", "#e6f4fa"), ("#333333", "#fff388"),
    ("#555555", "#ffffff"), ("#555555", "#f4f7f8"), ("#4f747a", "#ffffff"), ("#b84a44", "#ffffff"),
]


def contrast(a: str, b: str) -> float:
    """2色のコントラスト比を返します。引数: a と b は #rrggbb です。戻り値: 1〜21 です。"""

    def luminance(color: str) -> float:
        """相対輝度を返します。引数: color は #rrggbb です。戻り値: 0〜1 です。"""
        parts = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        parts = [p / 12.92 if p <= 0.03928 else ((p + 0.055) / 1.055) ** 2.4 for p in parts]
        return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]

    x, y = sorted((luminance(a), luminance(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def read_words(name: str) -> set:
    """単語の一覧を読みます。引数: name は tools/ のファイル名です。戻り値: 単語の集合です。"""
    lines = (TOOLS / name).read_text(encoding="utf-8").splitlines()
    return {x for x in lines if x and not x.startswith("#")}


def check_dictionary() -> list:
    """辞書のファイルを調べます。戻り値: 見つかった問題の文のリストです。"""
    problems = []
    meta = json.loads((SITE / "data/meta.json").read_text(encoding="utf-8"))
    blocked, groups = read_words("blocked_words.txt"), read_words("group_words.txt")
    total = {}
    for kind, count in (("words", meta["wordFiles"]), ("assoc", meta["assocFiles"])):
        files = sorted((SITE / "data" / kind).glob("*.json"))
        if len(files) != count:
            problems.append(f"{kind} のファイル数が {len(files)} です({count} のはずです)")
        total[kind] = 0
        for path in files:
            table = json.loads(path.read_text(encoding="utf-8"))
            total[kind] += len(table)
            for word, value in table.items():
                suggested = value if kind == "assoc" else value[1] + value[2] + value[3]
                hits = {p for w in suggested for p in w.split(" ")} & blocked
                if hits:
                    problems.append(f"{word} の候補に、出さない語があります: {sorted(hits)}")
                if kind == "assoc" and (word in groups or set(value) & groups):
                    problems.append(f"{word} の連想に、集団を表す語があります")
    if total != {"words": meta["count"]["words"], "assoc": meta["count"]["trg"]}:
        problems.append(f"収録数が meta.json と合いません: {total}")
    return problems


def main() -> int:
    """点検の結果を表示します。戻り値: 問題がなければ 0、あれば 1 です。"""
    problems = check_dictionary()
    if update_version.compute() != update_version.PATTERN.search((SITE / "sw.js").read_text(encoding="utf-8")).group(1):
        problems.append("sw.js の VERSION が古いです。python tools/update_version.py を実行してください")
    for path in [SITE / "index.html", *SITE.glob("js/*.js"), *SITE.glob("css/*.css"), SITE / "sw.js"]:
        text = path.read_text(encoding="utf-8")
        for pattern in (r"<(?:script|img|iframe)[^>]+src=\"https?:", r"<link rel=\"stylesheet\" href=\"https?:", r"fetch\(['\"`]https?:", r"@import", r"url\(['\"]?https?:"):
            if re.search(pattern, text):
                problems.append(f"{path.name} が外部を読み込んでいます: {pattern}")
    colors = re.findall(r"color: '(#[0-9a-f]{6})'", (SITE / "js/model.js").read_text(encoding="utf-8"))
    for a, b in PAIRS + [(c, "#ffffff") for c in colors]:
        if contrast(a, b) < 4.5:
            problems.append(f"コントラストが足りません: {a} と {b} で {contrast(a, b):.2f}")
    for problem in problems[:30]:
        print("NG:", problem)
    print("点検: 問題はありません。" if not problems else f"点検: {len(problems)} 件の問題があります。")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
