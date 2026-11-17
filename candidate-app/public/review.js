// DOM wiring for مراجعة خاصة (chapter-focused free practice, 2026-09-14).
// Same split/conventions as exam.js (business logic in exam-core.js/
// exam-draw.js, DOM here) — most of the exam-taking machinery below
// (renderQuestion/startTimer/handleSubmit/reconcileAnswers) is a deliberate
// near-duplicate of exam.js's own, per this project's AD-7 convention
// (small helpers are duplicated across pages rather than shared) — the only
// real difference is the picker phase before a session starts, and calling
// startChapterReview instead of startOrResumeAttempt.
//
// Expects `?track={trackId}` in the URL, same convention as exam.html.
// Assumes the Candidate is already signed in.

import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { startChapterReview } from './exam-core.js';
import { formatPoints } from './exam-score.js';
import { optionLetter } from './option-display.js';
import { deadlineOf, correctForClockSkew, attemptStorage } from './attempt-storage.js';
import { openAttemptSession } from './attempt-session.js';
import { t, resolveBilingual, applyTranslations, initLangToggle } from './i18n.js';
import { categoryPoolsFromTrack } from './review-access.js';
import { createTrackLanguageTargetResolver } from './track-language.js';
import { functions } from './trial-functions.js';
import { installCandidateSessionGuard, isDisplacementInProgress } from './session-guard.js';

applyTranslations();

const trackId = new URLSearchParams(location.search).get('track');
initLangToggle(document.getElementById('review-lang-toggle'), {
  resolveTarget: createTrackLanguageTargetResolver({ auth, db, trackId }),
});

const trackNameEl = document.getElementById('track-name');
const timerEl = document.getElementById('timer');
const loadErrorEl = document.getElementById('load-error');
const loadInfoEl = document.getElementById('load-info');
const pickerEl = document.getElementById('picker');
const categoryListEl = document.getElementById('category-list');
const countStepEl = document.getElementById('count-step');
const countSelectEl = document.getElementById('count-select');
const startReviewButtonEl = document.getElementById('start-review-button');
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
let ownerUid;
const sessionGuard = installCandidateSessionGuard({
  auth, functions,
  beforeDisplacement: async () => { await session?.stopForDisplacement?.(); },
});
let trackDisplayName = '';
// Set once by onConflict, to the conflict's own type ('local'/'remote') —
// see exam.js's identical fix (operator report, 2026-09-16).
let hasConflict = false;

function showError(message) {
  loadErrorEl.textContent = message;
  loadErrorEl.hidden = false;
  loadInfoEl.hidden = true;
  pickerEl.hidden = true;
}

/**
 * Maps a `StartAttemptError`/`DrawError` code to a localized message — same
 * shape as exam.js's own `describeStartError`, adapted for the codes this
 * flow can actually hit (no `no-attempt-credits`: مراجعة خاصة never checks
 * credits at all).
 */
function describeStartError(error) {
  switch (error?.code) {
    case 'access-window-expired':
      return t('review.startError.accessWindowExpired');
    case 'not-active':
      return t('review.startError.notActive');
    case 'track-not-found':
      return t('review.startError.trackNotFound');
    case 'invalid-activation':
      return t('review.startError.invalidActivation');
    case 'no-quota-configured':
      return t('review.startError.countTooLow');
    case 'insufficient-question-bank':
      return t('review.startError.countTooHigh');
    default:
      console.error('startChapterReview failed', error);
      return t('review.startError.generic');
  }
}

const bilingual = resolveBilingual;

/** Same hour-boundary convention as exam.js's formatSeconds — see its own
 * comment. A مراجعة خاصة session is usually well under an hour, but a large
 * chosen question count can still cross it. */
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

// `freshlyStarted` guards against the device's own clock being wrong — see
// exam.js's identical fix (operator report, 2026-09-16). مراجعة خاصة never
// has a resume path at all (startChapterReview always creates fresh), so
// this is effectively always true here, but the parameter stays explicit
// for symmetry with exam.js/trial.js and in case that ever changes.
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

function renderQuestion(question, index, savedAnswers) {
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
  text.dir = 'auto';
  text.textContent = bilingual(question.question);
  card.appendChild(text);

  const optionsList = document.createElement('div');
  optionsList.className = 'options';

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
      try {
        await session.edit(question.questionId, Array.from(selected));
        // No "Saved"/"Will send later" flicker on success — same fix as
        // exam.js, matching trial.js's already-quieter pattern (see its own
        // comment for the underlying design reasoning).
        saveIndicator.textContent = '';
      } catch (error) {
        card.refreshAnswers(session.snapshot.data.answers);
        console.error('saveAnswer failed', error);
        saveIndicator.textContent = t('review.saveAnswerFailed');
      }
    });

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

function renderQuestions(questions, savedAnswers) {
  questionsEl.innerHTML = '';
  questions.forEach((question, index) => {
    questionsEl.appendChild(renderQuestion(question, index, savedAnswers));
  });
}

function lockQuestions() {
  questionsEl.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.disabled = true;
  });
}

function resetSubmitButton() {
  confirmingSubmit = false;
  submitButtonEl.textContent = t('review.finish');
  submitButtonEl.classList.remove('confirm');
  submitButtonEl.disabled = false;
}

/** Same fix as exam.js's identical function — see its own doc. Even though
 * startChapterReview itself never resumes server-side, openAttemptSession's
 * local-cache lookup can still hand back a stale, already-expired session
 * from an abandoned tab/device before ever calling it. */
function showStaleExpiryScreen(answeredCount, totalCount) {
  staleExpiryTextEl.textContent = t('review.timeUpWhileAway', { answered: answeredCount, total: totalCount });
  staleExpiryScreenEl.hidden = false;
}

staleExpirySubmitButtonEl.addEventListener('click', async () => {
  staleExpirySubmitButtonEl.disabled = true;
  await handleSubmit({ auto: true });
  staleExpirySubmitButtonEl.disabled = false;
});

async function handleSubmit({ auto = false } = {}) {
  if (submitting || !currentAttemptId) return;

  if (!auto && !confirmingSubmit) {
    confirmingSubmit = true;
    submitButtonEl.textContent = t('review.confirmFinish');
    submitButtonEl.classList.add('confirm');
    return;
  }

  submitting = true;
  submitErrorEl.hidden = true;
  submitButtonEl.disabled = true;
  submitButtonEl.textContent = t('review.finishing');
  lockQuestions();

  try {
    await session.submit();
    if (session.snapshot.data.status !== 'completed') throw new Error('pending');
  } catch (error) {
    console.error('submitAttempt failed', error);
    submitting = false;
    // A 'local' conflict already showed its own accurate, actionable message
    // (reload the page) via onConflict/lockQuestions — see exam.js's
    // identical fix. 'remote' no longer blocks submit at all, so reaching
    // this catch block with hasConflict === 'remote' means something else
    // genuinely failed and the generic retry message below is accurate.
    if (hasConflict === 'local') return;
    resetSubmitButton();
    confirmingSubmit = true;
    submitButtonEl.textContent = t('review.retryFinish');
    submitErrorEl.textContent = t('review.finishInFlight');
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

/**
 * Loads the chapter counts already published on the Track document. Keeping
 * this lightweight is important on mobile connections: the picker must not
 * download the complete question bank merely to list its chapters.
 */
async function loadCategoryPools(id) {
  const trackSnap = await getDoc(doc(db, 'tracks', id));
  if (!trackSnap.exists()) throw new Error('track-not-found');
  const track = trackSnap.data();
  return { track, byCategory: categoryPoolsFromTrack(track) };
}

/** [10, 20, 30] capped to what's actually available, plus the full
 * available count itself if it isn't already one of those — so a small
 * chapter still gets at least one workable option, and a large chapter
 * still gets an explicit "all of it" choice. */
function buildCountOptions(available) {
  const options = [10, 20, 30].filter((n) => n <= available);
  if (available > 0 && !options.includes(available)) options.push(available);
  return options;
}

function renderCategoryPicker(byCategory) {
  categoryListEl.innerHTML = '';
  countStepEl.hidden = true;
  let selectedCategory = null;
  let selectedButton = null;

  [...byCategory.entries()].forEach(([category, count]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-button';
    button.setAttribute('aria-pressed', 'false');

    const label = document.createElement('span');
    label.textContent = category;
    button.appendChild(label);

    button.addEventListener('click', () => {
      if (selectedButton) selectedButton.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-pressed', 'true');
      selectedButton = button;
      selectedCategory = category;

      countSelectEl.innerHTML = '';
      buildCountOptions(count).forEach((n) => {
        const option = document.createElement('option');
        option.value = String(n);
        option.textContent = n === count ? t('review.allAvailable') : t('review.questionCountLabel', { n });
        countSelectEl.appendChild(option);
      });
      countStepEl.hidden = false;
      countStepEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });

    categoryListEl.appendChild(button);
  });

  startReviewButtonEl.onclick = () => {
    if (!selectedCategory) return;
    const count = Number.parseInt(countSelectEl.value, 10);
    if (!Number.isInteger(count) || count <= 0) return;
    startReviewButtonEl.disabled = true;
    beginReviewSession(auth.currentUser, selectedCategory, count).catch(() => {
      startReviewButtonEl.disabled = false;
    });
  };
}

async function beginReviewSession(user, category, count) {
  pickerEl.hidden = true;
  loadInfoEl.hidden = false;
  loadErrorEl.hidden = true;
  trackNameEl.textContent = t('review.dashCategory', { track: trackDisplayName, category });

  // Same slow-connection hint as exam.html's own (operator feedback,
  // 2026-09-12) — startChapterReview's draw round-trip can legitimately
  // take a while on a weak connection without ever actually failing.
  const slowLoadTimer = setTimeout(() => {
    if (loadInfoEl.hidden || document.getElementById('slow-load-hint')) return;
    const hint = document.createElement('p');
    hint.id = 'slow-load-hint';
    hint.textContent = t('review.slowLoad');
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.textContent = t('common.reload');
    retryButton.addEventListener('click', () => location.reload());
    loadInfoEl.append(hint, retryButton);
  }, 8000);

  try {
    session = await openAttemptSession({ user, db, trackId, isChapterReview: true, category,
      isCurrentUser: () => auth.currentUser?.uid === user.uid,
      start: () => startChapterReview({ user, db, trackId, category, count }),
      // `session.stop()` before navigating away in both branches below — see
      // exam.js's identical fix (operator report, 2026-09-15): otherwise
      // openAttemptSession's own `beforeunload` guard is still attached the
      // moment `location.href` starts the navigation, and can fire the
      // browser's native "leave this page?" prompt right as the candidate
      // finishes a مراجعة خاصة session.
      onCompleted: s => { if (auth.currentUser?.uid === user.uid) { session.stop(); location.href = `./results.html?attempt=${encodeURIComponent(s.attemptId)}`; } },
      onReconciled: reconcileAnswers,
      // Also hides the submit bar entirely — no dead-end "retry" button (see
      // exam.js's identical fix).
      // Hides the submit bar only for 'local' — see exam.js's identical fix.
      onConflict: (message, type) => { hasConflict = type; lockQuestions(); showError(message); if (type === 'local') submitBarEl.hidden = true; } });
    if (auth.currentUser?.uid !== user.uid) { session.stop(); return; }
    const { attemptId, data } = session.snapshot;

    if (data.status !== 'in_progress') {
      clearTimeout(slowLoadTimer);
      session.stop();
      location.href = `./results.html?attempt=${encodeURIComponent(attemptId)}`;
      return;
    }

    clearTimeout(slowLoadTimer);
    loadInfoEl.hidden = true;
    currentAttemptId = attemptId;
    renderQuestions(data.questions || [], data.answers || {});
    // A conflict can already be known at this point — see exam.js's
    // identical fix.
    if (hasConflict === 'local') { lockQuestions(); return; }
    if (hasConflict === 'remote') { lockQuestions(); submitBarEl.hidden = false; return; }

    // Same fix as exam.js's identical check — see showStaleExpiryScreen's
    // own doc for why this needs an explicit confirm instead of a silent
    // auto-submit on load.
    const endTime = correctForClockSkew(deadlineOf(data), data.timeLimitMinutes, session.freshlyStarted);
    if (!session.snapshot.pending && Date.now() >= endTime) {
      lockQuestions();
      const answeredCount = Object.keys(data.answers || {}).filter(id => (data.answers[id] || []).length > 0).length;
      showStaleExpiryScreen(answeredCount, (data.questions || []).length);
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
    showError(navigator.onLine ? describeStartError(error) : t('review.noValidLocalCopy'));
    throw error;
  }
}

async function begin(user) {
  if (!trackId) {
    showError(t('common.trackNotSpecified'));
    return;
  }

  loadInfoEl.hidden = false;
  loadErrorEl.hidden = true;
  pickerEl.hidden = true;

  try {
    const { track, byCategory } = await loadCategoryPools(trackId);
    if (auth.currentUser?.uid !== user.uid) return;
    trackDisplayName = bilingual(track.name) || trackId;
    trackNameEl.textContent = t('review.dashPlain', { track: trackDisplayName });

    if (byCategory.size === 0) {
      showError(t('review.noCategoriesAvailable'));
      return;
    }

    loadInfoEl.hidden = true;
    renderCategoryPicker(byCategory);
    pickerEl.hidden = false;
  } catch (error) {
    console.error('loadCategoryPools failed', error);
    showError(navigator.onLine ? t('review.loadCategoriesFailed') : t('review.offlineNoCategoriesView'));
  }
}

submitButtonEl.addEventListener('click', () => handleSubmit());

onAuthStateChanged(auth, (user) => {
  if (ownerUid && ownerUid !== user?.uid) { session?.stop(); clearInterval(timerInterval); questionsEl.replaceChildren(); submitBarEl.hidden = true; pickerEl.hidden = true; }
  ownerUid = user?.uid;
  if (!user) {
    if (!isDisplacementInProgress()) void attemptStorage.clear().catch(() => {});
    showError(t('common.signInFirst'));
    return;
  }
  void sessionGuard.checkNow();
  begin(user);
});
