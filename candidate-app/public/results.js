// DOM wiring for the post-submission correction/results page (Story 3.3).
// Layout deliberately mirrors the real ministry portal's own "تفاصيل
// المحاولة" (attempt details) review screen — per-question state (صحيحة/
// صحيحة جزئياً/خطأ), grade shown as "earned / possible", each selected
// option marked correct/incorrect, and a trailing "الإجابات الصحيحة هي"
// line listing the correct options — so a candidate reviewing this looks at
// something already familiar from the real exam, not a bespoke format.
//
// Reads the already-submitted Attempt doc directly (questions +
// correctAnswers + answers are all embedded in it, AD-16) and recomputes
// the per-question breakdown via exam-score.js's pure `scoreAttempt` rather
// than trusting only the persisted aggregate — both derive from the exact
// same stored data, so they always agree; recomputing here is what actually
// produces the per-question detail (the persisted `score` field is only the
// aggregate, by design — see exam-core.js's submitAttempt docstring).

import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { scoreAttempt, formatPoints } from './exam-score.js';
import { optionLetter, correctAnswerLabels, optionFeedbackLabels, explanationWithoutStaleLetters } from './option-display.js';
import { attemptStorage, snapshotOf } from './attempt-storage.js';
import { isTransientError } from './attempt-sync.js';
import { t, resolveBilingual, applyTranslations, initLangToggle } from './i18n.js';
import { functions } from './trial-functions.js';
import { ensureCurrentCandidateSession } from './candidate-session.js';
import { installCandidateSessionGuard, isDisplacementInProgress } from './session-guard.js';

applyTranslations();
initLangToggle(document.getElementById('results-lang-toggle'));

const attemptId = new URLSearchParams(location.search).get('attempt');
const sessionGuard = installCandidateSessionGuard({ auth, functions });

const trackNameEl = document.getElementById('track-name');
const loadErrorEl = document.getElementById('load-error');
const loadInfoEl = document.getElementById('load-info');
const summaryEl = document.getElementById('summary');
const questionsEl = document.getElementById('questions');

function showError(message) {
  loadErrorEl.textContent = message;
  loadErrorEl.hidden = false;
  loadInfoEl.hidden = true;
}

const bilingual = resolveBilingual;

function stateClass(fraction) {
  if (fraction >= 1) return 'correct';
  if (fraction > 0) return 'partial';
  return 'incorrect';
}

function renderSummary(trackName, score) {
  trackNameEl.textContent = trackName;
  summaryEl.innerHTML = '';

  const gradeEl = document.createElement('div');
  gradeEl.className = 'final-grade';
  // dir="ltr": "earned / possible" is a fixed-order numeric fraction — left
  // inside the page's RTL direction, the Unicode bidi algorithm can visually
  // swap the two numbers around the neutral "/" (the DOM order stays
  // correct; only the on-screen order flips), which would silently show a
  // wrong-looking score.
  gradeEl.dir = 'ltr';
  gradeEl.textContent = `${formatPoints(score.scaledOutOf20)} / 20`;
  summaryEl.appendChild(gradeEl);

  const pointsEl = document.createElement('div');
  pointsEl.className = 'points-line';
  pointsEl.dir = 'ltr';
  pointsEl.textContent = `${formatPoints(score.totalPoints)} / ${t('results.pointsSuffix', { points: formatPoints(score.maxPoints) })}`;
  summaryEl.appendChild(pointsEl);
}

function renderQuestion(question, index, questionScore) {
  const card = document.createElement('article');
  card.className = `question-card ${stateClass(questionScore.fraction)}`;

  const meta = document.createElement('div');
  meta.className = 'question-meta';

  const number = document.createElement('span');
  number.className = 'question-number';
  number.textContent = t('results.questionNumber', { number: index + 1 });
  meta.appendChild(number);

  const stateBadge = document.createElement('span');
  stateBadge.className = `state-badge ${stateClass(questionScore.fraction)}`;
  stateBadge.textContent = t(`common.state.${stateClass(questionScore.fraction)}`);
  meta.appendChild(stateBadge);

  const gradeBadge = document.createElement('span');
  gradeBadge.className = 'grade-badge';
  const gradeValue = document.createElement('span');
  gradeValue.dir = 'ltr'; // same bidi-flip guard as the summary grade — see renderSummary
  gradeValue.textContent = `${formatPoints(questionScore.pointsEarned)} / ${formatPoints(questionScore.weight)}`;
  gradeBadge.append(t('results.gradeLabel'), gradeValue);
  meta.appendChild(gradeBadge);

  card.appendChild(meta);

  const text = document.createElement('p');
  text.className = 'question-text';
  text.dir = 'auto';
  text.textContent = bilingual(question.question);
  card.appendChild(text);

  const correctSet = new Set(question.correctAnswers || []);
  const selectedSet = new Set(questionScore.selected || []);

  const optionsList = document.createElement('div');
  optionsList.className = 'options';

  (question.options || []).forEach((option, optionIndex) => {
    const isSelected = selectedSet.has(option.optionId);
    const isCorrect = correctSet.has(option.optionId);

    // Matches the real ministry portal's own review screen exactly (operator
    // instruction, 2026-09-13): only a *selected* option gets colored/marked
    // — right or wrong. An unselected option shows no color or icon even if
    // it was one of the correct answers; the "الإجابات الصحيحة هي" line
    // below is the only place that's revealed, same as their platform.
    const row = document.createElement('div');
    row.className = 'option';
    if (isSelected && isCorrect) row.classList.add('selected-correct');
    if (isSelected && !isCorrect) row.classList.add('selected-incorrect');

    const checkbox = document.createElement('span');
    checkbox.className = 'option-checkbox';
    checkbox.textContent = isSelected ? '☑' : '☐';
    row.appendChild(checkbox);

    // `optionId` is already exactly "a".."e" throughout the data model —
    // showing it as a plain letter prefix matches the real ministry portal's
    // own review-screen convention (operator reference, 2026-09-13:
    // candidature.cnc.gov.mr's Moodle-based "answernumber" labels — its
    // per-option "a. "/"b. " prefixes), and lets a candidate refer to
    // "خيار ج" unambiguously when discussing a question afterward.
    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = `${optionLetter(optionIndex)}. `;
    row.appendChild(letter);

    const span = document.createElement('span');
    span.className = 'option-text';
    span.dir = 'auto';
    span.textContent = bilingual(option.text);
    row.appendChild(span);

    if (isSelected) {
      const icon = document.createElement('span');
      icon.className = `option-icon ${isCorrect ? 'correct' : 'incorrect'}`;
      icon.textContent = isCorrect ? '✓' : '✗';
      row.appendChild(icon);
    }

    optionsList.appendChild(row);
  });
  card.appendChild(optionsList);

  const feedback = document.createElement('div');
  feedback.className = 'feedback';

  const feedbackLine = document.createElement('p');
  feedbackLine.className = 'feedback-line';
  if (questionScore.fraction >= 1) {
    feedbackLine.textContent = t('results.feedback.correct');
  } else if (questionScore.fraction > 0) {
    feedbackLine.textContent = t('results.feedback.partial');
  } else {
    feedbackLine.textContent = t('results.feedback.incorrect');
  }
  feedback.appendChild(feedbackLine);

  if (questionScore.fraction > 0 && questionScore.fraction < 1) {
    // State both reasons a partial score can happen — missing some of the
    // correct answers, and/or also picking a wrong one — since the score
    // alone doesn't make clear which applied (operator feedback, 2026-09-13:
    // a candidate who found every correct answer but also picked one wrong
    // one had no way to tell that extra pick was the reason for lost
    // points, especially before the `selected` rendering bug above was
    // fixed — even with the checkmarks now correct, saying it in words too
    // helps for a quick skim).
    const partial = document.createElement('p');
    partial.className = 'num-parts-correct';
    let text = t('results.correctChosenCount', { correct: questionScore.correctChecked, total: questionScore.n });
    if (questionScore.wrongChecked > 0) {
      const wrongPhrase = questionScore.wrongChecked === 1
        ? t('results.oneWrongAnswer')
        : t('results.nWrongAnswers', { count: questionScore.wrongChecked });
      text += t('results.alsoWrongSuffix', { wrong: wrongPhrase });
    }
    partial.textContent = text;
    feedback.appendChild(partial);
  }

  const explanationText = explanationWithoutStaleLetters(bilingual(question.explanation));
  if (explanationText) {
    const explanation = document.createElement('p');
    explanation.className = 'explanation';
    explanation.dir = 'auto';
    explanation.textContent = explanationText;
    feedback.appendChild(explanation);
  }

  for (const label of optionFeedbackLabels(question.options, question.optionFeedback, bilingual)) {
    const optionExplanation = document.createElement('p');
    optionExplanation.className = 'option-explanation';
    optionExplanation.dir = 'auto';
    optionExplanation.textContent = label;
    feedback.appendChild(optionExplanation);
  }

  const correctTexts = correctAnswerLabels(
    question.options || [],
    question.correctAnswers || [],
    bilingual,
  ).join('، ');
  if (correctTexts) {
    const rightAnswer = document.createElement('p');
    rightAnswer.className = 'right-answer';
    rightAnswer.dir = 'auto';
    rightAnswer.textContent = t('results.correctAnswersAre', { answers: correctTexts });
    feedback.appendChild(rightAnswer);
  }

  card.appendChild(feedback);
  return card;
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
  if (!attemptId) {
    showError(t('results.attemptNotSpecified'));
    return;
  }

  // On a weak connection, loading the attempt/score can legitimately take a
  // long time without ever actually failing — until now this screen just
  // spun with no feedback and no way out short of the Candidate guessing to
  // manually reload (operator feedback, 2026-09-12: "stuck loading screen"
  // / "confusing" on slow connections, same fix already applied to
  // exam.html/trial.html). This doesn't assume failure — it only adds a
  // hint plus an actual reload button once the wait has gone on a while.
  const slowLoadTimer = setTimeout(() => {
    if (loadInfoEl.hidden || document.getElementById('slow-load-hint')) return;
    const hint = document.createElement('p');
    hint.id = 'slow-load-hint';
    hint.textContent = t('results.slowLoad');
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.textContent = t('common.reload');
    retryButton.addEventListener('click', () => location.reload());
    loadInfoEl.append(hint, retryButton);
  }, 8000);

  try {
    let attempt;
    let fromCache = false;
    await attemptStorage.setOwner(user.uid).catch(() => {});
    const cachedResult = async () => (await attemptStorage.list(user.uid)).find(s => s.attemptId === attemptId && s.resultsLoaded && s.data.status === 'completed')?.data;
    if (!navigator.onLine) {
      attempt = await cachedResult(); fromCache = true;
    } else {
      try {
        const attemptSnap = await getDoc(doc(db, 'attempts', attemptId));
        attempt = attemptSnap.exists() ? attemptSnap.data() : null;
      } catch (error) {
        if (!isTransientError(error)) throw error;
        attempt = await cachedResult(); fromCache = true;
      }
    }
    if (auth.currentUser?.uid !== user.uid) return;
    if (!attempt) {
      showError(t('results.attemptNotFound'));
      return;
    }

    if (attempt.candidateUid !== user.uid) {
      showError(t('results.otherCandidate'));
      return;
    }
    if (attempt.isTrial) { showError(t('results.trialNotGraded')); return; }

    if (attempt.status !== 'completed') {
      const mode = attempt.attemptKind === 'final_exam' ? '&mode=final' : '';
      location.href = `./exam.html?track=${encodeURIComponent(attempt.trackId)}${mode}`;
      return;
    }

    if (!fromCache) {
      try {
        if (await attemptStorage.isTrusted(user.uid)) {
          const old = (await attemptStorage.list(user.uid)).find(s => s.attemptId === attemptId);
          await attemptStorage.save({ ...snapshotOf(user.uid, attemptId, attempt), resultsLoaded: true }, old?.revision ?? null);
        }
      } catch { /* Results remain readable online if private storage is unavailable. */ }
    }
    const baseTrackName = !fromCache ? await loadTrackName(attempt.trackId) : attempt.trackId;
    // مراجعة خاصة (chapter-review) attempts share this same correction view
    // with real exam attempts (2026-09-14) — label which one this is, same
    // as the "previous tries" list on the status page already does, so a
    // candidate can't mistake a 10-question chapter drill for a full mock
    // exam result.
    const trackName = attempt.isChapterReview
      ? t('results.chapterReviewDash', { track: baseTrackName, category: attempt.category })
      : attempt.attemptKind === 'final_exam'
        ? t('results.finalExamDash', { track: baseTrackName })
        : baseTrackName;
    if (auth.currentUser?.uid !== user.uid) return;
    const score = scoreAttempt(attempt.questions || [], attempt.answers || {});

    loadInfoEl.hidden = true;
    renderSummary(trackName, score);

    questionsEl.innerHTML = '';
    (attempt.questions || []).forEach((question, index) => {
      questionsEl.appendChild(renderQuestion(question, index, score.perQuestion[index]));
    });
  } catch (error) {
    console.error('Failed to load attempt results', error);
    showError(t('results.loadFailed'));
  } finally {
    // Every path above either returns early, completes, or throws — none of
    // them loop back to keep waiting, so clearing here on the way out is
    // always correct, including the silent "account switched mid-load"
    // bail-out (whatever begin() call follows for the new user owns its own
    // timer).
    clearTimeout(slowLoadTimer);
  }
}

onAuthStateChanged(auth, (user) => {
  summaryEl.replaceChildren(); questionsEl.replaceChildren(); trackNameEl.textContent = '';
  if (!user) {
    if (!isDisplacementInProgress()) void attemptStorage.clear().catch(() => {});
    showError(t('common.signInFirst'));
    return;
  }
  void (async () => {
    try {
      // Firestore protects attempts with the current single-device session.
      // Establish/refresh it before the first results read instead of racing
      // that read against the background guard (Safari/WhatsApp frequently
      // exposed the race as a generic result-load failure).
      await ensureCurrentCandidateSession({ auth, functions });
      if (auth.currentUser?.uid !== user.uid) return;
      await sessionGuard.checkNow();
      if (auth.currentUser?.uid !== user.uid || isDisplacementInProgress()) return;
      await begin(user);
    } catch (error) {
      const state = await sessionGuard.checkNow();
      if (state === 'displaced') return;
      console.error('Failed to establish results session', error);
      showError(t('results.loadFailed'));
    }
  })();
});
