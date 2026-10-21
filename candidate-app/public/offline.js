// Runs independently of Firebase: registration errors remain visible even
// when the CDN is unavailable. First-ever offline visits are unsupported.
//
// No candidate-facing message here (operator feedback, 2026-09-14: telling
// low-tech candidates their page "became ready to work without internet"
// only confused them — there's nothing they need to do about it either way).
// The service worker still registers and pre-caches silently in the
// background so the app keeps working through a dropped connection; a
// failure here is swallowed for the same reason. `offlineReady` is a plain
// (invisible, unstyled) marker on <html> — not shown to candidates — kept
// only so tests/diagnostics have something to wait on instead of the old
// visible status line.
async function prepare() {
  if (!('serviceWorker' in navigator)) throw new Error('unsupported');
  const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('prepare-timeout')), 20000)),
  ]);
  if (location.pathname.endsWith('/trial.html')) {
    await new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timeout = setTimeout(() => reject(new Error('trial-prepare-timeout')), 15000);
      channel.port1.onmessage = event => { clearTimeout(timeout); event.data === 'ready' ? resolve() : reject(new Error('trial-prepare-failed')); };
      ready.active.postMessage('PREPARE_TRIAL', [channel.port2]);
    });
  }
  document.documentElement.dataset.offlineReady = 'true';
}
window.addEventListener('load', () => { prepare().catch(() => {}); });
