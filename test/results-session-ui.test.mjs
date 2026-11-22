import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const resultsPath = new URL('../candidate-app/public/results.js', import.meta.url);

test('results establish the protected candidate session before reading an attempt', async () => {
  const script = await readFile(resultsPath, 'utf8');

  assert.match(script, /import \{ ensureCurrentCandidateSession \} from '\.\/candidate-session\.js';/);
  assert.match(script, /await ensureCurrentCandidateSession\(\{ auth, functions \}\);/);
  assert.match(script, /await sessionGuard\.checkNow\(\);/);
  assert.match(script, /await begin\(user\);/);
  assert.doesNotMatch(script, /void sessionGuard\.checkNow\(\);\s*begin\(user\);/);
});
