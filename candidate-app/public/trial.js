// DOM wiring for the free-trial page. Reuses exam-core.js's
// queueSaveAnswer/submitAttempt unchanged (neither touches the `questions`
// collection — see trial-core.js's header comment for why the draw itself
// had to move server-side instead). Deliberately has no manual submit
// button: the whole point of the trial is that it ends on its own, at the
// 1-minute mark the Cloud Function fixed on the attempt document, not when
// the visitor decides to stop.
//
// Expects `?track={trackId}` in the URL (the sign-in screen's per-Track
// "تجربة مجانية" buttons each link here with one) — same convention as
// exam.html?track=, no separate picker page.

import { signOut, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { functions } from './trial-functions.js';
import { deadlineOf, correctForClockSkew, attemptStorage } from './attempt-storage.js';
import { openAttemptSession } from './attempt-session.js';
import { startOrResumeTrial, StartTrialError } from './trial-core.js';
import { formatPoints } from './exam-score.js';
import { optionLetter } from './option-display.js';
import { t, resolveBilingual, applyTranslations, initLangToggle } from './i18n.js';
import { createTrackLanguageTargetResolver } from './track-language.js';

applyTranslations();

const trackId = new URLSearchParams(location.search).get('track');
initLangToggle(document.getElementById('trial-lang-toggle'), {
  resolveTarget: createTrackLanguageTargetResolver({ auth, db, trackId }),
});

const trackNameEl = document.getElementById('track-name');
const timerEl = document.getElementById('timer');
const loadErrorEl = document.getElementById('load-error');
const loadInfoEl = document.getElementById('load-info');
const questionsEl = document.getElementById('questions');
const lockScreenEl = document.getElementById('lock-screen');
const lockProgressEl = document.getElementById('lock-progress');

let timerInterval = null;
let currentAttemptId = null;
let totalQuestions = 0;
const answeredQuestionIds = new Set();
let locking = false;
let session;

function showError(message) {
  loadErrorEl.textContent = message;
  loadErrorEl.hidden = false;
  loadInfoEl.hidden = true;
}

function describeStartError(error) {
  switch (error?.code) {
    case 'failed-precondition':
      return t('trial.notAvailable');
    case 'invalid-argument':
      return t('trial.chooseFromHome');
    default:
      console.error('startOrResumeTrial failed', error);
      return t('trial.startFailed');
  }
}

const bilingual = resolveBilingual;

async function loadTrackName(id) {
  try {
    const trackSnap = await getDoc(doc(db, 'tracks', id));
    if (!trackSnap.exists()) return id;
    return bilingual(trackSnap.data()?.name) || id;
  } catch {
    return id;
  }
}

/** Same hour-boundary convention as exam.js's formatSeconds — see its own
 * comment. The trial's own countdown never reaches an hour in practice, so
 * this only matters for consistency if that ever changes. */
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

/** Same client-side-countdown shape as exam.js's startTimer — see that
 * file's own comment for the accepted "enforces nothing server-side, only
 * in this tab" trade-off. Here it doesn't matter for fairness the way it
 * does for a paid attempt (there's nothing to gain by stalling a free
 * trial), it's purely a UI countdown; the Cloud Function already fixed
 * `timeLimitMinutes` at 1 server-side when the trial was created. */
// `freshlyStarted` guards against the device's own clock being wrong — see
// exam.js's identical fix (operator report, 2026-09-16).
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
  text.dir = 'auto';
  text.textContent = bilingual(question.question);
  card.appendChild(text);

  const optionsList = document.createElement('div');
  optionsList.className = 'options';

  const selected = new Set(savedAnswers?.[question.questionId] || []);
  if (selected.size > 0) answeredQuestionIds.add(question.questionId);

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
      if (selected.size > 0) {
        answeredQuestionIds.add(question.questionId);
      } else {
        answeredQuestionIds.delete(question.questionId);
      }
      try {
        await session.edit(question.questionId, Array.from(selected));
        saveIndicator.textContent = '';
        setTimeout(() => {
          saveIndicator.textContent = '';
        }, 1500);
      } catch (error) {
        card.refreshAnswers(session.snapshot.data.answers);
        console.error('saveAnswer failed', error);
        saveIndicator.textContent = t('exam.saveAnswerFailed');
      }
    });

    // `optionId` is already exactly "a".."e" throughout the data model —
    // showing it as a plain letter prefix matches the real ministry portal's
    // own review-screen convention (operator reference, 2026-09-13:
    // candidature.cnc.gov.mr's Moodle-based "answernumber" labels).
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
    if (selected.size) answeredQuestionIds.add(question.questionId);
    else answeredQuestionIds.delete(question.questionId);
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

function lockQuestions() {
  questionsEl.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.disabled = true;
  });
}

/** Shows the paywall overlay. Deliberately never surfaces a score — per the
 * product decision behind this feature, the trial is meant to leave the
 * visitor curious about how they'd have done, not tell them. `answered`/
 * `total` come from local state (this session's own render + change
 * events), not a re-fetch — accurate for the only case that matters (the
 * tab that just lived through the trial); a returning visitor who already
 * used their trial in a past session sees a generic message instead, since
 * this module has no local memory of that earlier session's progress. */
function showLockScreen({ answered, total } = {}) {
  if (typeof answered === 'number' && typeof total === 'number' && total > 0) {
    lockProgressEl.textContent = t('trial.answeredOf', { answered, total });
  } else {
    lockProgressEl.textContent = t('trial.alreadyUsed');
  }
  lockScreenEl.hidden = false;

  // The trial is over either way (just expired, or already used on a
  // previous visit) — sign the anonymous session out now rather than
  // leaving it persisted. Without this, a visitor navigating to index.html
  // afterward would still look "signed in" there (onAuthStateChanged
  // doesn't distinguish anonymous from a real candidate), landing on the
  // empty status view instead of the sign-in form they need once they
  // actually have a real account. Fire-and-forget: nothing on this screen
  // depends on the sign-out completing.
  // Keep the anonymous owner until pending completion reaches the server.
}

async function handleExpire() {
  if (locking || !currentAttemptId) return;
  locking = true;
  lockQuestions();
  showLockScreen({ answered: answeredQuestionIds.size, total: totalQuestions });
  try {
    await session.submit();
  } catch (error) {
    // Even if the submit call fails (network blip, already submitted by a
    // duplicate tick), still show the lock screen — the countdown reaching
    // zero is itself the trial ending from the visitor's perspective; they
    // should never see a broken/frozen exam page.
    console.error('trial submitAttempt failed', error);
    locking = false;
  }
}

async function begin() {
  loadInfoEl.hidden = false;
  loadErrorEl.hidden = true;

  if (!trackId) {
    showError(t('trial.chooseFromHome'));
    return;
  }

  // On a weak connection, startOrResumeTrial's Cloud Function round-trip can
  // legitimately take a long time without ever actually failing — until now
  // this screen just spun with no feedback and no way out short of the
  // Candidate guessing to manually reload (operator feedback, 2026-09-12:
  // "stuck loading screen" / "confusing" on slow connections). This doesn't
  // assume failure (the request may still complete normally) — it only adds
  // a hint plus an actual reload button once the wait has gone on a while,
  // instead of silence.
  const slowLoadTimer = setTimeout(() => {
    if (loadInfoEl.hidden || document.getElementById('slow-load-hint')) return;
    const hint = document.createElement('p');
    hint.id = 'slow-load-hint';
    hint.textContent = t('trial.slowPrepare');
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.textContent = t('common.reload');
    retryButton.addEventListener('click', () => location.reload());
    loadInfoEl.append(hint, retryButton);
  }, 8000);

  trackNameEl.textContent = t('trial.simulationDash', { name: trackId });
  if (navigator.onLine) void loadTrackName(trackId).then(name => { trackNameEl.textContent = t('trial.simulationDash', { name }); });

  try {
    // Restore persisted Auth before looking up an already-authorized trial.
    await auth.authStateReady();
    let initial;
    if (!auth.currentUser) initial = await startOrResumeTrial({ auth, db, functions, trackId });
    const user = auth.currentUser;
    session = await openAttemptSession({ user, db, trackId, isTrial: true,
      isCurrentUser: () => auth.currentUser?.uid === user.uid,
      start: () => initial || startOrResumeTrial({ auth, db, functions, trackId }),
      onConflict: message => { lockQuestions(); showError(message); },
      onReconciled: reconcileAnswers,
      onCompleted: async () => {
        if (auth.currentUser?.uid !== user.uid) return;
        showLockScreen();
        if (user.isAnonymous) {
          await attemptStorage.clear().catch(() => {});
          if (auth.currentUser?.uid === user.uid) await signOut(auth);
        }
      } });
    if (auth.currentUser?.uid !== user.uid) { session.stop(); return; }
    const { attemptId, data } = session.snapshot;
    currentAttemptId = attemptId;
    totalQuestions = (data.questions || []).length;

    if (data.status !== 'in_progress') {
      clearTimeout(slowLoadTimer);
      loadInfoEl.hidden = true;
      const answeredCount = Object.keys(data.answers || {}).filter(
        (key) => (data.answers[key] || []).length > 0
      ).length;
      showLockScreen({ answered: answeredCount, total: totalQuestions });
      return;
    }

    clearTimeout(slowLoadTimer);
    loadInfoEl.hidden = true;
    renderQuestions(data.questions || [], data.answers || {}, attemptId);
    startTimer(data.startedAt, data.timeLimitMinutes, handleExpire, session.freshlyStarted);
    if (session.snapshot.pending) void handleExpire();
    else void session.sync().catch(() => {});
  } catch (error) {
    clearTimeout(slowLoadTimer);
    if (error instanceof StartTrialError) {
      showError(describeStartError(error));
    } else {
      console.error('trial begin failed', error);
      showError(t('trial.startFailed'));
    }
  }
}

// es-module-shims can evaluate this module alongside the browser's native
// module loader on some clients. Starting twice races two anonymous sign-ins:
// one attempt renders, then the other Auth identity makes that attempt fail
// its owner rule. Keep the boot marker on globalThis so it is shared even
// when two separate module instances are evaluated.
if (!globalThis.__mauriExamTrialBoot) {
  globalThis.__mauriExamTrialBoot = begin();
}

onAuthStateChanged(auth, user => {
  if (session && user?.uid !== session.snapshot.uid) {
    session.stop(); clearInterval(timerInterval); questionsEl.replaceChildren();
    void attemptStorage.setOwner(user?.uid || null).catch(() => {});
  }
});
