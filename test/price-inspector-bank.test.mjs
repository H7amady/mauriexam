import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { drawQuestions } from '../candidate-app/public/exam-draw.js';

const ar = JSON.parse(fs.readFileSync('scratchpad/french-four/mufattish-asaar.json', 'utf8'));
const fr = JSON.parse(fs.readFileSync('scratchpad/french-four/inspecteur-prix-fr.json', 'utf8'));
const pairs = [[ar, 'ar'], [fr, 'fr']];
const expectedInventory = [48, 48, 36, 36, 36, 36];
const expectedAnswers = { 1: 72, 2: 72, 3: 72, 4: 24 };

const normalized = (value) => String(value ?? '').trim().toLocaleLowerCase().replace(/\s+/gu, ' ');
const counts = (values) => Object.fromEntries(
  Object.entries(Object.groupBy(values, String)).map(([key, group]) => [key, group.length]),
);

function seeded(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function diversity(bank, language) {
  const options = bank.questions.flatMap((question) => question.options.map((option) => normalized(option.text[language])));
  const explanations = bank.questions.map((question) => normalized(question.explanation[language]));
  const frequencies = counts(options);
  return {
    uniqueOptionRatio: new Set(options).size / options.length,
    maxOptionFrequency: Math.max(...Object.values(frequencies)),
    uniqueExplanationRatio: new Set(explanations).size / explanations.length,
  };
}

test('both Price Inspector banks preserve the approved exam inventory', () => {
  for (const [bank, language] of pairs) {
    assert.equal(bank.questions.length, 240);
    assert.equal(bank.questions.filter((question) => question.case).length, 80);
    assert.deepEqual(counts(bank.questions.map((question) => question.weight)), { '1.2': 80, '1.8': 80, '3': 80 });
    assert.deepEqual(counts(bank.questions.map((question) => question.correctAnswers.length)), expectedAnswers);
    const categories = Object.keys(bank.track.categoryQuotas);
    assert.deepEqual(categories.map((category) => bank.questions.filter((question) => question.category === category).length), expectedInventory);
    assert.equal(bank.track.requiredLanguages[0], language);
  }
});

test('Arabic and French counterparts stay semantically and structurally aligned', () => {
  const frenchBySource = new Map(fr.questions.map((question) => [question.sourceQuestionId, question]));
  const arCategories = Object.keys(ar.track.categoryQuotas);
  const frCategories = Object.keys(fr.track.categoryQuotas);
  for (const question of ar.questions) {
    const counterpart = frenchBySource.get(question.id);
    assert.ok(counterpart, `missing French counterpart for ${question.id}`);
    assert.equal(counterpart.semanticId, question.semanticId, question.id);
    assert.equal(frCategories.indexOf(counterpart.category), arCategories.indexOf(question.category), question.id);
    assert.equal(counterpart.weight, question.weight, question.id);
    assert.equal(counterpart.case, question.case, question.id);
    assert.deepEqual(counterpart.correctAnswers, question.correctAnswers, question.id);
    assert.deepEqual(counterpart.options.map((option) => option.optionId), ['a', 'b', 'c', 'd', 'e'], question.id);
  }
});

test('questions have independent options, authoritative sources, and correct language metadata', () => {
  for (const [bank, language] of pairs) {
    for (const question of bank.questions) {
      assert.equal(question.assessmentLanguage, language, question.id);
      assert.deepEqual(question.options.map((option) => option.optionId), ['a', 'b', 'c', 'd', 'e'], question.id);
      assert.equal(new Set(question.options.map((option) => normalized(option.text[language]))).size, 5, question.id);
      assert.ok(question.correctAnswers.length >= 1 && question.correctAnswers.length <= 4, question.id);
      assert.ok(question.correctAnswers.every((id) => ['a', 'b', 'c', 'd', 'e'].includes(id)), question.id);
      assert.ok(question.sourceRefs?.length > 0, question.id);
      assert.ok(question.sourceRefs.every((source) => /^https:\/\//u.test(source.url)), question.id);
      assert.ok(normalized(question.explanation[language]).length >= 80, question.id);
    }
  }
});

test('content diversity prevents cloned topic variants and exploitable templates', () => {
  for (const [bank, language] of pairs) {
    const stems = bank.questions.map((question) => normalized(question.question[language]));
    assert.equal(new Set(stems).size, 240, language);
    const report = diversity(bank, language);
    assert.ok(report.uniqueOptionRatio >= 0.75, `${language}: ${JSON.stringify(report)}`);
    assert.ok(report.maxOptionFrequency <= 3, `${language}: ${JSON.stringify(report)}`);
    assert.ok(report.uniqueExplanationRatio >= 0.95, `${language}: ${JSON.stringify(report)}`);
    const openings = counts(stems.map((stem) => stem.split(/\s+/u).slice(0, 7).join(' ')));
    assert.ok(Math.max(...Object.values(openings)) <= 12, `${language}: repeated opening`);
    const correctPositions = counts(bank.questions.flatMap((question) => question.correctAnswers));
    const totalCorrect = Object.values(correctPositions).reduce((sum, value) => sum + value, 0);
    for (const position of ['a', 'b', 'c', 'd', 'e']) {
      const share = correctPositions[position] / totalCorrect;
      assert.ok(share >= 0.15 && share <= 0.25, `${language}: position ${position} at ${share}`);
    }
    const fixedPatterns = counts(bank.questions.map((question) => question.correctAnswers.join('')));
    assert.ok(Math.max(...Object.values(fixedPatterns)) / bank.questions.length <= 0.10, `${language}: exploitable fixed answer pattern`);
  }
});

test('language and tier calibration reject translation artifacts and cosmetic difficulty', () => {
  const frenchText = JSON.stringify(fr.questions);
  assert.doesNotMatch(frenchText, /[\u0600-\u06ff]/u);
  assert.doesNotMatch(frenchText, /La toiture|avant d'atterrir|sans discrimination|une infraction ne soit émise|analyses dans un seul conteneur/iu);
  for (const [bank, language] of pairs) {
    for (const question of bank.questions) {
      const stem = question.question[language];
      const optionText = question.options.map((option) => option.text[language]).join(' ');
      assert.doesNotMatch(optionText, /\.،|لا يصح الاكتفاء بالافتراض|من الاستنتاجات المتسرعة|Une conclusion hâtive|il ne suffit pas de poser l’hypothèse/iu, question.id);
      if (question.weight === 1.2) assert.equal(question.case, false, question.id);
      if (question.weight === 3) {
        assert.equal(question.case, true, question.id);
        assert.ok(stem.length >= 90, question.id);
      }
    }
  }
});

test('2,000 simulated official draws always satisfy category and weight quotas', () => {
  for (const [bank] of pairs) {
    for (let index = 0; index < 2000; index += 1) {
      const draw = drawQuestions(bank.questions, bank.track.categoryQuotas, seeded(index + 1));
      assert.equal(draw.length, 60);
      assert.deepEqual(counts(draw.map((question) => question.weight)), { '1.2': 20, '1.8': 20, '3': 20 });
      for (const [category, quota] of Object.entries(bank.track.categoryQuotas)) {
        assert.equal(draw.filter((question) => question.category === category).length, quota);
      }
    }
  }
});
