/**
 * server.js
 * テスト用に site/ を配信する、小さなサーバーです。止めると、ネットワークが切れた状態を再現できます。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'site');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

/** テスト用のサーバーを管理するクラスです。 */
class StaticServer {
  /** 空のサーバーを用意します。start を呼ぶまでは動きません。 */
  constructor() {
    this.sockets = new Set();
    this.port = 0;
  }

  /**
   * 配信を始めます。
   * @returns {Promise<string>} サイトの URL です。
   */
  async start() {
    this.server = http.createServer((req, res) => {
      const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = path.join(ROOT, name.endsWith('/') ? `${name}index.html` : name);
      if (!file.startsWith(ROOT) || !fs.existsSync(file)) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    return `http://localhost:${this.port}/`;
  }

  /**
   * 配信を止めます。つながっている通信も切ります。
   * @returns {Promise<void>} 止まると解決します。
   */
  async stop() {
    for (const socket of this.sockets) socket.destroy();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

module.exports = { StaticServer };
