// Bump RELEASE whenever any shell asset changes. Never skipWaiting/claim by
// default: an open exam keeps its working dependency release until all tabs
// close, so a new deploy never switches code out from under a candidate
// mid-attempt.
//
// FORCE_TAKEOVER is an escape hatch for a genuine emergency fix (used
// 2026-09-12 for the Safari < 16.4 import-map failure, 2026-09-13 for the
// results-page scoring/color fix, 2026-09-14 for a one-time push of the
// offline-UI removal, 2026-09-16 for the wrong-device-clock instant-
// auto-finish fix, 2026-09-17 for the finish-time answer-merge fix, once
// more the same day for the visibilitychange/pagehide flush, 2026-09-20 to
// push that day's admin/candidate-profile changes out to open tabs, and
// 2026-09-21 because the previous deploy (the French-toggle release) went
// out as a routine bump — any candidate who never fully closed their tab
// since then was stuck waiting indefinitely for it, since a routine deploy
// only activates once every old-SW-controlled tab closes on its own) — a
// one-shot lever, not a standing setting: back to `false` right away so it
// doesn't switch code under a candidate mid-attempt on some future routine
// deploy.
const FORCE_TAKEOVER = true;
const RELEASE = 'candidate-shell-20261120-dynamic-option-feedback-force-v3';
const LOCAL = ['index.html', 'exam.html', 'trial.html', 'sample.html', 'results.html', 'review.html', 'revision.html', 'offline.js',
  'firebase-config.js', 'auth-storage.js', 'alias.js', 'status.js', 'status-core.js', 'track-experience.js', 'exam.js',
  'exam-core.js', 'final-exam-core.js', 'exam-draw.js', 'exam-score.js', 'option-display.js', 'bank-coverage.js', 'trial.js', 'trial-core.js',
  'trial-functions.js', 'sample.js', 'results.js', 'review.js', 'review-access.js', 'revision.js', 'revision-core.js', 'revision-pdf-core.js', 'attempt-storage.js',
  'attempt-sync.js', 'attempt-session.js', 'i18n.js', 'i18n-core.js', 'track-language.js', 'track-language-core.js',
  'candidate-session.js', 'candidate-session-core.js', 'session-guard.js',
  'icon.png', 'logo-full.png', 'favicon-32.png'];
const CDN = ['app', 'auth', 'firestore', 'functions'].map(name => `https://www.gstatic.com/firebasejs/10.14.1/firebase-${name}.js`);
const localURLs = LOCAL.map(path => new URL(path, self.registration.scope).href);
const allowed = new Set([...localURLs, ...CDN]);
const pages = new Set(['index.html', 'exam.html', 'trial.html', 'sample.html', 'results.html', 'review.html', 'revision.html'].map(path => new URL(path, self.registration.scope).pathname));
async function prepare(urls) {
  const cache = await caches.open(RELEASE);
  await Promise.all(urls.map(async url => {
    const response = await fetch(url, { cache: 'reload', mode: 'cors' });
    if (!response.ok || response.type === 'opaque') throw new Error('shell-preparation-failed');
    await cache.put(url, response);
  }));
}
self.addEventListener('install', event => {
  event.waitUntil(prepare([...localURLs, ...CDN.slice(0, 3)]).then(() => {
    if (FORCE_TAKEOVER) return self.skipWaiting();
  }).catch(async error => {
    await caches.delete(RELEASE); throw error;
  }));
});
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('candidate-shell-') && key !== RELEASE).map(key => caches.delete(key)))),
    FORCE_TAKEOVER ? self.clients.claim() : Promise.resolve(),
  ]));
});
self.addEventListener('message', event => {
  if (event.data === 'PREPARE_TRIAL') event.waitUntil(prepare([CDN[3]]).then(() => event.ports[0]?.postMessage('ready')).catch(() => event.ports[0]?.postMessage('failed')));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  let key = request.url;
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    if (url.pathname === new URL(self.registration.scope).pathname) url.pathname += 'index.html';
    if (!pages.has(url.pathname)) return;
    url.search = ''; key = url.href;
  }
  if (!allowed.has(key)) return; // Auth, Firestore, Functions APIs never cached.
  event.respondWith((async () => {
    const cache = await caches.open(RELEASE);
    const hit = await cache.match(key);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.ok && response.type !== 'opaque') await cache.put(key, response.clone());
    return response;
  })());
});
