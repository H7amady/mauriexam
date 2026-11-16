// DOM wiring for ورقات المراجعة (spec-track-revision-sheets.md). Reads
// exactly one document (trackRevisionSheets/{trackId}), validates it via
// revision-core.js's pure validator, and renders it read-only — no attempt
// is created, resumed, or touched by this page at all. Gated by
// firestore.rules' isActiveNonExpiredActivation: a candidate without an
// active, non-expired activation for this Track gets `permission-denied`,
// rendered the same as "no sheet yet" rather than a scary error, since from
// the candidate's own perspective both mean "nothing to see here."
//
// Offline revisit (spec's own edge case): the last successfully-validated
// sheet is cached in localStorage per trackId so a candidate who opened it
// once while online can reopen the same content offline. This is
// deliberately a much lighter mechanism than attempt-storage.js's IndexedDB/
// CAS machinery — a revision sheet is read-only, single-writer (the admin
// publishing script), never edited by the candidate, so there is no
// conflict to resolve and no durability guarantee to make beyond "show what
// was last seen."

import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db } from './firebase-config.js';
import { validateRevisionSheet } from './revision-core.js';
import { t, applyTranslations, initLangToggle } from './i18n.js';
import { createTrackLanguageTargetResolver } from './track-language.js';
import { functions } from './trial-functions.js';
import { ensureCurrentCandidateSession } from './candidate-session.js';
import { installCandidateSessionGuard } from './session-guard.js';
import { downloadRevisionPdf, revisionPdfUiState } from './revision-pdf-core.js';

applyTranslations();

const trackId = new URLSearchParams(location.search).get('track');
initLangToggle(document.getElementById('revision-lang-toggle'), {
  resolveTarget: createTrackLanguageTargetResolver({ auth, db, trackId }),
});
const sessionGuard = installCandidateSessionGuard({ auth, functions });

const loadErrorEl = document.getElementById('load-error');
const offlineNoticeEl = document.getElementById('offline-notice');
const loadInfoEl = document.getElementById('load-info');
const unavailableEl = document.getElementById('sheet-unavailable');
const contentEl = document.getElementById('sheet-content');
const titleEl = document.getElementById('sheet-title');
const subtitleEl = document.getElementById('sheet-subtitle');
const updatedEl = document.getElementById('sheet-updated');
const disclaimerEl = document.getElementById('sheet-disclaimer');
const howToUseEl = document.getElementById('sheet-how-to-use');
const sectionsEl = document.getElementById('sheet-sections');
const glossaryDetailsEl = document.getElementById('sheet-glossary-details');
const glossaryCountEl = document.getElementById('sheet-glossary-count');
const glossaryEl = document.getElementById('sheet-glossary');
const distinctionsDetailsEl = document.getElementById('sheet-distinctions-details');
const distinctionsCountEl = document.getElementById('sheet-distinctions-count');
const distinctionsEl = document.getElementById('sheet-distinctions');
const writtenDetailsEl = document.getElementById('sheet-written-details');
const writtenCountEl = document.getElementById('sheet-written-count');
const writtenEl = document.getElementById('sheet-written');
const interviewDetailsEl = document.getElementById('sheet-interview-details');
const interviewCountEl = document.getElementById('sheet-interview-count');
const interviewEl = document.getElementById('sheet-interview');
const sourcesWrapEl = document.getElementById('sheet-sources-wrap');
const sourcesEl = document.getElementById('sheet-sources');
const pdfWrapEl = document.getElementById('revision-pdf-wrap');
const pdfButtonEl = document.getElementById('revision-pdf-download');
const pdfMessageEl = document.getElementById('revision-pdf-message');
const callCreateRevisionPdf = httpsCallable(functions, 'createRevisionPdf');

function setPdfState(state, errorCode = '') {
  const ui = revisionPdfUiState(state, errorCode);
  pdfButtonEl.disabled = ui.disabled;
  pdfButtonEl.textContent = t(ui.labelKey);
  pdfMessageEl.hidden = state !== 'error';
  pdfMessageEl.textContent = state === 'error' ? t(ui.labelKey) : '';
}

pdfButtonEl.addEventListener('click', async () => {
  if (pdfButtonEl.disabled) return;
  setPdfState('loading');
  try {
    await downloadRevisionPdf({ callCreateRevisionPdf, trackId, documentRef: document, navigatorRef: navigator });
    setPdfState('success');
  } catch (error) {
    const code = String(error?.code ?? '').split('/').pop() || 'internal';
    setPdfState('error', code);
  }
});

function renderSourceLinks(container, sources) {
  container.innerHTML = '';
  sources.forEach((source) => {
    const link = document.createElement('a');
    link.className = 'revision-source-link';
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = source.label;
    container.appendChild(link);
  });
}

function cacheKey(id) {
  return `mauriexam-revision-sheet:${id}`;
}

function readCache(id) {
  try {
    const raw = localStorage.getItem(cacheKey(id));
    return raw ? validateRevisionSheet(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCache(id, sheet) {
  try {
    localStorage.setItem(cacheKey(id), JSON.stringify(sheet));
  } catch {
    // Private browsing / full storage — the page still works this visit,
    // it just won't be available again offline. Never block on this.
  }
}

function showError(message) {
  loadErrorEl.textContent = message;
  loadErrorEl.hidden = false;
  loadInfoEl.hidden = true;
}

function renderSheet(sheet) {
  titleEl.textContent = sheet.title;
  subtitleEl.textContent = sheet.subtitle;
  subtitleEl.hidden = !sheet.subtitle;
  updatedEl.textContent = sheet.updatedLabel ? t('revision.lastUpdated', { date: sheet.updatedLabel }) : '';
  updatedEl.hidden = !sheet.updatedLabel;
  disclaimerEl.textContent = sheet.disclaimer;
  disclaimerEl.hidden = !sheet.disclaimer;
  pdfWrapEl.hidden = sheet.pdfEnabled !== true;
  setPdfState('idle');

  howToUseEl.innerHTML = '';
  sheet.howToUse.forEach((tip) => {
    const item = document.createElement('li');
    item.textContent = tip;
    howToUseEl.appendChild(item);
  });
  howToUseEl.hidden = sheet.howToUse.length === 0;

  sectionsEl.innerHTML = '';
  sheet.sections.forEach((section) => {
    const card = document.createElement('article');
    card.className = 'revision-section';

    const heading = document.createElement('h2');
    heading.textContent = section.category;
    card.appendChild(heading);

    if (section.title) {
      const subheading = document.createElement('span');
      subheading.className = 'section-title';
      subheading.textContent = section.title;
      card.appendChild(subheading);
    }

    const list = document.createElement('ul');
    list.className = 'revision-bullets';
    section.bullets.forEach((bullet) => {
      const item = document.createElement('li');
      item.textContent = bullet;
      list.appendChild(item);
    });
    card.appendChild(list);

    if (section.sources.length > 0) {
      const sourcesWrap = document.createElement('div');
      sourcesWrap.className = 'revision-sources';

      const label = document.createElement('span');
      label.className = 'revision-sources-label';
      label.textContent = t('revision.officialSources');
      sourcesWrap.appendChild(label);
      renderSourceLinks(sourcesWrap, section.sources);
      card.appendChild(sourcesWrap);
    }

    sectionsEl.appendChild(card);
  });

  glossaryEl.innerHTML = '';
  sheet.glossary.forEach((entry) => {
    const dt = document.createElement('dt');
    dt.textContent = entry.term;
    const dd = document.createElement('dd');
    dd.textContent = entry.definition;
    glossaryEl.appendChild(dt);
    glossaryEl.appendChild(dd);
  });
  glossaryCountEl.textContent = String(sheet.glossary.length);
  glossaryDetailsEl.hidden = sheet.glossary.length === 0;

  distinctionsEl.innerHTML = '';
  sheet.distinctionCards.forEach((card) => {
    const el = document.createElement('article');
    el.className = 'distinction-card';
    const pair = document.createElement('span');
    pair.className = 'pair';
    pair.textContent = card.pair;
    el.appendChild(pair);
    const rule = document.createElement('span');
    rule.textContent = card.rule;
    el.appendChild(rule);
    if (card.example) {
      const example = document.createElement('span');
      example.className = 'example';
      example.textContent = t('revision.exampleLabel', { example: card.example });
      el.appendChild(example);
    }
    distinctionsEl.appendChild(el);
  });
  distinctionsCountEl.textContent = String(sheet.distinctionCards.length);
  distinctionsDetailsEl.hidden = sheet.distinctionCards.length === 0;

  writtenEl.innerHTML = '';
  sheet.writtenPrompts.forEach((entry) => {
    const card = document.createElement('article');
    card.className = 'revision-section';
    const heading = document.createElement('h3');
    heading.textContent = entry.prompt;
    card.appendChild(heading);
    const label = document.createElement('strong');
    label.textContent = t('revision.answerOutline');
    card.appendChild(label);
    const list = document.createElement('ul');
    list.className = 'revision-bullets';
    entry.outline.forEach((point) => { const li = document.createElement('li'); li.textContent = point; list.appendChild(li); });
    card.appendChild(list);
    writtenEl.appendChild(card);
  });
  writtenCountEl.textContent = String(sheet.writtenPrompts.length);
  writtenDetailsEl.hidden = sheet.writtenPrompts.length === 0;

  interviewEl.innerHTML = '';
  sheet.interviewQuestions.forEach((entry) => {
    const card = document.createElement('article');
    card.className = 'revision-section';
    const heading = document.createElement('h3');
    heading.textContent = entry.question;
    card.appendChild(heading);
    for (const [labelKey, values] of [['revision.strongAnswer', entry.criteria], ['revision.commonMistakes', entry.commonMistakes]]) {
      if (!values.length) continue;
      const label = document.createElement('strong'); label.textContent = t(labelKey); card.appendChild(label);
      const list = document.createElement('ul'); list.className = 'revision-bullets';
      values.forEach((point) => { const li = document.createElement('li'); li.textContent = point; list.appendChild(li); });
      card.appendChild(list);
    }
    interviewEl.appendChild(card);
  });
  interviewCountEl.textContent = String(sheet.interviewQuestions.length);
  interviewDetailsEl.hidden = sheet.interviewQuestions.length === 0;

  renderSourceLinks(sourcesEl, sheet.sources);
  sourcesWrapEl.hidden = sheet.sources.length === 0;

  unavailableEl.hidden = true;
  contentEl.hidden = false;
}

function showUnavailable() {
  contentEl.hidden = true;
  unavailableEl.hidden = false;
}

async function begin(user) {
  if (!trackId) {
    showError(t('common.trackNotSpecified'));
    return;
  }

  if (!navigator.onLine) {
    offlineNoticeEl.hidden = false;
    const cached = readCache(trackId);
    loadInfoEl.hidden = true;
    if (cached) renderSheet(cached);
    else showUnavailable();
    return;
  }

  loadInfoEl.hidden = false;
  try {
    const snap = await getDoc(doc(db, 'trackRevisionSheets', trackId));
    if (auth.currentUser?.uid !== user.uid) return;
    const sheet = snap.exists() ? validateRevisionSheet(snap.data()) : null;
    loadInfoEl.hidden = true;
    if (sheet) {
      writeCache(trackId, sheet);
      renderSheet(sheet);
    } else {
      showUnavailable();
    }
  } catch (error) {
    // permission-denied (no active activation for this Track) reads the
    // same as "nothing published yet" from the candidate's own perspective —
    // there is nothing wrong to report, just nothing to show. Any other
    // failure falls back to a cached copy if one exists, same as results.js.
    loadInfoEl.hidden = true;
    if (error?.code === 'permission-denied') {
      showUnavailable();
      return;
    }
    console.error('Failed to load revision sheet', error);
    const cached = readCache(trackId);
    if (cached) { offlineNoticeEl.hidden = false; renderSheet(cached); }
    else showError(t('revision.loadFailed'));
  }
}

async function beginAfterSession(user) {
  // Offline revisits use the last validated local copy and do not need a
  // network session check. Online reads are protected by Firestore's
  // current-session rule, so establish/validate that session before the
  // first trackRevisionSheets read instead of racing it in the background.
  if (!navigator.onLine) {
    await begin(user);
    return;
  }
  try {
    await ensureCurrentCandidateSession({ auth, functions });
    if (auth.currentUser?.uid !== user.uid) return;
    await begin(user);
  } catch {
    const state = await sessionGuard.checkNow();
    if (state === 'displaced') return;
    const cached = readCache(trackId);
    if (cached) {
      offlineNoticeEl.hidden = false;
      renderSheet(cached);
    } else {
      showError(t('revision.loadFailed'));
    }
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user || user.isAnonymous) {
    showError(t('common.signInFirst'));
    return;
  }
  void beginAfterSession(user);
});
