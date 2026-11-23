import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

import { validateRevisionPdfSheet } from '../functions/revision-pdf-core.js';
import {
  PRICE_INSPECTOR_REFERENCE_SPECS,
  applyPriceInspectorReference,
} from '../scripts/price-inspector-reference-content.mjs';

const files = {
  ar: 'scratchpad/french-four/mufattish-asaar.json',
  fr: 'scratchpad/french-four/inspecteur-prix-fr.json',
};

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

for (const language of ['ar', 'fr']) {
  test(`${language} price-inspector reference is a substantive seven-chapter PDF source`, () => {
    const sheet = PRICE_INSPECTOR_REFERENCE_SPECS[language];
    assert.equal(sheet.language, language);
    assert.equal(sheet.pdfEnabled, true);
    assert.equal(sheet.sections.length, 7);
    assert.ok(sheet.glossary.length >= 30);
    assert.ok(sheet.distinctionCards.length >= 10);
    assert.ok(sheet.sections.every((section) => section.bullets.length >= 5));
    assert.ok(sheet.sections.flatMap((section) => section.bullets).every((bullet) => bullet.length >= 100));
    assert.ok(sheet.sources.length >= 5);
    assert.ok(sheet.sources.every((source) => source.url.startsWith('https://')));
    assert.ok(validateRevisionPdfSheet(sheet));
  });

  test(`${language} reference replacement cannot modify the 240-question bank`, () => {
    const bank = JSON.parse(fs.readFileSync(files[language], 'utf8'));
    const before = digest(bank.questions);
    const updated = applyPriceInspectorReference(bank, language);
    assert.equal(updated.questions.length, 240);
    assert.equal(digest(updated.questions), before);
    assert.deepEqual(updated.questions, bank.questions);
    assert.notEqual(updated.revision, bank.revision);
  });
}

test('French handbook is independently authored French without Arabic or known machine-translation artifacts', () => {
  const text = JSON.stringify(PRICE_INSPECTOR_REFERENCE_SPECS.fr);
  assert.doesNotMatch(text, /[\u0600-\u06ff]/);
  assert.doesNotMatch(text, /avant d'atterrir|Orientation économique|Procédure d'ajustement|enregistrer un sujet/i);
});

test('Arabic and French handbooks cover the same seven professional domains', () => {
  const expected = ['legal', 'competition', 'consumer', 'inspection', 'quality', 'market', 'practice'];
  assert.deepEqual(PRICE_INSPECTOR_REFERENCE_SPECS.ar.sections.map((section) => section.domainId), expected);
  assert.deepEqual(PRICE_INSPECTOR_REFERENCE_SPECS.fr.sections.map((section) => section.domainId), expected);
  assert.ok(PRICE_INSPECTOR_REFERENCE_SPECS.ar.sections.every((section) => /[\u0600-\u06ff]/.test(section.category)));
  assert.ok(PRICE_INSPECTOR_REFERENCE_SPECS.fr.sections.every((section) => !expected.includes(section.category)));
});
