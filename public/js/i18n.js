// 语言包加载与应用。语言文件在应用根 lang/ 下，不引外部资源。

const dicts = new Map();

export async function loadDict(lang) {
  if (dicts.has(lang)) return dicts.get(lang);
  const res = await fetch('/lang/' + lang + '.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('lang load failed: ' + lang);
  const json = await res.json();
  dicts.set(lang, json);
  return json;
}

export function makeT(dict) {
  return (key, vars) => {
    let text = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
    if (vars) {
      for (const name of Object.keys(vars)) {
        text = text.split('{' + name + '}').join(String(vars[name]));
      }
    }
    return text;
  };
}

export function applyStatic(root, t) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
}

// 首次打开按平台注入的 TOPARROW_LANG 决定语言；用户在应用里选过的语言存在设置里，优先级更高
export function detectLang(platformLang) {
  return platformLang === 'en' ? 'en' : 'zh';
}
