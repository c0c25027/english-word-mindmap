/**
 * related-words.js
 * 同梱した辞書データ（data/）から、関連語と意味を引くサービス層です。
 * 外部のサーバーには接続しません。単語ごとに決まった1ファイルだけを、必要になったときに読み込みます。
 */
class RelatedWordService {
  /**
   * @param {object} [options]
   * @param {string} [options.base] 辞書データのフォルダです。
   * @param {number} [options.wordFiles] words/ の分割数です（tools/build_data.py の WORD_FILES と同じ値にします）。
   * @param {number} [options.assocFiles] assoc/ の分割数です（tools/build_data.py の ASSOC_FILES と同じ値にします）。
   * @param {Function} [options.fetchFn] fetch 互換の関数です（テスト時の差し替え用）。
   */
  constructor(options = {}) {
    this.base = options.base || 'data/';
    this.wordFiles = options.wordFiles || 64;
    this.assocFiles = options.assocFiles || 32;
    this.fetchFn = options.fetchFn || ((...args) => window.fetch(...args));
    /** @type {Map<string, Promise<object>>} 読み込んだファイルの控えです。 */
    this.files = new Map();
  }

  /**
   * 単語が入っているファイルの番号を返します。
   * tools/build_data.py の bucket_of と同じ計算です。片方だけを変えないでください。
   * @param {string} word 正規化済みの単語です。
   * @param {number} count ファイルの数です。
   * @returns {number} 0 以上 count 未満の番号です。
   */
  static bucketOf(word, count) {
    let value = 0;
    for (const char of word) value = (value * 31 + char.codePointAt(0)) % 1000003;
    return value % count;
  }

  /**
   * 辞書のファイルを1つ読み込みます。同じファイルは1回だけ読み込みます。
   * @param {string} path data/ からの相対パスです。
   * @returns {Promise<object>} ファイルの内容です。
   * @throws {Error} 読み込めない場合です。次に呼ばれたときは、もう一度読み込みます。
   */
  loadFile(path) {
    if (!this.files.has(path)) {
      const promise = (async () => {
        const res = await this.fetchFn(this.base + path);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })();
      promise.catch(() => this.files.delete(path));
      this.files.set(path, promise);
    }
    return this.files.get(path);
  }

  /**
   * 分割されたファイルから、1語分の値を取り出します。
   * @param {'words'|'assoc'} kind データの種類です。
   * @param {string} word 正規化済みの単語です。
   * @returns {Promise<any|null>} 値です。収録がなければ null です。
   */
  async read(kind, word) {
    const count = kind === 'words' ? this.wordFiles : this.assocFiles;
    const number = String(RelatedWordService.bucketOf(word, count)).padStart(2, '0');
    const table = await this.loadFile(`${kind}/${number}.json`);
    return Object.hasOwn(table, word) ? table[word] : null;
  }

  /**
   * 規則的な活用形から、原形の候補を作ります（studies → study など）。
   * @param {string} word 正規化済みの単語です。
   * @returns {string[]} 原形の候補です。正しいとは限らないため、辞書にあるかを必ず確かめます。
   */
  static baseCandidates(word) {
    const out = [];
    const rules = [
      ['ies', ['y']], ['ied', ['y']], ['iest', ['y']], ['ier', ['y']], ['ing', ['', 'e']],
      ['ed', ['', 'e']], ['est', ['', 'e']], ['er', ['', 'e']], ['es', ['', 'e']], ["'s", ['']], ['s', ['']],
    ];
    for (const [suffix, endings] of rules) {
      if (!word.endsWith(suffix) || word.length - suffix.length < 2) continue;
      const stem = word.slice(0, -suffix.length);
      for (const ending of endings) out.push(stem + ending);
      // stopped → stop のように、重なった子音を1つに戻します。
      if (/([b-df-hj-np-tv-z])\1$/.test(stem)) out.push(stem.slice(0, -1));
    }
    return [...new Set(out)];
  }

  /**
   * 辞書に載っている形を探します。
   * @param {string} text 対象の単語です。
   * @returns {Promise<string|null>} 載っている形（そのままの形、または原形）です。なければ null です。
   */
  async resolve(text) {
    const word = MindMapModel.normalize(text);
    if (!word) return null;
    if (await this.read('words', word)) return word;
    const forms = await this.loadFile('forms.json');
    if (Object.hasOwn(forms, word)) return forms[word];
    for (const base of RelatedWordService.baseCandidates(word)) {
      if (await this.read('words', base)) return base;
    }
    return null;
  }

  /**
   * 指定した関連の種類の候補語を返します。
   * @param {string} text 対象の単語です。
   * @param {string} relation 関連の種類（trg・syn・ant・ml）です。
   * @returns {Promise<{words: string[], base: string|null}>} 候補語と、辞書で引いた形です。
   * @throws {Error} 辞書データを読み込めない場合です。
   */
  async getRelated(text, relation) {
    const word = MindMapModel.normalize(text);
    const base = await this.resolve(word);
    if (!base) return { words: [], base: null };
    let words = [];
    if (relation === 'trg') {
      words = (await this.read('assoc', base)) || [];
    } else {
      const entry = await this.read('words', base);
      words = entry[{ syn: 1, ant: 2, ml: 3 }[relation]] || [];
    }
    return { words: words.filter((w) => w !== word), base };
  }

  /**
   * 意味を返します。
   * @param {string} text 対象の単語です。
   * @returns {Promise<{base: string|null, meanings: {pos: string, en: string, ja: string}[]}>} 辞書で引いた形と、意味（最大3件）です。
   * @throws {Error} 辞書データを読み込めない場合です。
   */
  async getMeanings(text) {
    const base = await this.resolve(text);
    if (!base) return { base: null, meanings: [] };
    const [list] = await this.read('words', base);
    return { base, meanings: list.map(([pos, en, ja]) => ({ pos, en, ja })) };
  }
}
