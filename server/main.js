'use strict';

// 图片格式转换工具 · 服务入口（本机运行，只绑 127.0.0.1）
// 端口、语言、可写目录都由运行环境通过 TOPARROW_* 环境变量注入，代码里不写死。

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { APP_ROOT, DATA_DIR, DB_FILE } = require('./paths');
const api = require('./api');
const { sendFile, resolveIn } = require('./static');

const PUBLIC_DIR = path.join(APP_ROOT, 'public');
const LANG_DIR = path.join(APP_ROOT, 'lang');
const PORT = Number(process.env.TOPARROW_APP_PORT || 5190);
const HOST = '127.0.0.1';
const PLATFORM_LANG = (process.env.TOPARROW_LANG || '').toLowerCase() === 'en' ? 'en' : 'zh';

const LANG_FILE = /^[a-z]{2}\.json$/;

const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', `http://${req.headers.host || HOST}`).pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  const method = req.method || 'GET';

  // 平台健康检查
  if (pathname === '/__health') {
    api.sendJson(res, 200, {
      ok: true,
      app: 'img-exchange',
      dataDir: DATA_DIR,
      db: fs.existsSync(DB_FILE)
    });
    return;
  }

  if (pathname.startsWith('/api/')) {
    const url = new URL(req.url || '/', `http://${req.headers.host || HOST}`);
    try {
      const handled = await api.handle(req, res, url, method, { platformLang: PLATFORM_LANG });
      if (!handled) api.sendJson(res, 404, { ok: false, error: 'not found' });
    } catch (err) {
      console.error('[img-exchange] api error', err);
      if (!res.headersSent) api.sendJson(res, 500, { ok: false, error: 'internal error' });
      else res.end();
    }
    return;
  }

  // 应用图标放在应用根目录，打包与平台都取这一张
  if (pathname === '/icon.png' || pathname === '/favicon.ico') {
    sendFile(req, res, path.join(APP_ROOT, 'icon.png'));
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  // 语言包：只允许 lang/<两字母>.json
  if (pathname.startsWith('/lang/')) {
    const name = pathname.slice('/lang/'.length);
    if (!LANG_FILE.test(name)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    sendFile(req, res, path.join(LANG_DIR, name));
    return;
  }

  const file = resolveIn(PUBLIC_DIR, pathname === '/' ? '/index.html' : pathname);
  if (!file) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }
  sendFile(req, res, file);
});

server.on('error', (err) => {
  console.error('[img-exchange] server error: ' + err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[img-exchange] listening http://${HOST}:${PORT}`);
  console.log(`[img-exchange] data dir: ${DATA_DIR}`);
  console.log(`[img-exchange] platform lang: ${PLATFORM_LANG}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
