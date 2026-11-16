import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const ar = JSON.parse(fs.readFileSync('scratchpad/cnss-240/cnss-gestionnaire-rh-official-style-candidate.json', 'utf8'));
const fr = JSON.parse(fs.readFileSync('scratchpad/cnss-240/cnss-gestionnaire-rh-fr-official-style-candidate.json', 'utf8'));
const arCategories = Object.keys(ar.track.categoryQuotas);
const frCategories = Object.keys(fr.track.categoryQuotas);

function frId(arId) {
  return arId.startsWith('cnss-gestionnaire-rh-270-')
    ? arId.replace('cnss-gestionnaire-rh-270-', 'cnss-gestionnaire-rh-fr-270-')
    : arId.replace(/^cnss-gestionnaire-rh-/, 'cnss-gestionnaire-rh-fr-');
}

function normalized(value) {
  return String(value).trim().toLocaleLowerCase();
}

function repetition(bank, lang) {
  const options = bank.questions.flatMap((q) => q.options.map((o) => normalized(o.text[lang])));
  const explanations = bank.questions.map((q) => normalized(q.explanation[lang]));
  const frequencies = new Map();
  for (const option of options) frequencies.set(option, (frequencies.get(option) ?? 0) + 1);
  return {
    uniqueOptionRatio: new Set(options).size / options.length,
    maxOptionFrequency: Math.max(...frequencies.values()),
    uniqueExplanationRatio: new Set(explanations).size / explanations.length,
  };
}

test('HR pair has the approved 270-question inventory', () => {
  for (const bank of [ar, fr]) {
    assert.equal(bank.questions.length, 270);
    assert.equal(bank.questions.filter((q) => q.case).length, 90);
    for (const weight of [1.2, 1.8, 3]) {
      assert.equal(bank.questions.filter((q) => q.weight === weight).length, 90);
    }
  }
  assert.deepEqual(arCategories.map((c) => ar.questions.filter((q) => q.category === c).length), [54, 54, 41, 41, 40, 40]);
  assert.deepEqual(frCategories.map((c) => fr.questions.filter((q) => q.category === c).length), [54, 54, 41, 41, 40, 40]);
});

// End of test file.
test('Arabic and French questions are structurally and semantically keyed in parallel', () => {
  const byId = new Map(fr.questions.map((q) => [q.id, q]));
  for (const aq of ar.questions) {
    const fq = byId.get(frId(aq.id));
    assert.ok(fq, `missing French counterpart for ${aq.id}`);
    assert.equal(frCategories.indexOf(fq.category), arCategories.indexOf(aq.category), aq.id);
    assert.equal(fq.weight, aq.weight, aq.id);
    assert.equal(fq.case, aq.case, aq.id);
    assert.deepEqual(fq.correctAnswers, aq.correctAnswers, aq.id);
    assert.equal(fq.options.length, aq.options.length, aq.id);
  }
});

test('repetition ceilings prevent exploitable option and explanation templates', () => {
  for (const [bank, lang] of [[ar, 'ar'], [fr, 'fr']]) {
    const report = repetition(bank, lang);
    assert.ok(report.uniqueOptionRatio >= 0.70, `${lang}: ${JSON.stringify(report)}`);
    assert.ok(report.maxOptionFrequency <= 4, `${lang}: ${JSON.stringify(report)}`);
    assert.ok(report.uniqueExplanationRatio >= 0.90, `${lang}: ${JSON.stringify(report)}`);
  }
});

test('every question has five distinct options and one to four keyed answers', () => {
  for (const [bank, lang] of [[ar, 'ar'], [fr, 'fr']]) {
    for (const question of bank.questions) {
      assert.equal(question.options.length, 5, question.id);
      assert.equal(new Set(question.options.map((o) => normalized(o.text[lang]))).size, 5, question.id);
      assert.ok(question.correctAnswers.length >= 1 && question.correctAnswers.length <= 4, question.id);
      assert.ok(question.sourceRefs?.length > 0, question.id);
    }
  }
});

