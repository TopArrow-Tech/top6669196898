'use strict';

// 路径解析：应用根、数据目录。数据目录由平台注入，不写死。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');

function resolveDataDir() {
  const injected = (process.env.TOPARROW_DATA_DIR || '').trim();
  if (injected) return path.resolve(injected);
  // 只在本机开发、没有平台注入时才会走到这里
  const fallback = path.join(os.tmpdir(), 'img-exchange-dev-data');
  console.warn('[img-exchange] 未收到 TOPARROW_DATA_DIR，临时使用：' + fallback);
  return fallback;
}

const DATA_DIR = resolveDataDir();
const DB_FILE = path.join(DATA_DIR, 'img-exchange.sqlite');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = { APP_ROOT, DATA_DIR, DB_FILE, ensureDir };
