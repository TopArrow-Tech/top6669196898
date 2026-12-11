// 应用主逻辑：状态、事件、批量转换、语言切换、历史

import { loadDict, makeT, applyStatic, detectLang } from './i18n.js';
import { fetchMeta, saveSettings, fetchHistory, postHistory, deleteHistory } from './store.js';
import {
  EXT_BY_FORMAT, FORMATS_WITH_ALPHA, FORMATS_WITH_QUALITY,
  baseName, clamp, debounce, formatBytes, uniqueName
} from './util.js';
import { inspectFile } from './queue.js';
import { convertFile } from './convert.js';
import { createZip } from './zip.js';
import { downloadBlob } from './download.js';
import { renderCard, renderHistory, toast } from './ui.js';

const DEFAULT_OPTS = {
  format: 'webp',
  quality: 90,
  lossless: false,
  targetKB: '',
  resizeMode: 'original',
  maxEdge: 1920,
  percent: 100,
  width: '',
  height: '',
  lockRatio: true,
  bgMode: 'keep',
  bgColor: '#ffffff',
  nameMode: 'keep',
  suffix: '',
  tiffCompress: 'deflate',
  icoSizes: [16, 32, 48, 256],
  icoFit: 'cover'
};

const state = {
  lang: 'zh',
  langSetting: 'auto',
  t: (key) => key,
  platformLang: 'zh',
  settings: { lang: 'auto', defaultFormat: 'webp', defaultQuality: 90, concurrency: 2 },
  limits: { maxFiles: 300, maxFileBytes: 300 * 1024 * 1024 },
  opts: { ...DEFAULT_OPTS, icoSizes: [...DEFAULT_OPTS.icoSizes] },
  items: [],
  converting: false
};

const dom = {};
const ids = {
  queue: 'queue', empty: 'empty', queueTitle: 'queue-title', queueMeta: 'queue-meta', toolbar: 'toolbar',
  btnConvert: 'btn-convert', btnZip: 'btn-zip', btnClear: 'btn-clear', btnPick: 'btn-pick',
  fileInput: 'file-input', dropzone: 'dropzone', selLang: 'sel-lang', btnHistory: 'btn-history',
  drawer: 'drawer', drawerBody: 'drawer-body', overlay: 'overlay', btnCloseHistory: 'btn-close-history',
  btnClearHistory: 'btn-clear-history', btnReset: 'btn-reset', segFormat: 'seg-format',
  fieldQuality: 'field-quality', fieldLimit: 'field-limit', rowLossless: 'row-lossless',
  rngQuality: 'rng-quality', qualityValue: 'quality-value', chkLossless: 'chk-lossless',
  inpLimit: 'inp-limit', segResize: 'seg-resize', rowMaxEdge: 'row-maxedge', rowPercent: 'row-percent',
  rowCustom: 'row-custom', inpMaxEdge: 'inp-maxedge', inpPercent: 'inp-percent', inpWidth: 'inp-width',
  inpHeight: 'inp-height', chkRatio: 'chk-ratio', segBg: 'seg-bg', rowBgCustom: 'row-bgcustom',
  inpBgColor: 'inp-bgcolor', fieldResize: 'field-resize', fieldIco: 'field-ico', rowIco: 'row-ico',
  segIcoFit: 'seg-icofit', fieldTiff: 'field-tiff',
  segTiff: 'seg-tiff', segName: 'seg-name', rowSuffix: 'row-suffix', inpSuffix: 'inp-suffix'
};

function cacheDom() {
  for (const [key, id] of Object.entries(ids)) dom[key] = document.getElementById(id);
}

/* ---------- 参数 ---------- */

function conversionOptions() {
  const o = state.opts;
  let background = '#ffffff';
  if (o.bgMode === 'keep') background = FORMATS_WITH_ALPHA.has(o.format) ? null : '#ffffff';
  else if (o.bgMode === 'black') background = '#000000';
  else if (o.bgMode === 'custom') background = o.bgColor || '#ffffff';

  const targetKB = Math.max(0, Math.round(Number(o.targetKB) || 0));
  const lossless = o.format === 'webp' && !!o.lossless;

  return {
    format: o.format,
    quality: clamp(Math.round(Number(o.quality) || 90), 1, 100),
    lossless,
    resizeMode: o.resizeMode,
    maxEdge: Number(o.maxEdge) || 0,
    percent: Number(o.percent) || 100,
    width: Number(o.width) || 0,
    height: Number(o.height) || 0,
    lockRatio: !!o.lockRatio,
    background,
    targetBytes: targetKB > 0 && FORMATS_WITH_QUALITY.has(o.format) && !lossless ? targetKB * 1024 : 0,
    tiffCompress: o.tiffCompress,
    icoSizes: o.icoSizes,
    icoFit: o.icoFit
  };
}

function buildName(originalName, format, nameMode, suffix) {
  const ext = EXT_BY_FORMAT[format] || 'png';
  let base = baseName(originalName) || 'image';
  base = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
  const extra = nameMode === 'suffix' ? (suffix || '') : '';
  return `${base}${extra}.${ext}`;
}

/* ---------- 面板同步 ---------- */

function pressAll(container, attr, value) {
  if (!container) return;
  Array.from(container.querySelectorAll('button')).forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset[attr] === value));
  });
}

function paintSlider() {
  const value = Number(dom.rngQuality.value) || 1;
  const pct = ((value - 1) / 99) * 100;
  dom.rngQuality.style.background =
    `linear-gradient(90deg, var(--brand) ${pct}%, var(--bg-deep) ${pct}%)`;
}

function syncPanel() {
  const o = state.opts;
  pressAll(dom.segFormat, 'format', o.format);
  pressAll(dom.segResize, 'resize', o.resizeMode);
  pressAll(dom.segBg, 'bg', o.bgMode);
  pressAll(dom.segName, 'name', o.nameMode);
  pressAll(dom.segTiff, 'tiff', o.tiffCompress);

  const hasQuality = FORMATS_WITH_QUALITY.has(o.format);
  dom.fieldQuality.hidden = !hasQuality;
  dom.rowLossless.hidden = o.format !== 'webp';
  dom.fieldLimit.hidden = !hasQuality || (o.format === 'webp' && o.lossless);
  // ICO 的尺寸由图标条目决定，这里的缩放对它不生效，直接藏起来免得误导
  dom.fieldResize.hidden = o.format === 'ico';

  dom.rngQuality.value = String(o.quality);
  dom.rngQuality.disabled = !!o.lossless && o.format === 'webp';
  dom.qualityValue.textContent = String(o.quality);
  dom.chkLossless.checked = !!o.lossless;
  paintSlider();

  if (document.activeElement !== dom.inpLimit) dom.inpLimit.value = o.targetKB === '' ? '' : String(o.targetKB);

  dom.rowMaxEdge.hidden = o.resizeMode !== 'maxEdge';
  dom.rowPercent.hidden = o.resizeMode !== 'percent';
  dom.rowCustom.hidden = o.resizeMode !== 'custom';
  if (document.activeElement !== dom.inpMaxEdge) dom.inpMaxEdge.value = String(o.maxEdge);
  if (document.activeElement !== dom.inpPercent) dom.inpPercent.value = String(o.percent);
  if (document.activeElement !== dom.inpWidth) dom.inpWidth.value = o.width === '' ? '' : String(o.width);
  if (document.activeElement !== dom.inpHeight) dom.inpHeight.value = o.height === '' ? '' : String(o.height);
  dom.chkRatio.checked = !!o.lockRatio;

  dom.rowBgCustom.hidden = o.bgMode !== 'custom';
  dom.inpBgColor.value = o.bgColor || '#ffffff';

  dom.fieldIco.hidden = o.format !== 'ico';
  dom.fieldTiff.hidden = o.format !== 'tiff';
  Array.from(dom.rowIco.querySelectorAll('input')).forEach((box) => {
    box.checked = o.icoSizes.includes(Number(box.value));
  });
  pressAll(dom.segIcoFit, 'icofit', o.icoFit || 'cover');

  dom.rowSuffix.hidden = o.nameMode !== 'suffix';
  if (document.activeElement !== dom.inpSuffix) dom.inpSuffix.value = o.suffix;
}

/* ---------- 队列渲染 ---------- */

function cardContext() {
  return { t: state.t, format: state.opts.format };
}

function paintAll() {
  dom.queue.innerHTML = state.items.map((item) => renderCard(item, cardContext())).join('');
  syncAux();
}

function paintItem(item) {
  const ctx = cardContext();
  const el = dom.queue.querySelector(`[data-id="${item.id}"]`);
  if (el) el.outerHTML = renderCard(item, ctx);
  else dom.queue.insertAdjacentHTML('beforeend', renderCard(item, ctx));
  syncAux();
}

const repaint = debounce(paintAll, 120);

function syncAux() {
  const total = state.items.length;
  const ready = state.items.filter((i) => i.status === 'ready' || (i.status === 'done' && i.result)).length;
  const done = state.items.filter((i) => i.status === 'done' && i.result);
  const bytes = state.items.reduce((sum, i) => sum + (i.size || 0), 0);

  dom.empty.hidden = total > 0;
  dom.toolbar.hidden = total === 0;
  dom.queueTitle.textContent = total
    ? state.t(total === 1 ? 'queue.count.one' : 'queue.count', { n: total })
    : '';
  dom.queueMeta.textContent = total ? state.t('queue.total', { size: formatBytes(bytes) }) : '';

  dom.btnConvert.disabled = state.converting || ready === 0;
  dom.btnConvert.textContent = ready > 1
    ? `${state.t('queue.start')} (${ready})`
    : state.t('queue.start');
  dom.btnZip.disabled = state.converting || done.length === 0;
  dom.btnClear.disabled = state.converting || total === 0;
  dom.btnPick.disabled = state.converting;
}

/* ---------- 导入 ---------- */

async function addFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length || state.converting) return;

  const existing = new Set(state.items.map((item) => `${item.name}:${item.size}`));
  const room = state.limits.maxFiles - state.items.length;
  const fresh = [];
  for (const file of files) {
    const key = `${file.name}:${file.size}`;
    if (existing.has(key)) continue;
    existing.add(key);
    fresh.push(file);
  }
  const accepted = room > 0 ? fresh.slice(0, room) : [];
  const overflow = fresh.length - accepted.length;

  if (!accepted.length) {
    toast(state.t('toast.skipped', { n: fresh.length || files.length }), true);
    return;
  }

  const added = [];
  for (const file of accepted) {
    const item = await inspectFile(file, state.limits);
    added.push(item);
    state.items.push(item);
  }
  paintAll();

  const bad = added.filter((item) => item.status === 'error').length;
  if (added.length > bad) toast(state.t('toast.added', { n: added.length - bad }));
  const skipped = bad + overflow;
  if (skipped > 0) toast(state.t('toast.skipped', { n: skipped }), true);
}

/* ---------- 转换 ---------- */

async function runItem(item, options, usedNames) {
  item.status = 'working';
  item.error = null;
  paintItem(item);

  try {
    const result = await convertFile(item.file, options);
    const name = uniqueName(buildName(item.name, options.format, state.opts.nameMode, state.opts.suffix), usedNames);
    item.result = {
      blob: result.blob,
      name,
      format: result.format,
      width: result.width,
      height: result.height,
      bytes: result.blob.size,
      dimsLabel: result.dimsLabel || '',
      cappedTo: result.cappedTo || 0,
      unreachable: !!result.unreachable
    };
    item.status = 'done';
    paintItem(item);
    postHistory({
      srcName: item.name,
      srcFormat: item.ext,
      dstFormat: result.format,
      srcBytes: item.size,
      dstBytes: result.blob.size,
      width: result.width,
      height: result.height,
      ok: true
    });
    return true;
  } catch (err) {
    item.status = 'error';
    item.error = (err && err.code) || 'decode';
    item.errorW = err && err.width ? err.width : 0;
    item.errorH = err && err.height ? err.height : 0;
    paintItem(item);
    postHistory({
      srcName: item.name,
      srcFormat: item.ext,
      dstFormat: options.format,
      srcBytes: item.size,
      dstBytes: 0,
      ok: false,
      message: item.error
    });
    return false;
  }
}

async function convertAll() {
  if (state.converting) return;
  // 已转过的也可以按当前参数再转一遍，方便反复调质量
  const todo = state.items.filter((item) => item.status === 'ready' || (item.status === 'done' && item.result));
  if (!todo.length) {
    toast(state.t('err.noFiles'), true);
    return;
  }

  const options = conversionOptions();
  const todoSet = new Set(todo);
  const used = new Set();
  state.items.forEach((item) => {
    if (!todoSet.has(item) && item.result) used.add(item.result.name);
  });

  state.converting = true;
  syncAux();

  const pending = todo.slice();
  const workers = Array.from(
    { length: clamp(state.settings.concurrency || 2, 1, 4) },
    async () => {
      for (;;) {
        const item = pending.shift();
        if (!item) return;
        await runItem(item, options, used);
      }
    }
  );
  await Promise.all(workers);

  state.converting = false;
  syncAux();
}

async function retryItem(item) {
  if (state.converting) return;
  const used = new Set();
  state.items.forEach((other) => {
    if (other.result) used.add(other.result.name);
  });
  state.converting = true;
  syncAux();
  await runItem(item, conversionOptions(), used);
  state.converting = false;
  syncAux();
}

/* ---------- 下载 ---------- */

function downloadItem(item) {
  if (!item.result) return;
  downloadBlob(item.result.blob, item.result.name);
}

async function downloadZip() {
  const done = state.items.filter((item) => item.status === 'done' && item.result);
  if (!done.length) return;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  try {
    dom.btnZip.disabled = true;
    const zip = await createZip(done.map((item) => ({ name: item.result.name, blob: item.result.blob })));
    downloadBlob(zip, `converted-${stamp}.zip`);
    toast(state.t('toast.zip', { n: done.length }));
  } catch {
    toast(state.t('err.encode'), true);
  } finally {
    syncAux();
  }
}

/* ---------- 历史 ---------- */

async function loadHistory() {
  const items = await fetchHistory(50);
  dom.drawerBody.innerHTML = renderHistory(items, { t: state.t });
}

function openDrawer() {
  dom.overlay.classList.add('open');
  dom.drawer.classList.add('open');
  dom.drawer.setAttribute('aria-hidden', 'false');
  loadHistory();
}

function closeDrawer() {
  dom.overlay.classList.remove('open');
  dom.drawer.classList.remove('open');
  dom.drawer.setAttribute('aria-hidden', 'true');
}

/* ---------- 语言 ---------- */

async function setLang(lang, persist) {
  const dict = await loadDict(lang);
  state.lang = lang;
  state.t = makeT(dict);
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh';
  document.title = state.t('app.name');
  applyStatic(document, state.t);
  syncPanel();
  paintAll();
  if (dom.drawer.classList.contains('open')) loadHistory();
  if (persist) {
    state.settings.lang = state.langSetting;
    saveSettings({ lang: state.langSetting });
  }
}

/* ---------- 设置持久化 ---------- */

const persistSettings = debounce(() => {
  saveSettings({
    defaultFormat: state.opts.format,
    defaultQuality: state.opts.quality,
    lang: state.langSetting
  });
}, 700);

/* ---------- 参数变更 ---------- */

function afterOptionChange() {
  let stale = false;
  for (const item of state.items) {
    if (item.status === 'done') {
      item.status = 'ready';
      item.result = null;
      stale = true;
    }
  }
  syncPanel();
  if (stale) repaint();
  else syncAux();
  persistSettings();
}

/* ---------- 事件 ---------- */

function bindEvents() {
  dom.btnPick.addEventListener('click', () => dom.fileInput.click());
  dom.dropzone.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    dom.fileInput.click();
  });

  dom.fileInput.addEventListener('change', async () => {
    // 先把文件取出来，再清空 input（FileList 是活的，清空后再读就空了）
    const files = Array.from(dom.fileInput.files || []);
    dom.fileInput.value = '';
    await addFiles(files);
  });

  let dragDepth = 0;
  window.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    dom.dropzone.classList.add('is-over');
  });
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dom.dropzone.classList.remove('is-over');
  });
  window.addEventListener('drop', async (event) => {
    event.preventDefault();
    dragDepth = 0;
    dom.dropzone.classList.remove('is-over');
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
      await addFiles(event.dataTransfer.files);
    }
  });

  window.addEventListener('paste', async (event) => {
    const container = event.clipboardData;
    if (!container) return;
    const files = Array.from(container.files || []);
    if (!files.length) return;
    event.preventDefault();
    await addFiles(files);
  });

  dom.queue.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const card = button.closest('[data-id]');
    if (!card) return;
    const item = state.items.find((entry) => entry.id === card.dataset.id);
    if (!item) return;
    const act = button.dataset.act;
    if (act === 'download') downloadItem(item);
    else if (act === 'retry') retryItem(item);
    else if (act === 'remove') {
      state.items = state.items.filter((entry) => entry.id !== item.id);
      paintAll();
    }
  });

  dom.btnConvert.addEventListener('click', convertAll);
  dom.btnZip.addEventListener('click', downloadZip);
  dom.btnClear.addEventListener('click', () => {
    if (state.converting) return;
    state.items = [];
    paintAll();
  });

  dom.btnHistory.addEventListener('click', openDrawer);
  dom.btnCloseHistory.addEventListener('click', closeDrawer);
  dom.overlay.addEventListener('click', closeDrawer);
  dom.btnClearHistory.addEventListener('click', async () => {
    if (!window.confirm(state.t('history.confirm'))) return;
    await deleteHistory();
    loadHistory();
  });

  dom.selLang.addEventListener('change', async () => {
    state.langSetting = dom.selLang.value;
    const target = state.langSetting === 'auto' ? detectLang(state.platformLang) : state.langSetting;
    await setLang(target, true);
  });

  dom.segFormat.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-format]');
    if (!button) return;
    state.opts.format = button.dataset.format;
    localStorage.setItem('imgx.format', state.opts.format);
    afterOptionChange();
  });

  dom.rngQuality.addEventListener('input', () => {
    state.opts.quality = Number(dom.rngQuality.value) || 1;
    dom.qualityValue.textContent = String(state.opts.quality);
    paintSlider();
  });
  dom.rngQuality.addEventListener('change', afterOptionChange);

  dom.chkLossless.addEventListener('change', () => {
    state.opts.lossless = dom.chkLossless.checked;
    afterOptionChange();
  });

  dom.inpLimit.addEventListener('input', () => {
    state.opts.targetKB = dom.inpLimit.value.trim();
  });
  dom.inpLimit.addEventListener('change', afterOptionChange);

  dom.segResize.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-resize]');
    if (!button) return;
    state.opts.resizeMode = button.dataset.resize;
    afterOptionChange();
  });

  dom.inpMaxEdge.addEventListener('input', () => { state.opts.maxEdge = dom.inpMaxEdge.value.trim(); });
  dom.inpMaxEdge.addEventListener('change', afterOptionChange);
  dom.inpPercent.addEventListener('input', () => { state.opts.percent = dom.inpPercent.value.trim(); });
  dom.inpPercent.addEventListener('change', afterOptionChange);
  dom.inpWidth.addEventListener('input', () => { state.opts.width = dom.inpWidth.value.trim(); });
  dom.inpWidth.addEventListener('change', afterOptionChange);
  dom.inpHeight.addEventListener('input', () => { state.opts.height = dom.inpHeight.value.trim(); });
  dom.inpHeight.addEventListener('change', afterOptionChange);
  dom.chkRatio.addEventListener('change', () => {
    state.opts.lockRatio = dom.chkRatio.checked;
    afterOptionChange();
  });

  dom.segBg.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-bg]');
    if (!button) return;
    state.opts.bgMode = button.dataset.bg;
    if (button.dataset.bg === 'custom' && !state.opts.bgColor) state.opts.bgColor = '#ffffff';
    afterOptionChange();
  });
  dom.inpBgColor.addEventListener('input', () => {
    state.opts.bgMode = 'custom';
    state.opts.bgColor = dom.inpBgColor.value;
    pressAll(dom.segBg, 'bg', 'custom');
  });
  dom.inpBgColor.addEventListener('change', afterOptionChange);

  dom.rowIco.addEventListener('change', () => {
    const sizes = Array.from(dom.rowIco.querySelectorAll('input:checked')).map((box) => Number(box.value));
    state.opts.icoSizes = sizes.length ? sizes : [16, 32, 48, 256];
    afterOptionChange();
  });

  dom.segIcoFit.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-icofit]');
    if (!button) return;
    state.opts.icoFit = button.dataset.icofit;
    afterOptionChange();
  });

  dom.segTiff.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-tiff]');
    if (!button) return;
    state.opts.tiffCompress = button.dataset.tiff;
    afterOptionChange();
  });

  dom.segName.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-name]');
    if (!button) return;
    state.opts.nameMode = button.dataset.name;
    afterOptionChange();
  });
  dom.inpSuffix.addEventListener('input', () => {
    state.opts.suffix = dom.inpSuffix.value.trim();
  });
  dom.inpSuffix.addEventListener('change', afterOptionChange);

  dom.btnReset.addEventListener('click', () => {
    state.opts = { ...DEFAULT_OPTS, icoSizes: [...DEFAULT_OPTS.icoSizes] };
    afterOptionChange();
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDrawer();
  });
}

/* ---------- 启动 ---------- */

async function init() {
  cacheDom();

  const meta = await fetchMeta();
  if (meta) {
    state.platformLang = meta.platformLang === 'en' ? 'en' : 'zh';
    if (meta.settings) Object.assign(state.settings, meta.settings);
    if (meta.limits) Object.assign(state.limits, meta.limits);
  }

  state.langSetting = state.settings.lang === 'zh' || state.settings.lang === 'en' ? state.settings.lang : 'auto';
  dom.selLang.value = state.langSetting;

  const storedFormat = localStorage.getItem('imgx.format');
  if (storedFormat && EXT_BY_FORMAT[storedFormat]) state.opts.format = storedFormat;
  else if (EXT_BY_FORMAT[state.settings.defaultFormat]) state.opts.format = state.settings.defaultFormat;

  if (Number(state.settings.defaultQuality) > 0) {
    state.opts.quality = clamp(Math.round(Number(state.settings.defaultQuality)), 1, 100);
  }

  const targetLang = state.langSetting === 'auto' ? detectLang(state.platformLang) : state.langSetting;
  await setLang(targetLang, false);

  bindEvents();
  syncPanel();
  paintAll();
}

init();
