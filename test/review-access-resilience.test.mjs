import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryPoolsFromTrack, retryTransientRead } from '../candidate-app/public/review-access.js';

test('chapter picker uses lightweight track metadata without downloading the question bank', () => {
  const pools = categoryPoolsFromTrack({
    categoryQuotas: { Droit: 12, Calcul: 5 },
    categoryBankCounts: { Droit: 24, Calcul: 10 },
  });
  assert.deepEqual([...pools], [['Droit', 24], ['Calcul', 10]]);
});

test('chapter picker remains usable for older tracks that only have quotas', () => {
  assert.deepEqual([...categoryPoolsFromTrack({ categoryQuotas: { Droit: 12 } })], [['Droit', 12]]);
});

test('transient server reads are retried but permission failures are not', async () => {
  let transientCalls = 0;
  const value = await retryTransientRead(async () => {
    transientCalls += 1;
    if (transientCalls < 3) throw Object.assign(new Error('weak network'), { code: 'unavailable' });
    return 'ok';
  }, { delayMs: 0 });
  assert.equal(value, 'ok');
  assert.equal(transientCalls, 3);

  let deniedCalls = 0;
  await assert.rejects(() => retryTransientRead(async () => {
    deniedCalls += 1;
    throw Object.assign(new Error('denied'), { code: 'permission-denied' });
  }, { delayMs: 0 }), { code: 'permission-denied' });
  assert.equal(deniedCalls, 1);
});
