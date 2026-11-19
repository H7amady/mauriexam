import { attemptStorage, snapshotOf } from './attempt-storage.js';
import { createAttemptSync } from './attempt-sync.js';
import { commitAttemptSnapshot } from './exam-core.js';

// No candidate-facing panel, message, or button for any of this (operator
// feedback, 2026-09-14: even the plain-language version of the old
// "save your answers on this device" panel still confused low-tech
// candidates). Local answers are kept safe and synced automatically in the
// background instead: durable on-device storage turns on by itself once a
// previous session on this device has already earned that trust, answers
// sync to the server the moment they're online, and a dropped connection
// retries on its own — none of it needs the candidate to see or do anything.
// The one exception is a genuine conflict (this attempt open in two tabs, or
// a divergent copy already saved elsewhere): that still locks the questions
// via `onConflict` and hands the caller a plain one-line message to show
// through its own existing error area, since a silently frozen exam would be
// more confusing than a short explanation.
export async function openAttemptSession({ user, db, trackId, start, onCompleted, onConflict, onReconciled = () => {}, isTrial = false, isChapterReview = false, attemptKind = undefined, category = undefined, isCurrentUser = () => true }) {
  let trusted = false, cached;
  try {
    await attemptStorage.setOwner(user.uid);
    // On-device durability turns on by itself now — there's no consent
    // button left to gate it behind. Local data is already scoped to this
    // account (`setOwner` wipes it on account change) and cleared entirely
    // at sign-out, so trusting the device silently carries the same
    // residual shared-device risk the old opt-in already accepted; it's
    // just no longer asked up front.
    await attemptStorage.trust(user.uid).catch(() => {});
    trusted = await attemptStorage.isTrusted(user.uid);
    // `isTrial`, `isChapterReview`, and (for a chapter review specifically)
    // `category` must all match, not just `trackId` — otherwise a cached,
    // abandoned مراجعة خاصة (chapter-review) attempt and a cached, abandoned
    // real exam attempt for the same Track (both `isTrial: false`) would
    // collide on this lookup, and review.js could silently resume a real
    // exam attempt (or a review of a *different* chapter than the one just
    // picked) instead of starting the fresh session the Candidate asked for.
    cached = (await attemptStorage.list(user.uid)).find(s => s.trackId === trackId &&
      Boolean(s.data.isTrial) === isTrial && Boolean(s.data.isChapterReview) === isChapterReview &&
      (s.data.attemptKind || undefined) === attemptKind &&
      (!isChapterReview || s.data.category === category) &&
      s.data.status === 'in_progress');
  } catch { /* local storage unavailable — proceed without a cached copy. */ }
  if (!cached && !navigator.onLine) throw new Error('offline-unprepared');
  // `start()`'s own `resumed` flag (present on startOrResumeAttempt's return,
  // absent — i.e. always "fresh" — on مراجعة خاصة's startChapterReview and
  // on trial's startOrResumeTrial, neither of which distinguish) tells the
  // caller whether this attempt was *just* created this exact call, as
  // opposed to an older one being resumed. The caller's own startTimer uses
  // this: a just-created attempt cannot legitimately already be expired
  // (operator report, 2026-09-16: some iPhone candidates saw a brand-new
  // exam auto-finish before they could answer anything — almost certainly
  // the *device's own clock* being wrong, not a real elapsed timeLimitMinutes,
  // since the whole create-and-load flow takes seconds, not hours).
  let freshlyStarted = false;
  const snapshot = cached || await (async () => {
    const result = await start();
    freshlyStarted = result.resumed !== true;
    return snapshotOf(user.uid, result.attemptId, result.data);
  })();
  if (trusted && !cached) {
    try { Object.assign(snapshot, await attemptStorage.save(snapshot)); }
    catch { trusted = false; }
  }
  if (!isCurrentUser()) throw new Error('account-changed');

  let controller;
  const update = ({ snapshot: s, conflict, acknowledged }) => {
    if (!isCurrentUser()) return;
    if (conflict) {
      // 'remote' can only still reach here for an ordinary in-progress
      // answer-save now (exam-core.js's commitAttemptSnapshot always lets a
      // final submit through regardless of this) — "reload" was never a
      // real fix for it (reloading replays the identical commit against the
      // identical remote state, since it's a genuine divergence, not a
      // staleness the page itself can shake off just by restarting). The
      // one action that's guaranteed to work is finishing the attempt, so
      // that's what this tells the candidate to do — the caller must not
      // hide the submit bar for this type, unlike 'local'.
      onConflict(conflict === 'remote'
        ? 'تعذر حفظ إحدى إجاباتك بسبب تعارض في المزامنة. إجاباتك السابقة محفوظة. اضغط «إنهاء المحاولة» لتسجيل نتيجتك الآن.'
        : 'تم فتح هذا الامتحان في صفحة أخرى على جهازك. أعد تحميل هذه الصفحة للمتابعة.', conflict);
      return;
    }
    if (s.data.status === 'completed') onCompleted(s);
    else if (!s.dirty && acknowledged) onReconciled(s);
  };
  controller = createAttemptSync({ snapshot, storage: attemptStorage, trusted,
    commit: s => commitAttemptSnapshot({ user, db, snapshot: s }), onState: update });
  controller.freshlyStarted = freshlyStarted;
  const reconnect = () => controller.sync().catch(() => {});
  window.addEventListener('online', reconnect);
  const beforeUnload = event => {
    if (controller.snapshot.dirty || controller.snapshot.pending) { event.preventDefault(); event.returnValue = ''; }
  };
  window.addEventListener('beforeunload', beforeUnload);
  // iPhone report, 2026-09-17 (two independent candidates): "finished with
  // zero score, no answers stored" even on a single device/tab, no conflict
  // involved — the merge fix above only protects against a *stale* session
  // overwriting newer data, not against data that never reached the server
  // at all. iOS Safari suspends (and can outright kill) a backgrounded tab's
  // JS far more aggressively than desktop/Android — an answer's own
  // fire-and-forget `sync()` (triggered right after the edit, in
  // attempt-sync.js) can still be mid-flight, or sitting in a transient-error
  // retry backoff, the instant that happens; there is no way to keep a
  // background tab alive from here. `visibilitychange` firing 'hidden' is
  // the one signal every major browser (iOS Safari included) guarantees
  // fires *before* a page is frozen/suspended — forcing a sync attempt right
  // then gives an already-in-flight or backed-off save its best remaining
  // chance to actually leave the device before that happens. `pagehide`
  // covers the tab-closed/navigated-away case the same way. Best-effort
  // only: this cannot help an edit made after the tab is already frozen, and
  // Safari can still kill the tab mid-request regardless.
  document.addEventListener('visibilitychange', reconnect);
  window.addEventListener('pagehide', reconnect);
  const stop = controller.stop;
  controller.stop = () => { stop(); window.removeEventListener('online', reconnect); window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('visibilitychange', reconnect); window.removeEventListener('pagehide', reconnect); };
  update({ snapshot: controller.snapshot, acknowledged: false });
  return controller;
}
