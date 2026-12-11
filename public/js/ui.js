// 渲染层：队列卡片、历史列表、提示条

import { formatBytes, percentText } from './util.js';

const ERR_KEY = {
  heic: 'err.heic',
  decode: 'err.decode',
  tooLarge: 'err.tooLarge',
  tiffCompression: 'err.tiffCompression',
  encode: 'err.encode',
  limitUnreachable: 'err.limitUnreachable',
  fileTooBig: 'err.fileTooBig',
  unsupportedType: 'err.unsupportedType'
};

export function esc(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (ch) => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}

export function errorText(t, item) {
  const key = ERR_KEY[item.error] || 'err.decode';
  return t(key, { w: item.errorW || item.width || 0, h: item.errorH || item.height || 0 });
}

function resultKeyOf(result) {
  if (!result.dimsLabel) return 'card.result';
  return result.cappedTo ? 'card.result.icoCapped' : 'card.result.ico';
}

export function renderCard(item, ctx) {
  const { t } = ctx;
  const classes = ['card'];
  if (item.status === 'working') classes.push('is-working', 'spinning');
  if (item.status === 'error') classes.push('is-error');
  if (item.status === 'done') classes.push('is-done');

  const formatLabel = item.status === 'done' && item.result
    ? item.result.format.toUpperCase()
    : (ctx.format || '').toUpperCase();

  const meta = [
    (item.ext || '').toUpperCase(),
    item.width && item.height ? `${item.width}×${item.height}` : '',
    formatBytes(item.size)
  ].filter(Boolean).join(' · ');

  let status = '';
  let side = `<button class="btn btn-sm btn-icon" data-act="remove" title="${esc(t('queue.remove'))}">✕</button>`;

  if (item.status === 'working') {
    status = `<span class="badge brand">${esc(formatLabel)}</span><span class="status-text">${esc(t('status.working'))}</span>`;
  } else if (item.status === 'done' && item.result) {
    const result = item.result;
    status = `<span class="badge brand">${esc(result.format.toUpperCase())}</span>` +
      `<span class="status-text ok">${esc(t(resultKeyOf(result), {
        format: result.format.toUpperCase(),
        w: result.width,
        h: result.height,
        sizes: result.dimsLabel || '',
        px: result.cappedTo || 0,
        size: formatBytes(result.bytes)
      }))}</span>`;
    if (item.size > 0) {
      const smaller = result.bytes <= item.size;
      status += `<span class="badge ${smaller ? '' : 'muted'}">${esc(t(smaller ? 'card.saved' : 'card.grew', {
        percent: percentText(item.size, result.bytes)
      }))}</span>`;
    }
    side = `<button class="btn btn-sm btn-primary" data-act="download">${esc(t('card.download'))}</button>` + side;
  } else if (item.status === 'error') {
    status = `<span class="badge err">${esc(t('status.error'))}</span>` +
      `<span class="status-text bad">${esc(errorText(t, item))}</span>`;
    side = `<button class="btn btn-sm" data-act="retry">${esc(t('card.retry'))}</button>` + side;
  } else {
    status = `<span class="badge muted">${esc(formatLabel)}</span><span class="status-text">${esc(t('status.waiting'))}</span>`;
  }

  return `<article class="${classes.join(' ')}" data-id="${esc(item.id)}">
  <img class="thumb checker" src="${esc(item.thumb)}" alt="">
  <div class="card-main">
    <div class="card-name" title="${esc(item.name)}">${esc(item.name)}</div>
    <div class="card-meta">${esc(meta)}</div>
    <div class="card-status">${status}</div>
    <div class="progress"><div class="progress-bar"></div></div>
  </div>
  <div class="card-side">${side}</div>
</article>`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  return sameDay ? time : `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${time}`;
}

export function renderHistory(items, ctx) {
  const { t } = ctx;
  if (!items.length) {
    return `<div class="empty"><p>${esc(t('history.empty'))}</p></div>`;
  }
  return items.map((entry) => {
    const change = `${(entry.srcFormat || '?').toUpperCase()} → ${(entry.dstFormat || '?').toUpperCase()}`;
    const size = entry.dstBytes ? formatBytes(entry.dstBytes) : '—';
    const name = entry.ok ? entry.srcName : `${entry.srcName}（${t('history.failed')}）`;
    return `<div class="history-item ${entry.ok ? '' : 'is-failed'}">
  <div class="history-name" title="${esc(entry.srcName)}">${esc(name)}</div>
  <div class="history-meta">${esc(formatTime(entry.createdAt))} · ${esc(change)} · ${esc(size)}</div>
</div>`;
  }).join('');
}

let toastTimer = 0;
export function toast(message, isError = false) {
  const wrap = document.getElementById('toasts');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' err' : '');
  el.textContent = message;
  wrap.appendChild(el);
  clearTimeout(toastTimer);
  setTimeout(() => {
    el.style.transition = 'opacity .2s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 2400);
}
