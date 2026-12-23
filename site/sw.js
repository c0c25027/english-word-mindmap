/**
 * sw.js
 * サイトのファイルと辞書をブラウザに保存し、ネットワークがなくても使えるようにします。
 * VERSION は tools/update_version.py が、サイトの中身から計算して書き換えます。手で直しません。
 */
const VERSION = 'b3d93b0c9c60';
const CACHE = `english-word-mindmap-${VERSION}`;
const SHELL = [
  './', 'icon.svg', 'css/style.css', 'js/model.js', 'js/related-words.js', 'js/speech.js',
  'js/layout.js', 'js/view.js', 'js/storage.js', 'js/offline.js', 'js/app.js', 'data/forms.json',
];

/**
 * 辞書のファイルの一覧を返します。
 * @returns {string[]} 相対パスの配列です。
 */
function dictionaryFiles() {
  const list = (kind, count) => Array.from({ length: count }, (_, i) => `data/${kind}/${String(i).padStart(2, '0')}.json`);
  return [...list('words', 64), ...list('assoc', 32)];
}

/**
 * まだ保存していない辞書を保存します。
 * @returns {Promise<void>} すべて保存すると解決します。
 * @throws {Error} 保存できなかった場合です。
 */
async function saveDictionary() {
  const cache = await caches.open(CACHE);
  for (const path of dictionaryFiles()) {
    if (!(await cache.match(path))) await cache.add(new Request(path, { cache: 'no-cache' }));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map((path) => new Request(path, { cache: 'no-cache' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 同じドメインのほかのサイトの保存分を消さないよう、このサイトの古い版だけを消します。
    for (const key of await caches.keys()) {
      if (key.startsWith('english-word-mindmap-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data !== 'save-dictionary') return;
  event.waitUntil(saveDictionary().then(
    () => event.source.postMessage('dictionary-ready'),
    () => event.source.postMessage('dictionary-failed'),
  ));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(event.request, { ignoreSearch: true });
    if (hit) return hit;
    if (event.request.mode === 'navigate') return (await cache.match('./')) || fetch(event.request);
    const res = await fetch(event.request);
    if (res.ok) await cache.put(event.request, res.clone());
    return res;
  })());
});
