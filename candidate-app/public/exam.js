// DOM wiring for the exam-taking page (Story 3.1/3.2,
// spec-3-1-3-2-client-side-start-attempt.md). Business logic (start/resume,
// answer saves, the draw/shuffle algorithm) lives in exam-core.js/
// exam-draw.js, same DOM-free-logic split as status.js/status-core.js.
//
// Expects `?track={trackId}` in the URL — this story has no Track catalog/
// picker page yet (out of scope), so the exam page is reached with an
// explicit Track id. Assumes the Candidate is already signed in (same
// Firebase Auth session persisted from index.html's sign-in form); if not,
// points them back there rather than duplicating a second sign-in form.
//
// AD-16: the full question set — including `correctAnswers` and per-option
// `feedback` — is present in the Attempt document this page reads, but this
// UI deliberately never displays that data during an in-progress Attempt
// (no answer key rendered, no correct/incorrect indication) even though the
// v1 tradeoff means it's technically inspectable via DevTools. Story 3.3
// owns submission: the countdown here now auto-submits at zero, and the
// submit button (with a same-page confirm step, not a native `confirm()`)
// hands off to results.html for the correction view.

import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { startOrResumeAttempt } from './exam-core.js';
import { FINAL_EXAM_KIND, startOrResumeFinalExam } from './final-exam-core.js';
import { formatPoints } from './exam-score.js';
import { optionLetter } from './option-display.js';
import { deadlineOf, correctForClockSkew, attemptStorage } from './attempt-storage.js';
import { openAttemptSession } from './attempt-session.js';
import { t, resolveBilingual, applyTranslations, initLangToggle } from './i18n.js';
import { createTrackLanguageTargetResolver } from './track-language.js';
import { functions } from './trial-functions.js';
import { installCandidateSessionGuard, isDisplacementInProgress } from './session-guard.js';

applyTranslations();

const trackId = new URLSearchParams(location.search).get('track');
const isFinalExam = new URLSearchParams(location.search).get('mode') === 'final';
initLangToggle(document.getElementById('exam-lang-toggle'), {
  resolveTarget: createTrackLanguageTargetResolver({ auth, db, trackId }),
});

const trackNameEl = document.getElementById('track-name');
const timerEl = document.getElementById('timer');
const loadErrorEl = document.getElementById('load-error');
const loadInfoEl = document.getElementById('load-info');
const questionsEl = document.getElementById('questions');
const submitBarEl = document.getElementById('submit-bar');
const submitButtonEl = document.getElementById('submit-button');
const submitErrorEl = document.getElementById('submit-error');
const staleExpiryScreenEl = document.getElementById('stale-expiry-screen');
const staleExpiryTextEl = document.getElementById('stale-expiry-text');
const staleExpirySubmitButtonEl = document.getElementById('stale-expiry-submit-button');

let timerInterval = null;
let currentAttemptId = null;
let submitting = false;
let confirmingSubmit = false;
let session;
let beginGeneration = 0;
let ownerUid;
const sessionGuard = installCandidateSessionGuard({
  auth, functions,
  beforeDisplacement: async () => { await session?.stopForDisplacement?.(); },
});
// Set once by onConflict, to the conflict's own type ('local'/'remote') —
// used both as a flag and to tell the two types apart. Without this,
// handleSubmit's own catch block piles a second, generic "اتصل بالإنترنت"
// banner + a "retry" button on top of the conflict banner (operator report,
// 2026-09-16, WhatsApp screenshot): retrying submit while a 'local' conflict
// stands just repeats the exact same failure forever, and the retry
// banner's "check your connection" advice is wrong for a data conflict —
// overwhelming and misleading for a low-tech candidate at the exact moment
// they thought they were done. A 'remote' conflict is different: pressing
// "finish" is the one action that actually still works for it (see
// attempt-session.js's own onConflict doc), so unlike 'local' it must not
// hide the submit bar.
let hasConflict = false;

function showError(message) {
  loadErrorEl.textContent = message;
  loadErrorEl.hidden = false;
  loadInfoEl.hidden = true;
}

/**
 * Maps a `StartAttemptError`/`DrawError` code to a localized message. An
 * unrecognized code (or any non-`StartAttemptError` failure — a network
 * blip, a Firestore internal error, ...) falls through to a single generic
 * message; the actual technical detail is logged to `console.error`, never
 * surfaced verbatim in the UI (review-gate fix: this used to interpolate
 * `error.message`/raw Firestore internals directly into Arabic UI text).
 */
function describeStartError(error) {
  switch (error?.code) {
    case 'access-window-expired':
      return t('exam.startError.accessWindowExpired');
    case 'no-attempt-credits':
      return t('exam.startError.noCredits');
    case 'not-active':
      return t('exam.startError.notActive');
    case 'track-not-found':
      return t('exam.startError.trackNotFound');
    case 'invalid-activation':
      return t('exam.startError.invalidActivation');
    case 'no-quota-configured':
    case 'insufficient-question-bank':
      return t('exam.startError.notReady');
    default:
      console.error('startOrResumeAttempt failed', error);
      return t('exam.startError.generic');
  }
}

const bilingual = resolveBilingual;

/**
 * Never shows a bare top-of-hour ":00" while time remains — e.g. a fresh
 * 2-hour exam reads "1:60:00", not "2:00:00" (operator preference,
 * 2026-09-21), then counts down normally from there (1:59:59, 1:59:58…,
 * 1:00:00, then the same rule fires again: "60:00", 59:59…). Any exam under
 * an hour never shows an hour segment at all, unchanged from before.
 */
function formatSeconds(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const totalMinutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  let hours = Math.floor(totalMinutes / 60);
  let minutes = totalMinutes % 60;
  if (minutes === 0 && hours > 0) { hours -= 1; minutes = 60; }
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Countdown computed purely client-side from `startedAt` + the Track's
 * `timeLimitMinutes` (AD-5's target design, AD-16's accepted v1 gap: this
 * enforces nothing server-side, only in this tab) — re-derived fresh on
 * every page load/resume so it naturally reflects elapsed time even across
 * a reload. Story 3.3: hitting zero now calls `onExpire` exactly once
 * (auto-submit), instead of just freezing at 00:00.
 *
 * `freshlyStarted` (operator report, 2026-09-16: some iPhone candidates saw
 * a brand-new exam auto-finish before they could answer anything) guards
 * against the *device's own clock* being wrong: the whole draw-and-load
 * flow for a just-created Attempt takes seconds, never anywhere near a real
 * `timeLimitMinutes` (measured in hours), so a computed deadline that's
 * already passed the instant this runs can only mean this device's
 * `Date.now()` disagrees with the server's — not a legitimately elapsed
 * exam. Rather than instantly ending an exam nobody got to take, this fails
 * safe: treat "now" as the actual start and give the full duration. Never
 * applied on a genuine resume (`freshlyStarted` false), where an already-
 * expired deadline is exactly the real, intended end of a returning
 * Candidate's time.
 */
function startTimer(startedAt, timeLimitMinutes, onExpire, freshlyStarted = false) {
  if (timerInterval) clearInterval(timerInterval);
  const endTime = correctForClockSkew(deadlineOf({ startedAt, timeLimitMinutes }), timeLimitMinutes, freshlyStarted);

  timerEl.hidden = false;
  timerEl.classList.remove('expired');

  function tick() {
    const remainingSeconds = Math.ceil((endTime - Date.now()) / 1000);
    if (remainingSeconds <= 0) {
      timerEl.textContent = '00:00';
      timerEl.classList.add('expired');
      clearInterval(timerInterval);
      onExpire();
      return;
    }
    timerEl.textContent = formatSeconds(remainingSeconds);
  }

  timerInterval = setInterval(tick, 1000);
  tick();
}

function renderQuestion(question, index, savedAnswers, attemptId) {
  const card = document.createElement('article');
  card.className = 'question-card';
  card.dataset.questionId = question.questionId;

  const meta = document.createElement('div');
  meta.className = 'question-meta';
  const number = document.createElement('span');
  number.className = 'question-number';
  number.textContent = `${index + 1}.`;
  meta.appendChild(number);
  if (typeof question.weight === 'number') {
    const weightBadge = document.createElement('span');
    weightBadge.className = 'weight-badge';
    weightBadge.textContent = t('exam.pointsSuffix', { points: formatPoints(question.weight) });
    meta.appendChild(weightBadge);
  }
  card.appendChild(meta);

  const text = document.createElement('p');
  text.className = 'question-text';
  // dir="auto" (not a fixed "ltr"/"rtl"): lets a Track whose content
  // language is LTR (e.g. water-engineer's French, AD-6/AD-8) render
  // left-to-right based on the text's own first-strong-character
  // direction, while an Arabic-content Track (e.g. katib-dabt) still
  // renders right-to-left — without branching on trackId or a language
  // toggle. The page/chrome itself stays fixed Arabic-RTL (exam.html).
  text.dir = 'auto';
  text.textContent = bilingual(question.question);
  card.appendChild(text);

  const optionsList = document.createElement('div');
  optionsList.className = 'options';

  // AD-14: selections are tracked and saved by `optionId`, never by array
  // position — this Set is keyed by the same stable ids the shuffle above
  // never touches.
  const selected = new Set(savedAnswers?.[question.questionId] || []);

  const saveIndicator = document.createElement('div');
  saveIndicator.className = 'save-indicator';

  (question.options || []).forEach((option, optionIndex) => {
    const label = document.createElement('label');
    label.className = 'option';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = option.optionId;
    input.checked = selected.has(option.optionId);
    input.addEventListener('change', async () => {
      if (input.checked) {
        selected.add(option.optionId);
      } else {
        selected.delete(option.optionId);
      }
      // Review-gate fix: queued (not a raw saveAnswer call) — same-question
      // saves are serialized per (attemptId, questionId), so a rapid
      // multi-toggle always reaches Firestore in the order the Candidate
      // actually made the selections, never overwritten by an
      // out-of-order network response for an earlier, now-stale selection.
      try {
        await session.edit(question.questionId, Array.from(selected));
        // No "Saved"/"Will send later" flicker on success — attempt-session.js's
        // own design (2026-09-14) is that saving is silent and automatic;
        // trial.js already dropped this, exam.js/review.js hadn't caught up
        // (operator feedback, 2026-09-21: it read as noise, not reassurance).
        saveIndicator.textContent = '';
      } catch (error) {
        card.refreshAnswers(session.snapshot.data.answers);
        console.error('saveAnswer failed', error);
        saveIndicator.textContent = t('exam.saveAnswerFailed');
      }
    });

    // `optionId` is already exactly "a".."e" throughout the data model —
    // showing it as a plain letter prefix matches the real ministry portal's
    // own review-screen convention (operator reference, 2026-09-13:
    // candidature.cnc.gov.mr's Moodle-based "answernumber" labels), and
    // lets a candidate refer to "خيار ج" unambiguously when asking for help.
    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = `${optionLetter(optionIndex)}. `;

    const span = document.createElement('span');
    span.dir = 'auto';
    span.textContent = bilingual(option.text);

    label.appendChild(input);
    label.appendChild(letter);
    label.appendChild(span);
    optionsList.appendChild(label);
  });

  card.appendChild(optionsList);
  card.appendChild(saveIndicator);
  card.refreshAnswers = answers => {
    selected.clear();
    for (const id of answers?.[question.questionId] || []) selected.add(id);
    card.querySelectorAll('input').forEach(input => { input.checked = selected.has(input.value); });
  };
  return card;
}

function reconcileAnswers(s) {
  if (currentAttemptId !== s.attemptId) return;
  questionsEl.querySelectorAll('.question-card').forEach(card => card.refreshAnswers(s.data.answers));
  const locked = s.pending || Date.now() >= s.deadline;
  questionsEl.querySelectorAll('input').forEach(input => { input.disabled = locked; });
}

function renderQuestions(questions, savedAnswers, attemptId) {
  questionsEl.innerHTML = '';
  questions.forEach((question, index) => {
    questionsEl.appendChild(renderQuestion(question, index, savedAnswers, attemptId));
  });
}

/** Disables every answer checkbox once submission is underway/complete, so no further changes can race the submit call. */
function lockQuestions() {
  questionsEl.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.disabled = true;
  });
}

function resetSubmitButton() {
  confirmingSubmit = false;
  submitButtonEl.textContent = t('exam.finish');
  submitButtonEl.classList.remove('confirm');
  submitButtonEl.disabled = false;
}

/**
 * Shown instead of the normal countdown/submit-bar when a Candidate reopens
 * an Attempt whose deadline already passed well before this page load (see
 * `begin`'s own `staleExpiry` check) — an explicit, honest "your time ran
 * out while you were away" screen requiring one tap to finalize, rather than
 * `startTimer` silently auto-submitting the instant the page loads with no
 * warning at all (operator investigation, 2026-09-20: candidates reopening
 * an abandoned attempt hours/days later got an unexplained "0/20" that read,
 * from their own side, identically to the earlier real data-loss bug — this
 * doesn't change the eventual outcome, which was already decided by however
 * many questions actually got answered before the deadline passed, it only
 * makes sure the Candidate sees it coming instead of being surprised by it).
 */
function showStaleExpiryScreen(answeredCount, totalCount) {
  staleExpiryTextEl.textContent = t('exam.timeUpWhileAway', { answered: answeredCount, total: totalCount });
  staleExpiryScreenEl.hidden = false;
}

staleExpirySubmitButtonEl.addEventListener('click', async () => {
  staleExpirySubmitButtonEl.disabled = true;
  await handleSubmit({ auto: true });
  // A real completion navigates away via onCompleted; still being here means
  // it failed (e.g. offline) — resetSubmitButton() already surfaced a retry
  // message via submitErrorEl (see the staleExpiry branch's own comment), so
  // just let the candidate try this button again.
  staleExpirySubmitButtonEl.disabled = false;
});

/**
 * Two-click same-page confirm (not a native `confirm()`, kept in-page for a
 * consistent look with the rest of the UI): the first click only asks for
 * confirmation; the second actually submits. `auto` (timer-expiry path)
 * skips the confirm step entirely.
 */
async function handleSubmit({ auto = false } = {}) {
  if (submitting || !currentAttemptId) return;

  if (!auto && !confirmingSubmit) {
    confirmingSubmit = true;
    submitButtonEl.textContent = t('exam.confirmFinish');
    submitButtonEl.classList.add('confirm');
    return;
  }

  submitting = true;
  submitErrorEl.hidden = true;
  submitButtonEl.disabled = true;
  submitButtonEl.textContent = t('exam.finishing');
  lockQuestions();

  try {
    await session.submit();
    if (session.snapshot.data.status !== 'completed') throw new Error('pending');
  } catch (error) {
    console.error('submitAttempt failed', error);
    submitting = false;
    // A 'local' conflict already showed its own accurate, actionable message
    // (reload the page) via onConflict/lockQuestions — offering a "retry"
    // button here too would just repeat the exact same failure every time
    // it's clicked (submit() keeps rejecting while a 'local' conflict
    // stands) and its generic "check your connection" text is wrong for a
    // data conflict, not a connectivity one. A 'remote' conflict, by
    // contrast, no longer blocks submit at all (see attempt-sync.js) — if
    // this catch block is still reached with hasConflict === 'remote',
    // something else genuinely failed (e.g. a real connectivity blip), so
    // the generic retry message below is accurate again and should show.
    if (hasConflict === 'local') return;
    resetSubmitButton();
    confirmingSubmit = true;
    submitButtonEl.textContent = t('exam.retryFinish');
    submitErrorEl.textContent = t('exam.finishInFlight');
    submitErrorEl.hidden = false;
  }
}

async function loadTrackName(id) {
  try {
    const trackSnap = await getDoc(doc(db, 'tracks', id));
    if (!trackSnap.exists()) return id;
    return bilingual(trackSnap.data()?.name) || id;
  } catch {
    return id;
  }
}

async function begin(user) {
  const generation = ++beginGeneration;
  if (!trackId) {
    showError(t('common.trackNotSpecified'));
    return;
  }

  loadInfoEl.hidden = false;
  loadErrorEl.hidden = true;

  // On a weak connection, startOrResumeAttempt's draw/resume round-trip can
  // legitimately take a long time without ever actually failing — until
  // now this screen just spun with no feedback and no way out short of the
  // Candidate guessing to manually reload (operator feedback, 2026-09-12:
  // "stuck loading screen" / "confusing" on slow connections). This doesn't
  // assume failure (the request may still complete normally) — it only adds
  // a hint plus an actual reload button once the wait has gone on a while,
  // instead of silence.
  const slowLoadTimer = setTimeout(() => {
    if (loadInfoEl.hidden || document.getElementById('slow-load-hint')) return;
    const hint = document.createElement('p');
    hint.id = 'slow-load-hint';
    hint.textContent = t('exam.slowLoad');
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.textContent = t('common.reload');
    retryButton.addEventListener('click', () => location.reload());
    loadInfoEl.append(hint, retryButton);
  }, 8000);

  trackNameEl.textContent = trackId;
  if (navigator.onLine) void loadTrackName(trackId).then(name => { if (auth.currentUser?.uid === user.uid) trackNameEl.textContent = name; });

  try {
    // Resume-first (Code Map): the same drawn/shuffled snapshot and
    // previously-saved `answers` reappear unchanged on reload — this never
    // performs a fresh draw or creates a second attempts/{id} document for
    // an already-in-progress Candidate+Track pair.
    let openedSession;
    openedSession = await openAttemptSession({ user, db, trackId,
      isCurrentUser: () => auth.currentUser?.uid === user.uid,
      attemptKind: isFinalExam ? FINAL_EXAM_KIND : undefined,
      start: () => isFinalExam
        ? startOrResumeFinalExam({ user, db, trackId })
        : startOrResumeAttempt({ user, db, trackId }),
      // `session.stop()` before navigating away in both branches below:
      // otherwise openAttemptSession's own `beforeunload` guard (there to
      // warn a candidate who tries to leave mid-answer) is still attached
      // the moment `location.href` starts the actual navigation, and can
      // fire the browser's native "leave this page?" prompt right as the
      // candidate finishes — confusing for someone who just successfully
      // submitted and has nothing left to lose (operator report, 2026-09-15).
      onCompleted: s => { if (auth.currentUser?.uid === user.uid && generation === beginGeneration) { openedSession?.stop(); location.href = `./results.html?attempt=${encodeURIComponent(s.attemptId)}`; } },
      onReconciled: reconcileAnswers,
      // Hides the submit bar only for 'local' — a real dead end there (see
      // handleSubmit's catch block); 'remote' leaves it visible since
      // pressing it is the one thing that still works.
      onConflict: (message, type) => { hasConflict = type; lockQuestions(); showError(message); if (type === 'local') submitBarEl.hidden = true; } });
    if (generation !== beginGeneration || auth.currentUser?.uid !== user.uid) {
      openedSession.stop();
      return;
    }
    const previousPageSession = window.__mauriExamAttemptSession;
    if (previousPageSession && previousPageSession !== openedSession) previousPageSession.stop();
    session?.stop();
    session = openedSession;
    window.__mauriExamAttemptSession = openedSession;
    if (auth.currentUser?.uid !== user.uid) { session.stop(); return; }
    const { attemptId, data } = session.snapshot;

    if (data.status !== 'in_progress') {
      // Already completed (e.g. a stale/shared link) — nothing left to take,
      // point straight at the correction view instead of re-rendering a
      // locked, uneditable question list.
      clearTimeout(slowLoadTimer);
      session.stop();
      location.href = `./results.html?attempt=${encodeURIComponent(attemptId)}`;
      return;
    }

    clearTimeout(slowLoadTimer);
    loadInfoEl.hidden = true;
    currentAttemptId = attemptId;
    renderQuestions(data.questions || [], data.answers || {}, attemptId);
    // A conflict can already be known at this point (onConflict fires
    // synchronously inside openAttemptSession itself, e.g. reopening a
    // stale tab whose local copy already diverged from the server) — render
    // the candidate's last-known answers read-only rather than unlocking
    // them and starting a timer as if nothing happened. 'remote' still gets
    // the submit bar (pressing it is the one thing that still works, and a
    // countdown toward the same auto-submit would add nothing); 'local' gets
    // neither, since onConflict already hid it.
    if (hasConflict === 'local') { lockQuestions(); return; }
    if (hasConflict === 'remote') { lockQuestions(); submitBarEl.hidden = false; return; }

    // A resume (never a freshly-started attempt — correctForClockSkew
    // already rescues that case) whose deadline had *already* passed before
    // this page even loaded, and which isn't already mid-finishing
    // (`pending`, handled just below): the candidate abandoned this attempt
    // and is only now reopening it, possibly hours or days later. Rather
    // than letting `startTimer`'s own first `tick()` silently auto-submit
    // the instant the page loads, show an explicit screen first — see
    // showStaleExpiryScreen's own doc for why.
    const endTime = correctForClockSkew(deadlineOf(data), data.timeLimitMinutes, session.freshlyStarted);
    if (!session.snapshot.pending && Date.now() >= endTime) {
      lockQuestions();
      const answeredCount = Object.keys(data.answers || {}).filter(id => (data.answers[id] || []).length > 0).length;
      showStaleExpiryScreen(answeredCount, (data.questions || []).length);
      // submitBarEl stays visible (submitButtonEl itself hidden) purely so
      // handleSubmit's own existing failure path — resetSubmitButton() +
      // submitErrorEl — has somewhere to actually surface a retry message;
      // the dedicated stale-expiry button above is the only one the
      // candidate can see or click.
      submitBarEl.hidden = false;
      submitButtonEl.hidden = true;
      return;
    }

    submitBarEl.hidden = false;
    startTimer(data.startedAt, data.timeLimitMinutes, () => handleSubmit({ auto: true }), session.freshlyStarted);
    if (session.snapshot.pending) { lockQuestions(); void handleSubmit({ auto: true }); }
    else void session.sync().catch(() => {});
  } catch (error) {
    clearTimeout(slowLoadTimer);
    showError(navigator.onLine ? describeStartError(error) : t('exam.noValidLocalCopy'));
  }
}

submitButtonEl.addEventListener('click', () => handleSubmit());

onAuthStateChanged(auth, (user) => {
  if (ownerUid && ownerUid !== user?.uid) { session?.stop(); clearInterval(timerInterval); questionsEl.replaceChildren(); submitBarEl.hidden = true; }
  ownerUid = user?.uid;
  if (!user) {
    if (!isDisplacementInProgress()) void attemptStorage.clear().catch(() => {});
    showError(t('common.signInFirst'));
    return;
  }
  void sessionGuard.checkNow();
  begin(user);
});
