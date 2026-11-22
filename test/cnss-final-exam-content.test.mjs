import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateFinalExamDefinition } from '../candidate-app/public/final-exam-core.js';

const tracks = [
  'cnss-cadre-economique', 'cnss-cadre-economique-fr',
  'cnss-cadre-juridique', 'cnss-cadre-juridique-fr',
  'cnss-gestionnaire-rh', 'cnss-gestionnaire-rh-fr',
];

function openingKey(text) {
  return text
    .replace(/[؟?.،,:;؛«»“”'’()]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 5)
    .join(' ')
    .toLowerCase();
}

for (const trackId of tracks) {
  test(`${trackId} final exam satisfies structure, language, source, and case coverage`, () => {
    const file = new URL(`../scratchpad/cnss-final-exams/${trackId}.json`, import.meta.url);
    const exam = JSON.parse(readFileSync(file, 'utf8'));
    validateFinalExamDefinition(exam);
    const expectedCases = ['cnss-cadre-economique', 'cnss-cadre-economique-fr'].includes(trackId) ? 16 : 20;
    assert.equal(exam.questions.filter((question) => question.isCaseStudy).length, expectedCases);
    assert.ok(exam.questions.every((question) => Array.isArray(question.sources) && question.sources.length));
    assert.equal(new Set(exam.questions.map((question) => question.question[exam.language].trim())).size, 60);
    const openingCounts = new Map();
    for (const question of exam.questions) {
      const opening = openingKey(question.question[exam.language]);
      openingCounts.set(opening, (openingCounts.get(opening) || 0) + 1);
      assert.ok(question.explanation[exam.language].length >= 180, `${question.questionId} needs a substantive correction`);
      assert.doesNotMatch(question.explanation[exam.language], exam.language === 'ar' ? /الخيار [A-E]/ : /option [A-E]/i);
      assert.deepEqual(Object.keys(question.optionFeedback || {}).sort(), question.options.map((option) => option.optionId).sort());
      assert.ok(Object.values(question.optionFeedback).every((feedback) => feedback[exam.language]?.length >= 35));
      if (question.isCaseStudy) {
        assert.ok(question.question[exam.language].length >= 100, `${question.questionId} case is too short`);
      }
    }
    assert.ok(Math.max(...openingCounts.values()) <= 3, 'question openings repeat too predictably');
    if (exam.language === 'fr') {
      const visible = exam.questions.flatMap((question) => [
        question.question.fr,
        question.explanation.fr,
        ...question.options.map((option) => option.text.fr),
      ]).join('\n');
      assert.doesNotMatch(visible, /[\u0600-\u06ff]/, 'French candidate content must not leak Arabic text');
    }
  });
}
