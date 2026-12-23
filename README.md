# つなげる英単語 Word Mind Map

知っている英単語から、関連する語をつなげて広げる、英単語のマインドマップです。ブラウザだけで動き、登録は要りません。

**使う: <https://c0c25027.github.io/english-word-mindmap/>**

![ocean から wave、coral、sea などがつながったマップと、選んだ単語の意味、候補の一覧](site/ogp.png)

## できること

- 単語を置くと、連想・類義語・対義語・意味が近い語の候補が出ます。押すと、線でつながります。
- 日本語と英語の意味が出ます。発音も聞けます。
- 音声でも入力できます。音声を使わなくても、すべての機能を使えます。
- マップはブラウザの中に自動で保存します。ファイルに保存して、ほかの端末で読み込むこともできます。
- 一度開いて辞書の保存が終わると、ネットワークがなくても使えます。

## 通信とプライバシー

- 辞書はサイトに同梱しています。入力した単語を、外部の辞書サービスに送りません。
- 音声入力は、ブラウザの音声認識を使います。ブラウザによっては、声が外部の認識サービスに送られます(参考: [MDN](https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API))。
- サイトは GitHub Pages で配信しています。

## 収録している語

| 種類 | 語数 |
|---|---|
| 見出し語 | 50,704 |
| 連想がある語 | 18,091 |
| 類義語がある語 | 26,069 |
| 対義語がある語 | 5,806 |
| 意味が近い語がある語 | 41,122 |
| 日本語の意味がある語 | 34,099 |

語を絞った基準は、次のとおりです。順位は、GloVe(6B)に並んでいる順(よく使う順)です。

- 見出し語: Open English WordNet 2026 にあり、順位が 60,000 より上の語。2語までの句を含みます(句は、珍しい方の語の順位を使います)。
- 類義語・対義語・意味が近い語の候補: 順位が 40,000 より上の語。
- 連想の見出し語: 順位が 40,000 より上の1語。連想の候補: 順位が 20,000 より上の1語。

## 知っておいてほしいこと

- 日本語の意味は目安です。英語の説明とずれることがあります。正確な意味や使い方は、辞書で確かめてください。
- 連想の一部は、同じような文章に出やすい語を機械で集めたものです。不自然な語が混ざることがあります。
- 国籍・宗教・性的指向・政治的立場などを表す語には、連想を出しません。元の文章の偏りが、そのまま出るおそれがあるためです。

## 手元で動かす

```bash
python3 -m http.server 8080 --directory site
```

<http://localhost:8080/> を開きます。`site/index.html` を直接開くと、ブラウザの制限で辞書を読み込めません。

### テスト

Node.js と Python 3 が必要です。

```bash
npm ci
npx playwright install --with-deps chromium firefox webkit
npm test
```

### 辞書を作り直す

資料の入手先は [DATA_LICENSES.md](DATA_LICENSES.md) にあります。

```bash
pip install numpy
python3 tools/build_data.py --src 資料のフォルダ --out site/data
python3 tools/update_version.py
```

`site/` の中身を変えたら、`tools/update_version.py` を必ず実行してください。利用者のブラウザが、新しいファイルに切り替わります。

## 構成

| 場所 | 役割 |
|---|---|
| `site/` | 公開するファイル。ライブラリもビルドも使いません |
| `site/js/related-words.js` | 同梱の辞書から、意味と候補を引きます |
| `site/js/model.js`、`layout.js`、`view.js` | マップのデータ、配置、表示 |
| `site/js/storage.js`、`offline.js`、`site/sw.js` | 保存と、オフラインでの利用 |
| `site/js/speech.js`、`app.js` | 音声と、画面全体の制御 |
| `tools/` | 辞書を作る処理と、公開前の点検 |
| `tests/` | Chromium・Firefox・WebKit での操作のテスト |

## ライセンス

- プログラム: [MIT](LICENSE)
- 辞書データ: 元の資料ごとに異なります。[DATA_LICENSES.md](DATA_LICENSES.md) を見てください。
