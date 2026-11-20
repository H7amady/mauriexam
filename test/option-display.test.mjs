import assert from 'node:assert/strict';
import test from 'node:test';

import { optionLetter, correctAnswerLabels, optionFeedbackLabels, explanationWithoutStaleLetters } from '../candidate-app/public/option-display.js';

test('optionLetter always follows the displayed A-E order', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(optionLetter), ['A', 'B', 'C', 'D', 'E']);
});

test('optionFeedbackLabels follows the displayed order after options are shuffled', () => {
  const options = [
    { optionId: 'e', text: { ar: 'fifth' } },
    { optionId: 'b', text: { ar: 'second' } },
    { optionId: 'a', text: { ar: 'first' } },
  ];
  const feedback = {
    a: { ar: 'تعليل الأول' },
    b: { ar: 'تعليل الثاني' },
    e: { ar: 'تعليل الخامس' },
  };
  assert.deepEqual(
    optionFeedbackLabels(options, feedback, value => value.ar),
    ['A — fifth: تعليل الخامس', 'B — second: تعليل الثاني', 'C — first: تعليل الأول'],
  );
});

test('legacy explanations drop hard-coded option letters that became stale after shuffling', () => {
  assert.equal(
    explanationWithoutStaleLetters('شرح القاعدة العام. الخيار B صحيح: نص قديم. الخيار E مستبعد.'),
    'شرح القاعدة العام.',
  );
  assert.equal(
    explanationWithoutStaleLetters('Règle générale. L’option C est correcte. L’option A est écartée.'),
    'Règle générale.',
  );
  assert.equal(explanationWithoutStaleLetters('شرح بلا حروف ثابتة.'), 'شرح بلا حروف ثابتة.');
});

test('correctAnswerLabels pairs the displayed letter with the shuffled option text', () => {
  const options = [
    { optionId: 'c', text: 'third' },
    { optionId: 'a', text: 'first' },
    { optionId: 'e', text: 'fifth' },
  ];
  assert.deepEqual(
    correctAnswerLabels(options, ['a', 'e'], value => value),
    ['B — first', 'C — fifth'],
  );
});
