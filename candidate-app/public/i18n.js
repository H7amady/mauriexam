// DOM-facing i18n layer: localStorage read/write, translating [data-i18n]
// elements, and the AR/FR toggle widget. Pure lookup logic lives in
// i18n-core.js (unit-tested); this file is DOM-only like status.js/exam.js
// are relative to their own "-core.js" siblings.
import { DEFAULT_LANG, translations, t as coreT, resolveBilingual as coreResolveBilingual, resolveDir } from './i18n-core.js';

const STORAGE_KEY = 'mauriexam-ui-lang';

/** Same fail-open convention as status.js's recordVisit / auth-storage.js's
 * canRememberLogin — a storage failure must never block the page. */
export function getLang() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'fr' ? 'fr' : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

export function setLang(lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang === 'fr' ? 'fr' : 'ar');
  } catch {
    // Fails open: the toggle click below still reloads, so the in-memory
    // choice for THIS load is lost, but nothing else breaks.
  }
}

export function t(key, vars) {
  return coreT(key, getLang(), vars);
}

export function resolveBilingual(map) {
  return coreResolveBilingual(map, getLang());
}

/** Walks every [data-i18n]/[data-i18n-placeholder]/[data-i18n-aria-label]
 * element and fills it in the current language — call once after DOM
 * parsing, before anything else reads the page's visible text. */
export function applyTranslations(root = document) {
  const lang = getLang();
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = coreT(el.getAttribute('data-i18n'), lang);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = coreT(el.getAttribute('data-i18n-placeholder'), lang);
  });
  root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    el.setAttribute('aria-label', coreT(el.getAttribute('data-i18n-aria-label'), lang));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = coreT(el.getAttribute('data-i18n-title'), lang);
  });
  document.documentElement.lang = lang;
  document.documentElement.dir = resolveDir(lang);
}

/** Renders the "AR | FR" pill toggle into `container` and wires it to
 * reload the page in the other language. A full reload (not a live
 * re-render) is deliberate: these are independent static pages with no
 * client router or shared state layer, and several strings are already
 * rendered by the time a candidate might toggle (badges, error banners) —
 * reloading is the only way to guarantee every string re-renders correctly
 * everywhere, not just the handful wired for live updates. */
export function initLangToggle(container, { resolveTarget } = {}) {
  if (!container) return;
  container.innerHTML = '';
  const current = getLang();
  const wrap = document.createElement('div');
  wrap.className = 'lang-toggle';
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', 'AR / FR');

  for (const lang of ['ar', 'fr']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = lang.toUpperCase();
    button.className = 'lang-toggle-button';
    button.setAttribute('aria-pressed', String(lang === current));
    if (lang === current) button.disabled = true;
    button.addEventListener('click', async () => {
      wrap.querySelectorAll('button').forEach(candidate => { candidate.disabled = true; });
      setLang(lang);
      let target = null;
      try {
        target = typeof resolveTarget === 'function' ? await resolveTarget(lang) : null;
      } catch {
        target = null;
      }
      if (target && target !== location.href) location.assign(target);
      else location.reload();
    });
    wrap.appendChild(button);
  }

  container.appendChild(wrap);
}
