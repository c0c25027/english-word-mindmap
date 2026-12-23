/**
 * app.test.js
 * 3つのブラウザで、最初から最後までの操作を確かめます。
 * 実行: npm test（1つだけ試すとき: BROWSERS=chromium npm test）
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const playwright = require('playwright');
const { StaticServer } = require('./server');

const SIZES = [[320, 568], [390, 760], [768, 1024], [844, 390], [1280, 720]];
const OUT = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'word-mindmap-'));

/** 音声認識の代わりになる部品を、ページに入れます。window.__say で、聞き取った結果を渡せます。 */
function installFakeSpeech() {
  class FakeRecognition {
    constructor() { window.__recognition = this; }
    start() { setTimeout(() => this.onstart(), 5); }
    stop() { setTimeout(() => this.onend(), 5); }
  }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
  window.__say = (list) => {
    const result = list.map((transcript) => ({ transcript }));
    result.isFinal = true;
    window.__recognition.onresult({ resultIndex: 0, results: [result] });
    window.__recognition.onend();
  };
}

/** 1つのブラウザで、すべての確認を行うクラスです。 */
class AppTest {
  /**
   * @param {string} name ブラウザの名前です。
   * @param {import('playwright').Browser} browser 起動済みのブラウザです。
   * @param {StaticServer} server テスト用のサーバーです。
   * @param {string} url サイトの URL です。
   */
  constructor(name, browser, server, url) {
    Object.assign(this, { name, browser, server, url });
    this.errors = [];
    this.external = [];
  }

  /**
   * 新しいページを開きます。エラーと、外部への通信を記録します。
   * @param {object} [options] ブラウザの設定です。
   * @param {Function} [script] ページより先に動かす関数です。
   * @returns {Promise<import('playwright').Page>} 開いたページです。
   */
  async open(options = {}, script = null) {
    const context = await this.browser.newContext({ viewport: { width: 1280, height: 720 }, ...options });
    if (script) await context.addInitScript(script);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => this.errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !this.capturing && this.errors.push(m.text()));
    page.on('request', (r) => !/^(http:\/\/localhost|data:|blob:)/.test(r.url()) && this.external.push(r.url()));
    await page.goto(this.url);
    return page;
  }

  /**
   * 画面を撮ります。WebKit では、撮影の道具が入れるスタイルが CSP に止められてエラーが出ます。
   * サイトのエラーではないため、撮影のあいだだけ記録を止めます。
   * @param {import('playwright').Page} page 対象のページです。
   * @param {string} label ファイル名に使う文字です。
   */
  async shot(page, label) {
    this.capturing = true;
    await page.screenshot({ path: path.join(OUT, `${this.name}_${label}.png`) });
    await page.waitForTimeout(200);
    this.capturing = false;
  }

  /**
   * 入力欄から単語を追加します。
   * @param {import('playwright').Page} page 対象のページです。
   * @param {string} text 入力する文字です。
   */
  async add(page, text) {
    await page.fill('#word-input', text);
    await page.press('#word-input', 'Enter');
  }

  /**
   * 候補の語が出るまで待って、一覧を返します。
   * @param {import('playwright').Page} page 対象のページです。
   * @returns {Promise<string[]>} 候補の語です。
   */
  async chips(page) {
    await page.waitForSelector('#suggestions .chip');
    return page.$$eval('#suggestions .chip', (els) => els.map((e) => e.dataset.word));
  }

  /** マウスでの操作、候補、声、削除、再読込を確かめます。 */
  async mouse() {
    const page = await this.open({}, installFakeSpeech);
    await page.click('[data-sample="ocean"]');
    const words = await this.chips(page);
    assert.ok(words.includes('fish') && words.includes('wave'), words.join());
    assert.match(await page.textContent('#sel-defs'), /海/);
    await page.click('.chip[data-word="fish"]');
    assert.equal(await page.isDisabled('.chip[data-word="fish"]'), true);
    await page.click('[data-rel="syn"]');
    await page.waitForSelector('.chip[data-word="sea"]');
    await page.click('#add-all-btn');
    // 声: 初めてのときは説明が出て、了承すると始まります。
    await page.click('#mic-btn');
    assert.match(await page.textContent('#voice-dialog'), /外部の認識サービス/);
    await page.click('#voice-cancel');
    assert.equal(await page.getAttribute('#mic-btn', 'aria-pressed'), 'false');
    await page.click('#mic-btn');
    await page.click('#voice-ok');
    await page.waitForSelector('#mic-btn[aria-pressed="true"]');
    await page.evaluate(() => window.__say(['wave']));
    await page.click('#mic-btn');
    await page.waitForSelector('#mic-btn[aria-pressed="true"]');
    await page.evaluate(() => window.__say(['Beach.']));
    const data = await page.evaluate(() => window.wordMindMap.model.toJSON());
    const relation = Object.fromEntries(data.edges.map((e) => [data.nodes.find((n) => n.id === e.target).word, e.relation]));
    assert.deepEqual(relation, { fish: 'trg', sea: 'syn', wave: 'trg', beach: 'manual' });
    // マップの単語を押すと選べて、Delete で消せます。
    await page.waitForTimeout(2500);
    await page.click('.node[data-word="fish"]');
    assert.equal(await page.textContent('#sel-word'), 'fish');
    await page.keyboard.press('Delete');
    assert.equal(await page.locator('.node').count(), 4);
    // 単語をドラッグすると動きます。背景のドラッグでは、表示が動きます。
    const before = await page.locator('.node[data-word="sea"]').boundingBox();
    await page.mouse.move(before.x + 20, before.y + 12);
    await page.mouse.down();
    await page.mouse.move(before.x + 120, before.y + 60, { steps: 5 });
    await page.mouse.up();
    const after = await page.locator('.node[data-word="sea"]').boundingBox();
    assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 30, 'ドラッグで動きません');
    await page.waitForTimeout(900);
    await page.reload();
    await page.waitForSelector('.node');
    assert.equal(await page.locator('.node').count(), 4);
    await page.context().close();
  }

  /** 活用形、収録のない語、集団を表す語、辞書の引き方を確かめます。 */
  async words() {
    const page = await this.open();
    await this.add(page, 'children');
    assert.ok((await this.chips(page)).length >= 3);
    assert.match(await page.textContent('#sel-defs'), /元の形「child」/);
    const lookup = (word, rel) => page.evaluate(([w, r]) => window.wordMindMap.service.getRelated(w, r), [word, rel]);
    assert.equal((await lookup('studies', 'trg')).base, 'study');
    assert.equal((await lookup('stopped', 'syn')).base !== null, true);
    assert.equal((await lookup('zzzqx', 'trg')).base, null);
    assert.equal((await lookup('constructor', 'trg')).words.includes('constructor'), false);
    assert.deepEqual((await lookup('muslim', 'trg')).words, []);
    assert.ok((await lookup('smartphone', 'trg')).words.length >= 5);
    await page.click('.map-area', { position: { x: 10, y: 10 } });
    assert.equal(await page.isVisible('#panel-empty'), true);
    await this.add(page, 'zzzqx');
    await page.waitForFunction(() => /辞書にありません/.test(document.querySelector('#sel-defs').textContent));
    await this.add(page, '日本語');
    assert.match(await page.textContent('#toast'), /英字/);
    await page.context().close();
  }

  /** 前の版の保存データと、書き出し・読み込みを確かめます。 */
  async storage() {
    const old = { version: 1, nodes: [{ id: 1, word: 'cold', x: 0, y: 0 }, { id: 2, word: 'hot', x: 90, y: 10 }, { id: 5, word: 'ice cream', x: -80, y: 40 }], edges: [{ source: 1, target: 2, relation: 'ant' }, { source: 1, target: 5, relation: 'ml' }] };
    const context = await this.browser.newContext({ acceptDownloads: true });
    await context.addInitScript((data) => {
      if (!localStorage.getItem('word-mindmap:v1')) localStorage.setItem('word-mindmap:v1', JSON.stringify(data));
    }, old);
    const page = await context.newPage();
    page.on('pageerror', (e) => this.errors.push(e.message));
    await page.goto(this.url);
    await page.waitForSelector('.node');
    assert.equal(await page.locator('.node').count(), 3);
    await page.click('#menu summary');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-btn')]);
    const file = path.join(OUT, `${this.name}.json`);
    await download.saveAs(file);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(saved.nodes.map((n) => n.word), ['cold', 'hot', 'ice cream']);
    assert.deepEqual(saved.edges.map((e) => e.relation), ['ant', 'ml']);
    page.on('dialog', (d) => d.accept());
    await page.click('#menu summary');
    await page.click('#clear-btn');
    assert.equal(await page.locator('.node').count(), 0);
    await page.setInputFiles('#import-input', file);
    await page.waitForSelector('.node');
    assert.equal(await page.locator('.node').count(), 3);
    fs.writeFileSync(file, '{oops');
    await page.setInputFiles('#import-input', file);
    await page.waitForSelector('#toast[data-kind="error"]');
    fs.writeFileSync(file, JSON.stringify({ nodes: [{ id: 1, word: '<img src=x onerror=alert(1)>' }], edges: [] }));
    await page.setInputFiles('#import-input', file);
    await page.waitForFunction(() => document.querySelectorAll('.node').length === 1);
    assert.equal(await page.locator('.node img, #panel img').count(), 0);
    await context.close();
  }

  /** キーボードだけで、追加、候補、選択、削除、説明の開閉ができることを確かめます。 */
  async keyboard() {
    const page = await this.open();
    const key = this.name === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    /** 条件に合う要素に着くまで Tab を押します。 */
    const tabTo = async (selector) => {
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press(key);
        if (await page.evaluate((s) => document.activeElement.matches(s), selector)) return;
      }
      assert.fail(`Tab で届きません: ${selector}`);
    };
    await tabTo('#word-input');
    await page.keyboard.type('coffee');
    await page.keyboard.press('Enter');
    await this.chips(page);
    await tabTo('.chip[data-word="tea"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.node[data-word="tea"]');
    await page.focus('#word-input');
    await tabTo('.node[data-word="tea"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.textContent('#sel-word'), 'tea');
    await page.keyboard.press('Delete');
    assert.equal(await page.locator('.node').count(), 1);
    await page.focus('#word-input');
    await tabTo('#menu summary');
    await page.keyboard.press('Enter');
    await tabTo('#help-btn');
    await page.keyboard.press('Enter');
    assert.equal(await page.isVisible('#help-dialog'), true);
    assert.match(await page.textContent('#help-dialog'), /CC BY-SA 4\.0/);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#help-dialog'), false);
    await page.context().close();
  }

  /** 指での操作（Firefox は指の再現に対応していないため、省きます）を確かめます。 */
  async touch() {
    if (this.name === 'firefox') return;
    const page = await this.open({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
    await page.tap('[data-sample="travel"]');
    await this.chips(page);
    await page.tap('#add-all-btn');
    await page.waitForTimeout(3000);
    await page.locator('.node[data-word="visa"]').tap();
    assert.equal(await page.textContent('#sel-word'), 'visa');
    const scale = () => page.evaluate(() => window.wordMindMap.view.transform.k);
    const start = await scale();
    await page.evaluate(() => {
      const svg = document.getElementById('map');
      svg.setPointerCapture = () => {};
      const r = svg.getBoundingClientRect();
      const send = (type, id, x) => svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', button: 0, clientX: r.left + x, clientY: r.top + 6, bubbles: true }));
      send('pointerdown', 11, 100); send('pointerdown', 12, 160);
      send('pointermove', 12, 220);
      send('pointerup', 11, 100); send('pointerup', 12, 220);
    });
    assert.ok((await scale()) > start * 1.5, '2本の指で拡大できません');
    await page.context().close();
  }

  /** 5つの大きさで、はみ出し、押す部分の大きさ、単語の重なりを確かめ、画面を撮ります。 */
  async sizes() {
    for (const [width, height] of SIZES) {
      const page = await this.open({ viewport: { width, height } });
      await this.shot(page, `${width}_0`);
      await this.add(page, 'environment');
      await this.chips(page);
      await page.click('#add-all-btn');
      await page.waitForTimeout(6500);
      const found = await page.evaluate(() => {
        const area = document.querySelector('.map-area').getBoundingClientRect();
        const outside = [...document.querySelectorAll('.node rect')].filter((e) => {
          const b = e.getBoundingClientRect();
          return b.left < area.left - 1 || b.right > area.right + 1 || b.top < area.top - 1 || b.bottom > area.bottom + 1;
        }).length;
        const boxes = [...document.querySelectorAll('.node rect')].map((e) => e.getBoundingClientRect());
        const hidden = boxes.filter((p, i) => boxes.some((q, j) => i < j && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2)).length;
        const foot = document.querySelector('.zoom').getBoundingClientRect();
        const covered = boxes.filter((b) => b.bottom > foot.top + 1 && b.right > foot.left + 1 && b.top < foot.bottom).length;
        const small = [...document.querySelectorAll('button, summary')].filter((e) => e.offsetHeight && e.offsetHeight < 24).length;
        return { over: document.documentElement.scrollWidth - innerWidth, outside, hidden, covered, small, map: Math.round(area.height) };
      });
      console.log(`  ${this.name} ${width}x${height}`, JSON.stringify(found));
      assert.ok(found.over <= 0 && found.outside === 0 && found.hidden === 0 && found.covered === 0 && found.small === 0, JSON.stringify(found));
      await this.shot(page, `${width}_1`);
      await page.context().close();
    }
  }

  /** 音声認識がないブラウザでも使えることを確かめます。 */
  async withoutSpeech() {
    const page = await this.open({}, () => {
      window.SpeechRecognition = undefined;
      window.webkitSpeechRecognition = undefined;
    });
    assert.equal(await page.isDisabled('#mic-btn'), true);
    await this.add(page, 'music, guitar');
    assert.equal(await page.locator('.node').count(), 2);
    await page.context().close();
  }

  /** 一度開いたあとにサーバーを止めても、再読込と、初めて引く語が使えることを確かめます。 */
  async offline() {
    const page = await this.open();
    await page.waitForFunction(() => /保存しました/.test(document.getElementById('offline-note').textContent), null, { timeout: 60000 });
    await this.server.stop();
    try {
      await page.reload();
      await this.add(page, 'mountain');
      assert.ok((await this.chips(page)).length >= 5);
      assert.match(await page.textContent('#sel-defs'), /山/);
    } finally {
      await this.server.start();
    }
    await page.context().close();
  }

  /** すべての確認を順に行います。 */
  async run() {
    for (const step of ['mouse', 'words', 'storage', 'keyboard', 'touch', 'withoutSpeech', 'sizes', 'offline']) {
      await this[step]();
      console.log(`ok ${this.name}: ${step}`);
    }
    assert.deepEqual(this.errors, []);
    assert.deepEqual(this.external, [], '外部への通信があります');
  }
}

/** 指定されたブラウザを順に起動して、確認します。 */
async function main() {
  const names = (process.env.BROWSERS || 'chromium,firefox,webkit').split(',');
  const server = new StaticServer();
  const url = await server.start();
  for (const name of names) {
    const browser = await playwright[name].launch();
    try {
      await new AppTest(name, browser, server, url).run();
    } finally {
      await browser.close();
    }
  }
  await server.stop();
  console.log('すべて成功しました。');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
