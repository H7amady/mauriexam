import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const sourceUrl = new URL('../scripts/final-exam-content/economic-final-fr.mjs', import.meta.url);
const artifactUrl = new URL('../scratchpad/cnss-final-exams/cnss-cadre-economique-fr.json', import.meta.url);
const arabicUrl = new URL('../scratchpad/cnss-final-exams/cnss-cadre-economique.json', import.meta.url);

test('French economic final has a curated source definition', () => {
  assert.ok(existsSync(sourceUrl), 'missing curated French final source');
});

test('French economic final mirrors the approved Arabic exam structure and keys', async () => {
  assert.ok(existsSync(sourceUrl), 'missing curated French final source');
  const { economicFinalFrench } = await import(sourceUrl.href);
  const french = JSON.parse(readFileSync(artifactUrl, 'utf8'));
  const arabic = JSON.parse(readFileSync(arabicUrl, 'utf8'));

  assert.deepEqual(french, { ...economicFinalFrench, questions: economicFinalFrench.questions });
  assert.equal(french.language, 'fr');
  assert.equal(french.questions.length, 60);
  assert.ok(french.questions.filter((question) => question.isCaseStudy).length >= 15);
  assert.ok(french.questions.filter((question) => question.isCaseStudy).length <= 18);
  assert.equal(french.questions.filter((question) => question.cnssContext).length, 5);

  const expectedAllocation = {
    'Macroéconomie': 18,
    'Écoles, théories et auteurs économiques': 12,
    'Microéconomie': 9,
    'Politiques monétaire et budgétaire': 8,
    'Principes de statistique': 5,
    'CNSS et protection sociale': 5,
    'Calcul économique simple': 3,
  };
  assert.deepEqual(Object.fromEntries(Object.keys(expectedAllocation).map((category) => [
    category, french.questions.filter((q) => q.category === category).length,
  ])), expectedAllocation);

  for (let index = 0; index < 60; index += 1) {
    const ar = arabic.questions[index];
    const fr = french.questions[index];
    assert.equal(fr.weight, ar.weight, `weight mismatch at ${index + 1}`);
    assert.equal(fr.isCaseStudy, ar.isCaseStudy, `case mismatch at ${index + 1}`);
    assert.equal(fr.cnssContext, ar.cnssContext, `CNSS context mismatch at ${index + 1}`);
    assert.equal(fr.options.length, 5, `option count mismatch at ${index + 1}`);
    assert.deepEqual(
      fr.options.map((option) => fr.correctAnswers.includes(option.optionId)),
      ar.options.map((option) => ar.correctAnswers.includes(option.optionId)),
      `answer-key position mismatch at ${index + 1}`,
    );
  }
});

test('French economic final contains complete natural-language corrections', () => {
  const french = JSON.parse(readFileSync(artifactUrl, 'utf8'));
  const visible = french.questions.flatMap((question) => [
    question.question.fr,
    question.explanation.fr,
    ...question.options.map((option) => option.text.fr),
    ...Object.values(question.optionFeedback).map((feedback) => feedback.fr),
  ]);
  assert.ok(visible.every((text) => typeof text === 'string' && text.trim().length >= 8));
  assert.doesNotMatch(visible.join('\n'), /[\u0600-\u06ff]/u);
  assert.doesNotMatch(
    visible.join('\n'),
    /(?:médiateur|actionnaires|abonnements installés|stabilisateur|religion avec l'argent|nombre de croyants|jointures|créer le déclencheur|le assiette)/iu,
  );
  assert.ok(french.questions.every((question) => question.explanation.fr.length >= 170));
  for (const question of french.questions) {
    for (const option of question.options) {
      assert.match(question.optionFeedback[option.optionId].fr, new RegExp(option.text.fr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u'));
    }
  }
});
