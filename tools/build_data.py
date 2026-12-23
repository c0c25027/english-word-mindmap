"""英単語の辞書データを、公開されている4つの資料から作ります。

使い方:
    python tools/build_data.py --src 資料のフォルダ --out site/data
    事前に: pip install numpy

資料のフォルダに置くもの(入手先と条件は DATA_LICENSES.md にあります):
    english-wordnet-2026-json.zip         Open English WordNet 2026
    conceptnet-assertions-5.7.0.csv.gz    ConceptNet 5.7(英語どうしの行だけを抜き出したものでも動きます)
    glove-wiki-gigaword-300.gz            GloVe 6B 300次元(1行目に件数がある word2vec 形式)
    wn-data-jpn.tab, ili-map-pwn30.tab    日本語 WordNet と、語義番号の対応表

作るもの:
    words/NN.json   意味・類義語・対義語・意味が近い語
    assoc/NN.json   連想語
    forms.json      不規則な活用形から原形への対応
    meta.json       収録数と分割数
"""

import argparse
import gzip
import json
import pathlib
import re
import shutil
import zipfile
from collections import Counter, defaultdict

import numpy as np

WORD_PATTERN = re.compile(r"^[a-z][a-z'\-]*( [a-z][a-z'\-]*)?$")
WORD_FILES = 64
ASSOC_FILES = 32
MAX_WORDS = 12
# 性別を表す語です。文章の偏りを避けるため、連想には人が答えた関係だけを使い、「〜 woman」のような複合語も出しません。
GENDER_WORDS = set("woman women man men girl girls boy boys lady ladies female females male males".split())
FUNCTION_WORDS = set(
    "a an the of to in on at for by with from into onto upon and or but nor not no is are was were be been being have"
    " has had having do does did done doing will would can could may might must shall should this that these those it its"
    " he she they we you i his her hers their theirs our ours your yours my mine me him them us as if then than so such"
    " also very just only more most much many some any all each every both few other another same own here there where"
    " when who whom whose which what why how now yet still even ever never always again almost already however though"
    " although because while whereas since until unless about above below under over between among through during before"
    " after against within without off out up down one two three four five six seven eight nine ten eleven twelve hundred"
    " thousand million billion first second third get got gets getting go goes going went gone come comes came let lets"
    " put puts say says said saying tell told make makes made making take takes took taken give gave given else instead"
    " wo ca re ve ll etc per via".split()
)


def bucket_of(word: str, count: int) -> int:
    """単語を入れるファイルの番号を返します。

    引数: word は単語、count はファイルの数です。
    戻り値: 0 以上 count 未満の番号です。
    動作: 画面側の related-words.js と同じ計算をします。片方だけを変えないでください。
    """
    value = 0
    for char in word:
        value = (value * 31 + ord(char)) % 1000003
    return value % count


def is_same_family(a: str, b: str) -> bool:
    """2つの単語が同じ語の活用形とみなせるかを返します(coffee と coffees など)。

    引数: a と b は単語です。
    戻り値: 活用形とみなせれば True です。
    """
    short, long = sorted((a, b), key=len)
    if short == long:
        return True
    for suffix in ("s", "es", "ed", "d", "ing", "er", "est", "ly", "r", "st"):
        if long == short + suffix:
            return True
        if short.endswith("e") and long == short[:-1] + suffix:
            return True
        if short.endswith("y") and long == short[:-1] + "i" + suffix:
            return True
        if long == short + short[-1] + suffix:
            return True
    return False


class WordNet:
    """Open English WordNet の読み込みと検索を担当します。"""

    def __init__(self, path: pathlib.Path):
        """zip を読み込みます。引数: path は JSON 版の zip です。"""
        self.entries: dict = {}
        self.synsets: dict = {}
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                stem = pathlib.PurePosixPath(name).name
                if not stem.endswith(".json") or stem == "frames.json":
                    continue
                target = self.entries if stem.startswith("entries") else self.synsets
                target.update(json.loads(archive.read(name)))
        self.sense_word = {s["id"]: w for w, e in self.entries.items() for p in e.values() for s in p.get("sense", [])}
        self.sense_data = {s["id"]: s for e in self.entries.values() for p in e.values() for s in p.get("sense", [])}
        self.synset_senses = defaultdict(list)
        for sense in self.sense_data.values():
            self.synset_senses[sense["synset"]].append(sense)
        self.hyponyms = defaultdict(list)
        for key, synset in self.synsets.items():
            for parent in synset.get("hypernym", []):
                self.hyponyms[parent].append(key)

    def senses(self, word: str, per_pos: int) -> list:
        """単語の語義を、品詞をまたいで番号の小さい順に返します。

        引数: word は見出し語、per_pos は品詞ごとの語義の上限です。
        戻り値: 語義の辞書のリストです。
        """
        groups = [p.get("sense", [])[:per_pos] for p in self.entries.get(word, {}).values()]
        groups.sort(key=len, reverse=True)
        return [g[i] for i in range(per_pos) for g in groups if i < len(g)]

    def synonyms(self, word: str) -> list:
        """類義語の候補を、語義の順に返します。引数: word は見出し語です。戻り値: 単語のリストです。"""
        return [m for s in self.senses(word, 3) for m in self.synsets[s["synset"]]["members"]]

    def antonyms(self, word: str) -> list:
        """対義語の候補を返します。直接の対義語がない形容詞は、似た語の対義語も使います。

        引数: word は見出し語です。戻り値: 単語のリストです。
        """
        direct = [self.sense_word[a] for s in self.senses(word, 9) for a in s.get("antonym", []) if a in self.sense_word]
        if direct:
            return direct
        near = []
        for sense in self.senses(word, 2):
            for key in self.synsets[sense["synset"]].get("similar", []):
                for other in self.synset_senses[key]:
                    near += [self.sense_word[a] for a in other.get("antonym", []) if a in self.sense_word]
        return near

    def related(self, word: str) -> list:
        """意味が近い語(上位語・下位語・似た語・部分)の候補を返します。引数: word は見出し語です。戻り値: 単語のリストです。"""
        out = []
        for sense in self.senses(word, 3):
            synset = self.synsets[sense["synset"]]
            keys = [k for r in ("similar", "also", "hypernym", "mero_part", "entails", "causes", "attribute") for k in synset.get(r, [])]
            keys += self.hyponyms.get(sense["synset"], [])
            out += [m for k in keys if k in self.synsets for m in self.synsets[k]["members"]]
        return out

    def irregular_forms(self) -> dict:
        """不規則な活用形から原形への対応を返します。戻り値: {活用形: 原形} です。"""
        out = {}
        for word, entry in self.entries.items():
            if word != word.lower():
                continue
            for pos in entry.values():
                for form in pos.get("form", []):
                    if WORD_PATTERN.match(form) and form != word:
                        out.setdefault(form, word)
        return out


class Vectors:
    """GloVe の単語ベクトルを担当します。並び順は、使われる頻度の順です。"""

    def __init__(self, path: pathlib.Path):
        """読み込みます(2回目以降のために .npy に保存します)。引数: path は gz ファイルです。"""
        cache = path.with_suffix(".npy")
        names = path.with_suffix(".names.json")
        if not cache.exists():
            words, rows = [], np.zeros((400000, 300), np.float32)
            with gzip.open(path, "rt", encoding="utf-8") as file:
                next(file)
                for i, line in enumerate(file):
                    parts = line.rstrip().split(" ")
                    words.append(parts[0])
                    rows[i] = np.array(parts[1:], np.float32)
            np.save(cache, rows[: len(words)])
            names.write_text(json.dumps(words))
        matrix = np.load(cache)
        self.rank = {w: i for i, w in enumerate(json.loads(names.read_text()))}
        matrix -= matrix[:20000].mean(0)
        self.matrix = matrix / np.maximum(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-6)

    def rank_of(self, text: str) -> int:
        """頻度の順位を返します。2語のときは、珍しい方の順位です。引数: text は単語です。戻り値: 順位です。"""
        return max(self.rank.get(part, 10**6) for part in text.split(" "))

    def vector(self, text: str):
        """長さ1のベクトルを返します。引数: text は単語です。戻り値: 配列です。収録がなければ None です。"""
        rows = [self.matrix[self.rank[p]] for p in text.split(" ") if p in self.rank]
        if len(rows) != len(text.split(" ")):
            return None
        total = np.sum(rows, axis=0)
        return total / max(float(np.linalg.norm(total)), 1e-6)

    def similarity(self, a: str, b: str) -> float:
        """2語の近さを返します。引数: a と b は単語です。戻り値: -1〜1 です。収録がなければ -1 です。"""
        x, y = self.vector(a), self.vector(b)
        return -1.0 if x is None or y is None else float(x @ y)


class ConceptNet:
    """ConceptNet のうち、CC BY の印が付いた英語どうしの関係を担当します。"""

    RELATIONS = {
        "RelatedTo", "UsedFor", "AtLocation", "HasProperty", "CapableOf", "PartOf", "HasA", "Causes",
        "HasSubevent", "HasPrerequisite", "CausesDesire", "MotivatedByGoal", "MadeOf", "ReceivesAction",
    }

    def __init__(self, path: pathlib.Path):
        """読み込みます。引数: path は CSV の gz ファイルです。"""
        self.weights = defaultdict(Counter)
        with gzip.open(path, "rt", encoding="utf-8") as file:
            for line in file:
                _, relation, start, end, info = line.rstrip("\n").split("\t")
                if relation[3:] not in self.RELATIONS or not start.startswith("/c/en/") or not end.startswith("/c/en/"):
                    continue
                data = json.loads(info)
                if data["license"] != "cc:by/4.0":
                    continue
                a, b = (x.split("/")[3].replace("_", " ") for x in (start, end))
                if a != b:
                    self.weights[a][b] += data["weight"]
                    self.weights[b][a] += data["weight"]


class JapaneseWordNet:
    """日本語 WordNet から、語義ごとの日本語を引きます。"""

    def __init__(self, words: pathlib.Path, mapping: pathlib.Path):
        """読み込みます。引数: words は日本語の表、mapping は語義番号の対応表です。"""
        lemmas = defaultdict(list)
        sentences = []
        for line in words.read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if parts[1] == "jpn:lemma":
                lemmas[parts[0]].append(parts[2].replace("+", "").replace("_", " "))
            elif parts[1] in ("jpn:def", "jpn:exe"):
                sentences.append(parts[-1])
        self.by_ili = {}
        for line in mapping.read_text(encoding="utf-8").splitlines():
            ili, offset = line.split("\t")
            found = lemmas.get(offset) or lemmas.get(offset.replace("-s", "-a"))
            if found:
                self.by_ili[ili] = found
        # 1つの語義に多くの語が並ぶため、同じ資料の説明文と例文によく出る語を先に出します。
        known = {w for ws in lemmas.values() for w in ws if 1 <= len(w) <= 10}
        self.frequency = Counter()
        for text in sentences:
            for i in range(len(text)):
                for size in range(1, 11):
                    part = text[i : i + size]
                    if len(part) == size and part in known:
                        self.frequency[part] += 1

    def lookup(self, synset: dict) -> str:
        """語義の日本語を最大3語、「・」でつないで返します。引数: synset は WordNet の語義です。戻り値: 文字列です。なければ空文字です。"""
        found = [w for w in dict.fromkeys(self.by_ili.get(synset.get("ili"), [])) if len(w) <= 10]
        found.sort(key=lambda w: (len(w) == 1 and "ぁ" <= w <= "ヶ", -self.frequency[w], len(w)))
        used = [w for w in found if self.frequency[w] >= 2] or found
        return "・".join(used[:3])


class DictionaryBuilder:
    """4つの資料を組み合わせて、画面で使う辞書を作ります。"""

    def __init__(self, src: pathlib.Path):
        """資料を読み込みます。引数: src は資料のフォルダです。"""
        here = pathlib.Path(__file__).parent
        self.wordnet = WordNet(src / "english-wordnet-2026-json.zip")
        self.vectors = Vectors(src / "glove-wiki-gigaword-300.gz")
        self.concepts = ConceptNet(src / "conceptnet-assertions-5.7.0.csv.gz")
        self.japanese = JapaneseWordNet(src / "wn-data-jpn.tab", src / "ili-map-pwn30.tab")
        self.blocked = self.read_list(here / "blocked_words.txt")
        self.sensitive = self.read_list(here / "group_words.txt")
        entries = self.wordnet.entries
        self.common = [
            w for w in entries
            if re.match(r"^[a-z]{3,}$", w) and self.vectors.rank.get(w, 10**6) < 20000
            and w not in FUNCTION_WORDS and w not in self.blocked and w not in self.sensitive
        ]
        self.common_set = set(self.common)
        rows = self.vectors.matrix[[self.vectors.rank[w] for w in self.common]]
        self.common_rows = rows
        self.hubness = self.measure_hubness(rows)

    @staticmethod
    def read_list(path: pathlib.Path) -> set:
        """1行1語の一覧を読みます(# で始まる行は注記です)。引数: path はファイルです。戻り値: 単語の集合です。"""
        lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
        return {x.strip() for x in lines if x.strip() and not x.startswith("#")}

    @staticmethod
    def measure_hubness(rows: np.ndarray, k: int = 10) -> np.ndarray:
        """どの語にも近く出てしまう度合いを測ります。

        引数: rows は長さ1のベクトルの行列、k は平均をとる近い語の数です。
        戻り値: 語ごとの度合いです。
        """
        out = np.empty(len(rows), np.float32)
        for i in range(0, len(rows), 2000):
            scores = rows[i : i + 2000] @ rows.T
            out[i : i + 2000] = np.partition(scores, -k - 1, axis=1)[:, -k - 1 :].mean(1)
        return out

    def clean(self, words, target: str, limit: int = MAX_WORDS) -> list:
        """候補から、使えない語・重複・珍しい語を除きます。

        引数: words は候補、target は見出し語、limit は上限です。
        戻り値: 整えた単語のリストです。
        """
        out = []
        for w in words:
            if w in out or w == target or w != w.lower() or not WORD_PATTERN.match(w) or w in self.blocked:
                continue
            if self.vectors.rank_of(w) >= 40000 or any(p in self.blocked for p in w.split(" ")):
                continue
            out.append(w)
            if len(out) >= limit:
                break
        return out

    def by_similarity(self, words, target: str, floor: float) -> list:
        """見出し語に近い順に並べます。引数: words は候補、target は見出し語、floor は近さの下限です。戻り値: 単語のリストです。"""
        scored = {w: self.vectors.similarity(w, target) for w in set(words) if w == w.lower()}
        return [w for w in sorted(scored, key=lambda w: (-scored[w], w)) if scored[w] >= floor]

    def association(self, word: str, exclude: set) -> list:
        """連想語を返します。

        引数: word は見出し語、exclude は類義語などほかのタブに出す語です。
        戻り値: 単語のリストです。
        動作: 人が答えた関係(ConceptNet)を最大6語、残りを単語ベクトルの近い語で埋めます。
              国籍・宗教・性別などの集団を表す語では、文章の偏りが出やすいベクトルを使いません。
        """
        human = [
            w for w, weight in sorted(self.concepts.weights.get(word, {}).items(), key=lambda t: (-t[1], self.vectors.rank_of(t[0])))
            if weight >= 1 and w in self.common_set and self.vectors.similarity(w, word) >= 0.2
        ]
        if word in self.sensitive:
            return []
        near = []
        vector = self.vectors.vector(word)
        if vector is not None and word not in GENDER_WORDS:
            scores = 2 * (self.common_rows @ vector) - self.hubness
            near = [self.common[i] for i in np.argsort(-scores)[:80]]
        out = []
        for w in human[:6] + near + human[6:]:
            if w in exclude or is_same_family(w, word) or any(is_same_family(w, o) for o in out):
                continue
            out.append(w)
            if len(out) >= MAX_WORDS:
                break
        return out

    def near_words(self, entry: str, word: str, exclude: list) -> list:
        """意味が近い語を返します。見出し語を含む複合語(coffee に対する iced coffee など)は、後ろに4語まで置きます。

        引数: entry は WordNet の見出し語、word は小文字の見出し語、exclude は類義語です。
        戻り値: 単語のリストです。
        """
        found = [w for w in self.by_similarity(self.wordnet.related(entry), word, 0.12) if w not in exclude]
        single = [w for w in found if word not in w.split(" ")]
        compound = [] if word in GENDER_WORDS or word in self.sensitive else [w for w in found if word in w.split(" ")]
        return self.clean(self.clean(single, word, MAX_WORDS - 4) + self.clean(compound, word, 4), word)

    def meanings(self, entry: str) -> list:
        """意味を最大3件返します。引数: entry は WordNet の見出し語です。戻り値: [品詞, 英語の説明, 日本語] のリストです。"""
        senses = self.wordnet.senses(entry, 3)
        out = []
        for sense in senses[:3]:
            synset = self.wordnet.synsets[sense["synset"]]
            pos = {"s": "a"}.get(synset["partOfSpeech"], synset["partOfSpeech"])
            out.append([pos, synset["definition"][0], self.japanese.lookup(synset)])
        return out

    def build(self, out: pathlib.Path) -> dict:
        """すべての見出し語の辞書を書き出します。引数: out は書き出し先です。戻り値: 収録数です。"""
        words = defaultdict(dict)
        assoc = defaultdict(dict)
        count = Counter()
        entries = sorted(self.wordnet.entries, key=lambda w: (w.lower(), w != w.lower()))
        seen = set()
        for entry in entries:
            word = entry.lower()
            if word in seen or not WORD_PATTERN.match(word) or self.vectors.rank_of(word) >= 60000:
                continue
            if entry != word and " " in word:
                continue
            seen.add(word)
            syn = self.clean(self.by_similarity(self.wordnet.synonyms(entry), word, 0.05), word)
            ant = self.clean(self.wordnet.antonyms(entry), word, 6)
            near = self.near_words(entry, word, syn)
            words[bucket_of(word, WORD_FILES)][word] = [self.meanings(entry), syn, ant, near]
            linked = []
            if " " not in word and self.vectors.rank_of(word) < 40000 and word not in FUNCTION_WORDS:
                linked = self.association(word, set(syn) | set(ant))
            if len(linked) >= 3:
                assoc[bucket_of(word, ASSOC_FILES)][word] = linked
            count.update(words=1, trg=len(linked) >= 3, syn=bool(syn), ant=bool(ant), ml=bool(near), ja=any(m[2] for m in words[bucket_of(word, WORD_FILES)][word][0]))
        forms = {f: w for f, w in sorted(self.wordnet.irregular_forms().items()) if f not in seen and w in seen}
        shutil.rmtree(out, ignore_errors=True)
        for name, groups in (("words", words), ("assoc", assoc)):
            (out / name).mkdir(parents=True)
            for number, group in sorted(groups.items()):
                self.write(out / name / f"{number:02d}.json", group)
        self.write(out / "forms.json", forms)
        meta = {"wordFiles": WORD_FILES, "assocFiles": ASSOC_FILES, "count": {k: int(v) for k, v in count.items()}, "forms": len(forms)}
        self.write(out / "meta.json", meta)
        return meta

    @staticmethod
    def write(path: pathlib.Path, data: dict) -> None:
        """空白を詰めた JSON を書き出します。引数: path は書き出し先、data は内容です。戻り値はありません。"""
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")


def main() -> None:
    """引数を読み、辞書を作って収録数を表示します。"""
    parser = argparse.ArgumentParser(description="英単語の辞書データを作ります。")
    parser.add_argument("--src", type=pathlib.Path, required=True, help="資料のフォルダ")
    parser.add_argument("--out", type=pathlib.Path, required=True, help="書き出し先")
    args = parser.parse_args()
    print(json.dumps(DictionaryBuilder(args.src).build(args.out), ensure_ascii=False))


if __name__ == "__main__":
    main()
