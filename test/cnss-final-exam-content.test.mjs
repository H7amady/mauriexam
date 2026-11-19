import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateFinalExamDefinition } from '../candidate-app/public/final-exam-core.js';

const tracks = [
  'cnss-cadre-economique', 'cnss-cadre-economique-fr',
  'cnss-cadre-juridique', 'cnss-cadre-juridique-fr',
  'cnss-gestionnaire-rh', 'cnss-gestionnaire-rh-fr',
];

for (const trackId of tracks) {
  test(`${trackId} final exam satisfies structure, language, source, and case coverage`, () => {
    const file = new URL(`../scratchpad/cnss-final-exams/${trackId}.json`, import.meta.url);
    const exam = JSON.parse(readFileSync(file, 'utf8'));
    validateFinalExamDefinition(exam);
    assert.equal(exam.questions.filter((question) => question.isCaseStudy).length, 15);
    assert.ok(exam.questions.every((question) => Array.isArray(question.sources) && question.sources.length));
    assert.equal(new Set(exam.questions.map((question) => question.question[exam.language].trim())).size, 60);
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
