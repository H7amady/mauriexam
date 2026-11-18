import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Firestore declares the attempts index required by leaderboard period queries', async () => {
  const config = JSON.parse(await readFile(new URL('../firestore.indexes.json', import.meta.url), 'utf8'));
  const matching = config.indexes.filter((index) => index.collectionGroup === 'attempts'
    && index.queryScope === 'COLLECTION'
    && JSON.stringify(index.fields) === JSON.stringify([
      { fieldPath: 'trackId', order: 'ASCENDING' },
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'submittedAt', order: 'ASCENDING' },
    ]));
  assert.equal(matching.length, 1);
});
