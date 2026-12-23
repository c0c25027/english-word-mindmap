# 辞書データのライセンスと出典

プログラムと辞書データは、ライセンスが別です。`LICENSE`(MIT)は、`site/data/` と `site/licenses/` を除くファイルに適用します。

## 同梱しているデータ

| ファイル | 内容 | ライセンス |
|---|---|---|
| `site/data/words/`、`site/data/forms.json` | 意味、類義語、対義語、意味が近い語、活用形 | CC BY 4.0。日本語の部分には、日本語 WordNet のライセンスも適用されます |
| `site/data/assoc/` | 連想語 | CC BY-SA 4.0 |

`site/data/assoc/` を変更して配るときは、同じ CC BY-SA 4.0 で公開してください。

## 元の資料

### Open English WordNet 2026

- 作成: The Open English WordNet Team
- 入手先: <https://en-word.net/downloads>(`english-wordnet-2026-json.zip`)
- ライセンス: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)([全文](site/licenses/open-english-wordnet.md))
- Princeton WordNet をもとに作られています。WordNet 3.1 Copyright 2011 by Princeton University. All rights reserved.([全文](site/licenses/princeton-wordnet.txt))

### 日本語 WordNet

- Japanese WordNet, Copyright 2009, 2010 NICT([全文](site/licenses/japanese-wordnet.txt))
- 入手先: [Open Multilingual Wordnet のデータ](https://github.com/omwn/omw-data/tree/main/wns/jpn)
- 語義の対応づけに、[Collaborative Interlingual Index](https://github.com/globalwordnet/cili)(CC BY 4.0)の `ili-map-pwn30.tab` を使いました。

### ConceptNet 5.7

- This work includes data from ConceptNet 5, which was compiled by the Commonsense Computing Initiative. ConceptNet 5 is freely available under the Creative Commons Attribution-ShareAlike license (CC BY-SA 4.0) from <https://conceptnet.io>.([全文](site/licenses/cc-by-sa-4.0.txt))
- 入手先: <https://github.com/commonsense/conceptnet5/wiki/Downloads>
- 使ったのは、英語どうしの関係のうち、データに `cc:by/4.0` の印が付いた分だけです(Open Mind Common Sense、Verbosity、WordNet に由来します)。全体の条件に合わせ、作ったデータは CC BY-SA 4.0 で公開します。

### GloVe

- Jeffrey Pennington, Richard Socher, and Christopher D. Manning. 2014. GloVe: Global Vectors for Word Representation.
- 入手先: <https://nlp.stanford.edu/projects/glove/>(`glove.6B`、300次元)
- ライセンス: [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/)
- ベクトルそのものは同梱していません。近い語の一覧と、並び順だけに使いました。

## 元のデータから変えたこと

- 語を、よく使うものに絞りました(基準は README にあります)。
- 類義語と意味が近い語を、単語ベクトルで見出し語に近い順に並べ替えました。
- 意味を、品詞ごとの番号が小さいものから最大3件に絞りました。日本語は、最大3語に絞りました。
- 連想は、ConceptNet の関係(最大6語)に、単語ベクトルの近い語を足して作りました。
- 差別語や性的な語などを、候補から除きました(`tools/blocked_words.txt`)。
