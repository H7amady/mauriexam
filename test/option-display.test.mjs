import assert from 'node:assert/strict';
import test from 'node:test';

import { optionLetter, correctAnswerLabels } from '../candidate-app/public/option-display.js';

test('optionLetter always follows the displayed A-E order', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(optionLetter), ['A', 'B', 'C', 'D', 'E']);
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
