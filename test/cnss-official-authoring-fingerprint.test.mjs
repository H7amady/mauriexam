import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { auditBank } from '../scripts/audit-official-authoring-fingerprint.mjs';

const economicLedgerPath = 'scratchpad/cnss-240/reports/cnss-economic-editorial-review.json';

const banks = [
  ['economic', 'scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json'],
  ['legal', 'scratchpad/cnss-240/cnss-cadre-juridique-official-style-candidate.json'],
  ['HR', 'scratchpad/cnss-240/cnss-gestionnaire-rh-official-style-candidate.json'],
];

for (const [label, path] of banks) {
  test(`${label} bank preserves the confirmed official structural fingerprint`, () => {
    const bank = JSON.parse(fs.readFileSync(path, 'utf8'));
    const report = auditBank(bank, 'ar');
    assert.equal(report.questions, 270);
    assert.deepEqual(report.weights, { 1.2: 90, 1.8: 90, 3: 90 });
    assert.equal(report.cases, 90);
    for (const count of [1, 2, 3, 4]) {
      assert.ok(report.correctAnswerCounts[count] > 0, `${label}: missing n=${count}`);
    }
  });
}

test('economic bank passes the official authoring fingerprint editorial thresholds', () => {
  for (const [path, lang] of [
    ['scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json', 'ar'],
    ['scratchpad/cnss-240/cnss-cadre-economique-fr-official-style-candidate.json', 'fr'],
  ]) {
    const bank = JSON.parse(fs.readFileSync(path, 'utf8'));
    const report = auditBank(bank, lang);
    assert.equal(report.ratios.templateQuestions, 0, `${lang}: templated stems remain`);
    assert.equal(report.ratios.templateOptions, 0, `${lang}: templated options remain`);
    assert.equal(report.ratios.dependentOptionFragments, 0, `${lang}: dependent option fragments remain`);
    assert.equal(report.ratios.shortHeavyQuestions, 0, `${lang}: short 3-point items remain`);
    assert.ok(report.ratios.stemEchoOptions <= 0.02, `${lang}: options echo the stem`);
    assert.ok(report.mediansByWeight[3] > report.mediansByWeight[1.8], `${lang}: heavy tier is not deeper`);
  }
});

test('economic editorial ledger covers every Arabic question', () => {
  const bank = JSON.parse(fs.readFileSync(
    'scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json',
    'utf8',
  ));
  const ledger = JSON.parse(fs.readFileSync(economicLedgerPath, 'utf8'));
  assert.equal(ledger.entries.length, bank.questions.length);
  assert.deepEqual(
    ledger.entries.map(entry => entry.questionId).sort(),
    bank.questions.map(question => question.questionId ?? question.id).sort(),
  );
});

test('reviewed Arabic macro and public-finance options stand as independent propositions', () => {
  const bank = JSON.parse(fs.readFileSync(
    'scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json',
    'utf8',
  ));
  const reviewedCategories = new Set(['الاقتصاد الكلي والجزئي', 'المالية العامة والنقود']);
  const wrapper = /^(?:عند المفاضلة بين الآراء بشأن|في واقعة)\s*«[^»]+»،\s*/u;
  const failures = bank.questions
    .filter(question => reviewedCategories.has(question.category?.ar ?? question.category))
    .flatMap(question => question.options
      .filter(option => wrapper.test(option.text?.ar ?? option.text))
      .map(() => question.questionId ?? question.id));
  assert.deepEqual(failures, []);
});

test('all Arabic economic options stand as independent propositions after full review', () => {
  const bank = JSON.parse(fs.readFileSync(
    'scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json',
    'utf8',
  ));
  const wrapper = /^(?:عند المفاضلة بين الآراء بشأن|في واقعة)\s*«[^»]+»،\s*/u;
  const failures = bank.questions.flatMap(question => question.options
    .filter(option => wrapper.test(option.text?.ar ?? option.text))
    .map(() => question.questionId ?? question.id));
  assert.deepEqual(failures, []);
});

test('completed Arabic economic review records key and source verification for every item', () => {
  const ledger = JSON.parse(fs.readFileSync(economicLedgerPath, 'utf8'));
  assert.ok(ledger.entries.every(entry => entry.arReviewed === true));
  assert.ok(ledger.entries.every(entry => entry.keyVerified === true));
  assert.ok(ledger.entries.every(entry => entry.sourceVerified === true));
});

test('completed French economic review is recorded for every item', () => {
  const ledger = JSON.parse(fs.readFileSync(economicLedgerPath, 'utf8'));
  assert.ok(ledger.entries.every(entry => entry.frReviewed === true));
});
test('legal bank passes the official authoring fingerprint editorial thresholds', () => {
  for (const [path, lang] of [
    ['scratchpad/cnss-240/cnss-cadre-juridique-official-style-candidate.json', 'ar'],
    ['scratchpad/cnss-240/cnss-cadre-juridique-fr-official-style-candidate.json', 'fr'],
  ]) {
    const bank = JSON.parse(fs.readFileSync(path, 'utf8'));
    const report = auditBank(bank, lang);
    assert.equal(report.ratios.templateQuestions, 0, `${lang}: templated legal stems remain`);
    assert.equal(report.ratios.templateOptions, 0, `${lang}: templated legal options remain`);
    assert.equal(report.ratios.weakCases, 0, `${lang}: legal cases lack facts or a dispute`);
    assert.equal(report.ratios.stemEchoOptions, 0, `${lang}: legal options echo the stem`);
  }
});
test('HR bank passes the official authoring fingerprint editorial thresholds', () => {
  for (const [path, lang] of [
    ['scratchpad/cnss-240/cnss-gestionnaire-rh-official-style-candidate.json', 'ar'],
    ['scratchpad/cnss-240/cnss-gestionnaire-rh-fr-official-style-candidate.json', 'fr'],
  ]) {
    const bank = JSON.parse(fs.readFileSync(path, 'utf8'));
    const report = auditBank(bank, lang);
    assert.equal(report.ratios.templateQuestions, 0, `${lang}: templated HR stems remain`);
    assert.equal(report.ratios.templateOptions, 0, `${lang}: templated HR options remain`);
    assert.equal(report.ratios.shortHeavyQuestions, 0, `${lang}: short 3-point HR items remain`);
    assert.ok(report.ratios.weakCases <= 0.20, `${lang}: too many HR cases lack a concrete anchor`);
    assert.ok(report.ratios.stemEchoOptions <= 0.05, `${lang}: HR options echo the stem`);
    assert.ok(report.mediansByWeight[3] > report.mediansByWeight[1.8], `${lang}: heavy HR tier is not deeper`);
  }
});
