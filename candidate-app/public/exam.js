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
import { startOrResumeAttempt, queueSaveAnswer, submitAttempt } from './exam-core.js';
import { formatPoints } from './exam-score.js';

const trackId = new URLSearchParams(location.search).get('track');

const trackNameEl = document.getElementById('track-name');
const timerEl = document.getElementById('timer');
const loadErrorEl = document.getElementById('load-error');
const loadInfoEl = document.getElementById('load-info');
const questionsEl = document.getElementById('questions');
const submitBarEl = document.getElementById('submit-bar');
const submitButtonEl = document.getElementById('submit-button');
const submitErrorEl = document.getElementById('submit-error');

let timerInterval = null;
let currentAttemptId = null;
let submitting = false;
let confirmingSubmit = false;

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
      return 'انتهت صلاحية النافذة الزمنية للوصول إلى هذا المسار. لا يمكنك بدء محاولة جديدة.';
    case 'no-attempt-credits':
      return 'لقد استنفدت عدد المحاولات المتاحة لهذا المسار. لا يمكنك بدء محاولة جديدة.';
    case 'not-active':
      return 'حسابك غير مفعل لهذا المسار.';
    case 'track-not-found':
      return 'هذا المسار غير موجود.';
    case 'invalid-activation':
      return 'بيانات التفعيل الخاصة بحسابك غير صالحة. الرجاء التواصل مع الإدارة.';
    case 'no-quota-configured':
    case 'insufficient-question-bank':
      return 'هذا المسار غير جاهز حالياً لبدء محاولة. الرجاء التواصل مع الإدارة.';
    default:
      console.error('startOrResumeAttempt failed', error);
      return 'تعذر بدء المحاولة. الرجاء المحاولة مرة أخرى لاحقاً.';
  }
}

/** Renders whichever language variant is present, `ar` preferred (matches
 * status.js's getTrackName fallback pattern) — this story doesn't add a
 * language toggle (deferred-work.md: candidate-app is Arabic-only chrome
 * today across every existing screen). */
function bilingual(map) {
  return map?.ar || map?.fr || '';
}

function formatSeconds(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Countdown computed purely client-side from `startedAt` + the Track's
 * `timeLimitMinutes` (AD-5's target design, AD-16's accepted v1 gap: this
 * enforces nothing server-side, only in this tab) — re-derived fresh on
 * every page load/resume so it naturally reflects elapsed time even across
 * a reload. Story 3.3: hitting zero now calls `onExpire` exactly once
 * (auto-submit), instead of just freezing at 00:00.
 */
function startTimer(startedAt, timeLimitMinutes, onExpire) {
  if (timerInterval) clearInterval(timerInterval);
  const startDate = typeof startedAt?.toDate === 'function' ? startedAt.toDate() : new Date();
  const endTime = startDate.getTime() + timeLimitMinutes * 60 * 1000;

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

  tick();
  timerInterval = setInterval(tick, 1000);
}

function renderQuestion(question, index, savedAnswers, attemptId) {
  const card = document.createElement('article');
  card.className = 'question-card';

  const meta = document.createElement('div');
  meta.className = 'question-meta';
  const number = document.createElement('span');
  number.className = 'question-number';
  number.textContent = `${index + 1}.`;
  meta.appendChild(number);
  if (question.category) {
    const badge = document.createElement('span');
    badge.className = 'category-badge';
    badge.textContent = question.category;
    meta.appendChild(badge);
  }
  if (typeof question.weight === 'number') {
    const weightBadge = document.createElement('span');
    weightBadge.className = 'weight-badge';
    weightBadge.textContent = `${formatPoints(question.weight)} نقطة`;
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

  (question.options || []).forEach((option) => {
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
        await queueSaveAnswer(db, attemptId, question.questionId, Array.from(selected));
        saveIndicator.textContent = 'تم الحفظ';
        setTimeout(() => {
          saveIndicator.textContent = '';
        }, 1500);
      } catch (error) {
        console.error('saveAnswer failed', error);
        saveIndicator.textContent = 'تعذر حفظ الإجابة. الرجاء المحاولة مرة أخرى.';
      }
    });

    const span = document.createElement('span');
    span.dir = 'auto';
    span.textContent = bilingual(option.text);

    label.appendChild(input);
    label.appendChild(span);
    optionsList.appendChild(label);
  });

  card.appendChild(optionsList);
  card.appendChild(saveIndicator);
  return card;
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
  submitButtonEl.textContent = 'إنهاء المحاولة';
  submitButtonEl.classList.remove('confirm');
  submitButtonEl.disabled = false;
}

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
    submitButtonEl.textContent = 'اضغط مرة أخرى للتأكيد';
    submitButtonEl.classList.add('confirm');
    return;
  }

  submitting = true;
  submitErrorEl.hidden = true;
  submitButtonEl.disabled = true;
  submitButtonEl.textContent = 'جارٍ الإنهاء…';
  lockQuestions();

  try {
    await submitAttempt({ user: auth.currentUser, db, attemptId: currentAttemptId });
    location.href = `./results.html?attempt=${encodeURIComponent(currentAttemptId)}`;
  } catch (error) {
    console.error('submitAttempt failed', error);
    submitting = false;
    resetSubmitButton();
    submitErrorEl.textContent = 'تعذر إنهاء المحاولة. الرجاء المحاولة مرة أخرى.';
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
  if (!trackId) {
    showError('لم يتم تحديد المسار. الرجاء العودة والمحاولة عبر رابط صحيح.');
    return;
  }

  loadInfoEl.hidden = false;
  loadErrorEl.hidden = true;

  trackNameEl.textContent = await loadTrackName(trackId);

  try {
    // Resume-first (Code Map): the same drawn/shuffled snapshot and
    // previously-saved `answers` reappear unchanged on reload — this never
    // performs a fresh draw or creates a second attempts/{id} document for
    // an already-in-progress Candidate+Track pair.
    const { attemptId, data } = await startOrResumeAttempt({ user, db, trackId });

    if (data.status !== 'in_progress') {
      // Already completed (e.g. a stale/shared link) — nothing left to take,
      // point straight at the correction view instead of re-rendering a
      // locked, uneditable question list.
      location.href = `./results.html?attempt=${encodeURIComponent(attemptId)}`;
      return;
    }

    loadInfoEl.hidden = true;
    currentAttemptId = attemptId;
    renderQuestions(data.questions || [], data.answers || {}, attemptId);
    submitBarEl.hidden = false;
    startTimer(data.startedAt, data.timeLimitMinutes, () => handleSubmit({ auto: true }));
  } catch (error) {
    showError(describeStartError(error));
  }
}

submitButtonEl.addEventListener('click', () => handleSubmit());

onAuthStateChanged(auth, (user) => {
  if (!user) {
    showError('الرجاء تسجيل الدخول أولاً من الصفحة الرئيسية.');
    return;
  }
  begin(user);
});
