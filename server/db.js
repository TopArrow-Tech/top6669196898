'use strict';

// SQLite 访问层：库文件只落在 TOPARROW_DATA_DIR，首次启动建表。
// 只有两张表：设置、转换历史。转出的文件不进库（结果由浏览器下载）。

const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR, DB_FILE, ensureDir } = require('./paths');

ensureDir(DATA_DIR);

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    src_name   TEXT NOT NULL,
    src_format TEXT,
    dst_format TEXT,
    src_bytes  INTEGER,
    dst_bytes  INTEGER,
    width      INTEGER,
    height     INTEGER,
    ok         INTEGER NOT NULL DEFAULT 1,
    message    TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_history_created ON history(created_at DESC);
`);

const SETTING_KEYS = new Set(['lang', 'defaultFormat', 'defaultQuality', 'concurrency']);
const DEFAULTS = {
  lang: 'auto',
  defaultFormat: 'webp',
  defaultQuality: 90,
  concurrency: 2
};

function now() {
  return new Date().toISOString();
}

function getSettings() {
  const out = { ...DEFAULTS };
  const rows = db.prepare('SELECT key, value FROM settings').all();
  for (const row of rows) {
    if (!SETTING_KEYS.has(row.key)) continue;
    try {
      out[row.key] = JSON.parse(row.value);
    } catch {
      out[row.key] = row.value;
    }
  }
  out.lang = out.lang === 'zh' || out.lang === 'en' ? out.lang : 'auto';
  out.defaultQuality = Math.min(100, Math.max(1, Number(out.defaultQuality) || DEFAULTS.defaultQuality));
  out.concurrency = Math.min(4, Math.max(1, Number(out.concurrency) || DEFAULTS.concurrency));
  return out;
}

function setSettings(patch) {
  const stmt = db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  );
  db.exec('BEGIN');
  try {
    for (const [key, value] of Object.entries(patch || {})) {
      if (!SETTING_KEYS.has(key)) continue;
      stmt.run(key, JSON.stringify(value), now());
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getSettings();
}

function addHistory(entry) {
  const rec = {
    src_name: String(entry.srcName || '').slice(0, 300),
    src_format: String(entry.srcFormat || '').slice(0, 16),
    dst_format: String(entry.dstFormat || '').slice(0, 16),
    src_bytes: Math.max(0, Number(entry.srcBytes) || 0),
    dst_bytes: Math.max(0, Number(entry.dstBytes) || 0),
    width: Math.max(0, Number(entry.width) || 0),
    height: Math.max(0, Number(entry.height) || 0),
    ok: entry.ok === false ? 0 : 1,
    message: entry.message ? String(entry.message).slice(0, 300) : null
  };
  const info = db.prepare(
    `INSERT INTO history (created_at, src_name, src_format, dst_format, src_bytes, dst_bytes, width, height, ok, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(now(), rec.src_name, rec.src_format, rec.dst_format, rec.src_bytes, rec.dst_bytes,
    rec.width, rec.height, rec.ok, rec.message);
  return Number(info.lastInsertRowid);
}

function listHistory(limit) {
  const n = Math.min(200, Math.max(1, Number(limit) || 50));
  const rows = db.prepare(
    'SELECT id, created_at, src_name, src_format, dst_format, src_bytes, dst_bytes, width, height, ok, message ' +
    'FROM history ORDER BY id DESC LIMIT ?'
  ).all(n);
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    srcName: r.src_name,
    srcFormat: r.src_format,
    dstFormat: r.dst_format,
    srcBytes: r.src_bytes,
    dstBytes: r.dst_bytes,
    width: r.width,
    height: r.height,
    ok: !!r.ok,
    message: r.message
  }));
}

function clearHistory() {
  const info = db.prepare('DELETE FROM history').run();
  return Number(info.changes) || 0;
}

module.exports = { db, DB_FILE, DATA_DIR, getSettings, setSettings, addHistory, listHistory, clearHistory };
