import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FINAL_EXAM_KIND,
  FinalExamDefinitionError,
  prepareFixedFinalQuestions,
  startOrResumeFinalExam,
  validateFinalExamDefinition,
} from '../candidate-app/public/final-exam-core.js';

function question(index) {
  const weight = index < 20 ? 1.2 : index < 40 ? 1.8 : 3;
  const correctCount = (index % 4) + 1;
  const options = ['a', 'b', 'c', 'd', 'e'].map((optionId) => ({
    optionId: `q${index}-${optionId}`,
    text: { ar: `خيار ${optionId} للسؤال ${index}` },
  }));
  return {
    questionId: `q${index}`,
    category: `محور ${index % 6}`,
    question: { ar: `السؤال النهائي ${index}` },
    options,
    correctAnswers: options.slice(0, correctCount).map((option) => option.optionId),
    explanation: { ar: `تفسير السؤال ${index}` },
    weight,
  };
}

const validDefinition = () => ({
  finalExamId: 'cnss-economic-final-ar-v1',
  trackId: 'cnss-cadre-economique',
  language: 'ar',
  name: { ar: 'الامتحان النهائي' },
  status: 'live',
  questionCount: 60,
  timeLimitMinutes: 120,
  questions: Array.from({ length: 60 }, (_, index) => question(index)),
});

test('validates a live fixed final exam with exactly 60 and 20/20/20 weights', () => {
  const definition = validDefinition();
  assert.equal(validateFinalExamDefinition(definition), definition);
  assert.equal(FINAL_EXAM_KIND, 'final_exam');
});

test('rejects draft, malformed, short, or unbalanced final definitions', () => {
  const mutations = [
    (definition) => { definition.status = 'draft'; },
    (definition) => { definition.questions.pop(); },
    (definition) => { definition.questions[20].weight = 1.2; },
    (definition) => { definition.questions[0].options.pop(); },
    (definition) => { definition.questions[0].correctAnswers = []; },
    (definition) => { definition.questions[0].correctAnswers = definition.questions[0].options.map((option) => option.optionId); },
    (definition) => { definition.questions[0].questionId = definition.questions[1].questionId; },
    (definition) => { definition.questions[0].options[1].optionId = definition.questions[0].options[0].optionId; },
    (definition) => { definition.questions[0].correctAnswers = ['missing']; },
  ];
  for (const mutate of mutations) {
    const definition = validDefinition();
    mutate(definition);
    assert.throws(() => validateFinalExamDefinition(definition), FinalExamDefinitionError);
  }
});

test('shuffles fixed questions and each option list without mutating stable identities or source', () => {
  const source = validDefinition().questions;
  const before = structuredClone(source);
  const rngValues = [0.07, 0.91, 0.31, 0.73, 0.12, 0.64, 0.48, 0.86];
  let cursor = 0;
  const rng = () => rngValues[cursor++ % rngValues.length];
  const prepared = prepareFixedFinalQuestions(source, rng);

  assert.equal(prepared.length, 60);
  assert.notDeepEqual(prepared.map((item) => item.questionId), source.map((item) => item.questionId));
  assert.deepEqual(new Set(prepared.map((item) => item.questionId)), new Set(source.map((item) => item.questionId)));
  for (const item of prepared) {
    const original = source.find((candidate) => candidate.questionId === item.questionId);
    assert.deepEqual(new Set(item.options.map((option) => option.optionId)), new Set(original.options.map((option) => option.optionId)));
    assert.deepEqual(item.correctAnswers, original.correctAnswers);
  }
  assert.deepEqual(source, before);
});

test('final start orchestration is exported for the secured candidate flow', () => {
  assert.equal(typeof startOrResumeFinalExam, 'function');
});

test('candidate UI exposes a distinct final mode and leaderboards exclude it', () => {
  const status = readFileSync(new URL('../candidate-app/public/status.js', import.meta.url), 'utf8');
  const exam = readFileSync(new URL('../candidate-app/public/exam.js', import.meta.url), 'utf8');
  const leaderboard = readFileSync(new URL('../functions/exam-leaderboard.js', import.meta.url), 'utf8');
  assert.match(status, /mode=final/);
  assert.match(exam, /startOrResumeFinalExam/);
  assert.match(leaderboard, /attemptKind\s*!==\s*['"]final_exam['"]/);
});

test('publication tooling validates before writing and supports a safe dry run', () => {
  const publisher = readFileSync(new URL('../scripts/publish-final-exam.mjs', import.meta.url), 'utf8');
  assert.match(publisher, /validateFinalExamDefinition/);
  assert.match(publisher, /--dry-run/);
  assert.match(publisher, /finalExamQuestions/);
});
