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
import { scoreAttempt, describeQuestionState, formatPoints } from './exam-score.js';

const attemptId = new URLSearchParams(location.search).get('attempt');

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

function bilingual(map) {
  return map?.ar || map?.fr || '';
}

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
  pointsEl.textContent = `${formatPoints(score.totalPoints)} / ${formatPoints(score.maxPoints)} نقطة`;
  summaryEl.appendChild(pointsEl);
}

function renderQuestion(question, index, questionScore) {
  const card = document.createElement('article');
  card.className = `question-card ${stateClass(questionScore.fraction)}`;

  const meta = document.createElement('div');
  meta.className = 'question-meta';

  const number = document.createElement('span');
  number.className = 'question-number';
  number.textContent = `السؤال ${index + 1}`;
  meta.appendChild(number);

  const stateBadge = document.createElement('span');
  stateBadge.className = `state-badge ${stateClass(questionScore.fraction)}`;
  stateBadge.textContent = describeQuestionState(questionScore.fraction);
  meta.appendChild(stateBadge);

  const gradeBadge = document.createElement('span');
  gradeBadge.className = 'grade-badge';
  const gradeValue = document.createElement('span');
  gradeValue.dir = 'ltr'; // same bidi-flip guard as the summary grade — see renderSummary
  gradeValue.textContent = `${formatPoints(questionScore.pointsEarned)} / ${formatPoints(questionScore.weight)}`;
  gradeBadge.append('الدرجة: ', gradeValue);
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

  (question.options || []).forEach((option) => {
    const isSelected = selectedSet.has(option.optionId);
    const isCorrect = correctSet.has(option.optionId);

    const row = document.createElement('div');
    row.className = 'option';
    if (isSelected && isCorrect) row.classList.add('selected-correct');
    if (isSelected && !isCorrect) row.classList.add('selected-incorrect');
    if (!isSelected && isCorrect) row.classList.add('missed-correct');

    const checkbox = document.createElement('span');
    checkbox.className = 'option-checkbox';
    checkbox.textContent = isSelected ? '☑' : '☐';
    row.appendChild(checkbox);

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
    feedbackLine.textContent = 'إجابتك صحيحة.';
  } else if (questionScore.fraction > 0) {
    feedbackLine.textContent = 'إجابتك صحيحة جزئياً.';
  } else {
    feedbackLine.textContent = 'إجابتك غير صحيحة.';
  }
  feedback.appendChild(feedbackLine);

  if (questionScore.fraction > 0 && questionScore.fraction < 1) {
    const partial = document.createElement('p');
    partial.className = 'num-parts-correct';
    partial.textContent = `لقد حددتَ ${questionScore.correctChecked} بشكل صحيح.`;
    feedback.appendChild(partial);
  }

  const explanationText = bilingual(question.explanation);
  if (explanationText) {
    const explanation = document.createElement('p');
    explanation.className = 'explanation';
    explanation.dir = 'auto';
    explanation.textContent = explanationText;
    feedback.appendChild(explanation);
  }

  const correctTexts = (question.options || [])
    .filter((option) => correctSet.has(option.optionId))
    .map((option) => bilingual(option.text))
    .join('، ');
  if (correctTexts) {
    const rightAnswer = document.createElement('p');
    rightAnswer.className = 'right-answer';
    rightAnswer.dir = 'auto';
    rightAnswer.textContent = `الإجابات الصحيحة هي: ${correctTexts}`;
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
    showError('لم يتم تحديد المحاولة. الرجاء العودة والمحاولة عبر رابط صحيح.');
    return;
  }

  try {
    const attemptSnap = await getDoc(doc(db, 'attempts', attemptId));
    if (!attemptSnap.exists()) {
      showError('هذه المحاولة غير موجودة.');
      return;
    }
    const attempt = attemptSnap.data();

    if (attempt.candidateUid !== user.uid) {
      showError('لا يمكنك عرض نتيجة محاولة مترشح آخر.');
      return;
    }

    if (attempt.status !== 'completed') {
      location.href = `./exam.html?track=${encodeURIComponent(attempt.trackId)}`;
      return;
    }

    const trackName = await loadTrackName(attempt.trackId);
    const score = scoreAttempt(attempt.questions || [], attempt.answers || {});

    loadInfoEl.hidden = true;
    renderSummary(trackName, score);

    questionsEl.innerHTML = '';
    (attempt.questions || []).forEach((question, index) => {
      questionsEl.appendChild(renderQuestion(question, index, score.perQuestion[index]));
    });
  } catch (error) {
    console.error('Failed to load attempt results', error);
    showError('تعذر تحميل نتيجة المحاولة. الرجاء المحاولة مرة أخرى لاحقاً.');
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    showError('الرجاء تسجيل الدخول أولاً من الصفحة الرئيسية.');
    return;
  }
  begin(user);
});
