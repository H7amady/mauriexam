import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  semanticCore,
  duplicateSemanticOptionGroups,
} from '../scratchpad/cnss-240/semantic-option-core.mjs';

const arabicBankPath = new URL('../scratchpad/cnss-240/cnss-cadre-juridique-official-style-candidate.json', import.meta.url);
const frenchBankPath = new URL('../scratchpad/cnss-240/cnss-cadre-juridique-fr-official-style-candidate.json', import.meta.url);

test('semanticCore removes Arabic framing without erasing the legal proposition', () => {
  const plain = 'يشمل النظام الخدمات العائلية والأخطار المهنية ومعاشات الشيخوخة والعجز والوفاة.';
  assert.equal(semanticCore(`في التكييف القانوني، ${plain}`, 'ar'), semanticCore(plain, 'ar'));
  assert.equal(semanticCore(`عند توثيق النتيجة، ${plain}`, 'ar'), semanticCore(plain, 'ar'));
});

test('semanticCore removes French framing without merging distinct legal propositions', () => {
  const plain = 'Chaque branche couvre un risque social ou une prestation déterminée.';
  assert.equal(semanticCore(`Dans la qualification juridique, ${plain}`, 'fr'), semanticCore(plain, 'fr'));
  assert.notEqual(
    semanticCore('Chaque branche couvre un risque social ou une prestation déterminée.', 'fr'),
    semanticCore('L’immatriculation du travailleur suffit à ouvrir immédiatement toute prestation.', 'fr'),
  );
});

test('duplicateSemanticOptionGroups reports repeated propositions and option ids', () => {
  const options = [
    { optionId: 'b', text: { ar: 'في التكييف القانوني، يشمل النظام الخدمات العائلية والأخطار المهنية ومعاشات الشيخوخة والعجز والوفاة.' } },
    { optionId: 'c', text: { ar: 'يشمل النظام الخدمات العائلية والأخطار المهنية ومعاشات الشيخوخة والعجز والوفاة' } },
    { optionId: 'd', text: { ar: 'عند توثيق النتيجة، يشمل النظام الخدمات العائلية والأخطار المهنية ومعاشات الشيخوخة والعجز والوفاة.' } },
  ];
  assert.deepEqual(duplicateSemanticOptionGroups(options, 'ar').map(group => group.optionIds), [['b', 'c', 'd']]);
});

for (const [label, bankPath, language] of [
  ['Arabic', arabicBankPath, 'ar'],
  ['French', frenchBankPath, 'fr'],
]) {
  test(`${label} CNSS legal candidate contains no repeated semantic proposition inside a question`, () => {
    const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
    const failures = bank.questions.flatMap(question => {
      const groups = duplicateSemanticOptionGroups(question.options, language);
      return groups.length ? [{ questionId: question.questionId, groups }] : [];
    });
    assert.equal(
      failures.length,
      0,
      `${label}: ${failures.length} questions contain semantic duplicate options; first ids: ${failures.slice(0, 10).map(item => item.questionId).join(', ')}`,
    );
  });
}

test('CNSS legal Arabic and French candidates expose the aligned 270-question inventory', () => {
  const ar = JSON.parse(fs.readFileSync(arabicBankPath, 'utf8'));
  const fr = JSON.parse(fs.readFileSync(frenchBankPath, 'utf8'));
  for (const bank of [ar, fr]) {
    assert.equal(bank.questions.length, 270);
    assert.equal(bank.questions.filter(question => question.case === true).length, 90);
    assert.deepEqual(
      Object.fromEntries([1.2, 1.8, 3].map(weight => [weight, bank.questions.filter(question => Number(question.weight) === weight).length])),
      { 1.2: 90, 1.8: 90, 3: 90 },
    );
  }
  const arAdded = ar.questions.filter(question => question.questionId.startsWith('cnss-legal-270-'));
  const frAdded = fr.questions.filter(question => question.questionId.startsWith('cnss-legal-fr-270-'));
  assert.equal(arAdded.length, 30);
  assert.equal(frAdded.length, 30);
  assert.deepEqual(
    Object.fromEntries([...Array(6).keys()].map(categoryIndex => [categoryIndex, arAdded.filter(question => question.categoryIndex === categoryIndex).length])),
    { 0: 6, 1: 6, 2: 6, 3: 5, 4: 4, 5: 3 },
  );
  for (let index = 0; index < 30; index += 1) {
    assert.equal(arAdded[index].categoryIndex, frAdded[index].categoryIndex);
    assert.equal(arAdded[index].weight, frAdded[index].weight);
    assert.equal(arAdded[index].case, frAdded[index].case);
    assert.deepEqual(arAdded[index].correctAnswers, frAdded[index].correctAnswers);
    assert.equal(arAdded[index].options.length, 5);
    assert.equal(frAdded[index].options.length, 5);
  }
});
