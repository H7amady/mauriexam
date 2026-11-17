// DOM wiring for the no-login, multi-specialty free "sample" page
// (spec-candidate-sample-mvp.md). Deliberately the simplest possible page in
// this app: no Firebase Auth (not even anonymous), no Firestore writes, no
// timer, no offline sync — just two public reads (the Track doc for its
// name/sampleQuestionIds, then each flagged question by ID) and purely
// in-memory answer state. Never shows correction/scoring, same "stay
// curious" philosophy as trial.js's own lock screen.
//
// Budget (how many distinct specialties a visitor may sample) is tracked
// client-side only, same trust level trial.js already relies on for its own
// one-trial-per-browser limit — this is a curiosity funnel, not a security
// boundary; the real content stays behind the existing gated `questions`
// rule regardless of what a visitor does with this page.

import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { formatPoints } from './exam-score.js';
import { optionLetter } from './option-display.js';
import { t, resolveBilingual, applyTranslations, initLangToggle } from './i18n.js';
import { createTrackLanguageTargetResolver } from './track-language.js';

applyTranslations();

const MAX_SAMPLES = 3;
const SAMPLES_KEY = 'mauriexam-samples-used';

const trackId = new URLSearchParams(location.search).get('track');
initLangToggle(document.getElementById('sample-lang-toggle'), {
  resolveTarget: createTrackLanguageTargetResolver({ auth, db, trackId }),
});

const trackNameEl = document.getElementById('track-name');
const loadErrorEl = document.getElementById('load-error');
const loadInfoEl = document.getElementById('load-info');
const questionsEl = document.getElementById('questions');
const submitBarEl = document.getElementById('submit-bar');
const finishButtonEl = document.getElementById('finish-button');
const lockScreenEl = document.getElementById('lock-screen');
const lockProgressEl = document.getElementById('lock-progress');
const fullTrialLinkEl = document.getElementById('full-trial-link');

const answers = new Map();
let totalQuestions = 0;

function showError(message) {
  loadErrorEl.textContent = message;
  loadErrorEl.hidden = false;
  loadInfoEl.hidden = true;
}

function readSamplesUsed() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAMPLES_KEY));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function recordSampleUsed(id) {
  try {
    const used = readSamplesUsed();
    if (!used.includes(id)) {
      used.push(id);
      localStorage.setItem(SAMPLES_KEY, JSON.stringify(used));
    }
  } catch {
    // Best-effort only, same fail-open convention as every other
    // localStorage use in this app — worst case this visitor can sample a
    // few more specialties than intended, not a real loss.
  }
}

function renderQuestion(question, index) {
  const card = document.createElement('article');
  card.className = 'question-card';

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
  text.textContent = resolveBilingual(question.question);
  card.appendChild(text);

  const optionsList = document.createElement('div');
  optionsList.className = 'options';
  const selected = new Set();

  (question.options || []).forEach((option, optionIndex) => {
    const label = document.createElement('label');
    label.className = 'option';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = option.optionId;
    input.addEventListener('change', () => {
      if (input.checked) selected.add(option.optionId);
      else selected.delete(option.optionId);
      if (selected.size > 0) answers.set(question.questionId, selected);
      else answers.delete(question.questionId);
    });

    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = `${optionLetter(optionIndex)}. `;

    const span = document.createElement('span');
    span.dir = 'auto';
    span.textContent = resolveBilingual(option.text);

    label.appendChild(input);
    label.appendChild(letter);
    label.appendChild(span);
    optionsList.appendChild(label);
  });

  card.appendChild(optionsList);
  return card;
}

function showLockScreen() {
  lockProgressEl.textContent = t('sample.progressLabel', { answered: answers.size, total: totalQuestions });
  fullTrialLinkEl.href = `./trial.html?track=${encodeURIComponent(trackId)}`;
  lockScreenEl.hidden = false;
  recordSampleUsed(trackId);
}

finishButtonEl.addEventListener('click', showLockScreen);

async function begin() {
  if (!trackId) {
    showError(t('common.trackNotSpecified'));
    return;
  }

  const used = readSamplesUsed();
  // Already-sampled Tracks stay free to revisit (no extra budget cost) —
  // only a genuinely *new* specialty counts against the cap.
  if (!used.includes(trackId) && used.length >= MAX_SAMPLES) {
    trackNameEl.textContent = t('sample.pageTitle');
    loadInfoEl.hidden = true;
    totalQuestions = 0;
    showLockScreen();
    return;
  }

  loadInfoEl.hidden = false;
  loadErrorEl.hidden = true;

  try {
    const trackSnap = await getDoc(doc(db, 'tracks', trackId));
    if (!trackSnap.exists()) {
      showError(t('sample.notAvailable'));
      return;
    }
    const track = trackSnap.data();
    trackNameEl.textContent = resolveBilingual(track.name) || trackId;

    const sampleIds = Array.isArray(track.sampleQuestionIds) ? track.sampleQuestionIds : [];
    if (sampleIds.length === 0) {
      showError(t('sample.notAvailable'));
      return;
    }

    const questionDocs = await Promise.all(sampleIds.map((id) => getDoc(doc(db, 'questions', id))));
    const questions = questionDocs.filter((snap) => snap.exists()).map((snap) => ({ questionId: snap.id, ...snap.data() }));
    if (questions.length === 0) {
      showError(t('sample.notAvailable'));
      return;
    }

    totalQuestions = questions.length;
    loadInfoEl.hidden = true;
    questionsEl.innerHTML = '';
    questions.forEach((question, index) => questionsEl.appendChild(renderQuestion(question, index)));
    submitBarEl.hidden = false;
  } catch (error) {
    console.error('sample begin failed', error);
    showError(t('sample.notAvailable'));
  }
}

begin();
