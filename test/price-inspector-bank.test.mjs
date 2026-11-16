import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const load = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

for (const [label, file, language] of [
  ['Arabic', 'scratchpad/french-four/mufattish-asaar.json', 'ar'],
  ['French', 'scratchpad/french-four/inspecteur-prix-fr.json', 'fr'],
]) {
  test(`${label} price-inspector bank is a balanced 240-question bank`, () => {
    const bank = load(file);
    assert.equal(bank.questions.length, 240);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(Object.groupBy(bank.questions, (question) => String(question.weight)))
          .map(([weight, questions]) => [weight, questions.length]),
      ),
      { '3': 80, '1.2': 80, '1.8': 80 },
    );
    assert.equal(bank.track.bankSize, 240);
    assert.equal(bank.track.requiredLanguages[0], language);
  });

  test(`${label} price-inspector bank has enough substantive field cases`, () => {
    const bank = load(file);
    const cases = bank.questions.filter((question) => question.case === true);
    assert.ok(cases.length >= 70, `expected at least 70 cases, got ${cases.length}`);
    assert.ok(
      cases.every((question) => (question.question?.[language] ?? '').length >= 90),
      'every case must contain enough facts to require application, not a case label only',
    );
  });

  test(`${label} price-inspector bank avoids repeated question stems`, () => {
    const bank = load(file);
    const stems = bank.questions.map((question) => question.question?.[language]?.trim());
    assert.equal(new Set(stems).size, stems.length);
  });
}
