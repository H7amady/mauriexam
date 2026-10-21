import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const indexPath = new URL('../candidate-app/public/index.html', import.meta.url);
const statusPath = new URL('../candidate-app/public/status.js', import.meta.url);

test('the sign-in recovery action has one declarative DOM owner', async () => {
  const [html, script] = await Promise.all([
    readFile(indexPath, 'utf8'),
    readFile(statusPath, 'utf8'),
  ]);

  assert.equal((html.match(/id="session-retry-button"/g) ?? []).length, 1);
  assert.match(script, /getElementById\('session-retry-button'\)/);
  assert.doesNotMatch(script, /sessionRetryButton\s*=\s*document\.createElement/);
});
