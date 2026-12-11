'use strict';

// 设置与转换历史接口。转换本身在前端完成，这里不碰图片数据。

const { getSettings, setSettings, addHistory, listHistory, clearHistory } = require('./db');

const MAX_BODY = 256 * 1024;

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

async function handle(req, res, url, method, meta) {
  const pathname = url.pathname;

  if (pathname === '/api/meta' && (method === 'GET' || method === 'HEAD')) {
    sendJson(res, 200, {
      ok: true,
      app: 'img-exchange',
      platformLang: meta.platformLang,
      settings: getSettings(),
      limits: { maxFiles: 300, maxFileBytes: 300 * 1024 * 1024 }
    });
    return true;
  }

  if (pathname === '/api/settings') {
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, settings: getSettings() });
      return true;
    }
    if (method === 'PUT' || method === 'POST') {
      try {
        const patch = await readJson(req);
        sendJson(res, 200, { ok: true, settings: setSettings(patch) });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return true;
    }
    sendJson(res, 405, { ok: false, error: 'method not allowed' });
    return true;
  }

  if (pathname === '/api/history') {
    if (method === 'GET') {
      const limit = url.searchParams.get('limit');
      sendJson(res, 200, { ok: true, items: listHistory(limit) });
      return true;
    }
    if (method === 'POST') {
      try {
        const body = await readJson(req);
        const id = addHistory(body || {});
        sendJson(res, 200, { ok: true, id });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return true;
    }
    if (method === 'DELETE') {
      sendJson(res, 200, { ok: true, removed: clearHistory() });
      return true;
    }
    sendJson(res, 405, { ok: false, error: 'method not allowed' });
    return true;
  }

  return false;
}

module.exports = { handle, sendJson };
