import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const indexPath = new URL('../candidate-app/public/index.html', import.meta.url);
const statusPath = new URL('../candidate-app/public/status.js', import.meta.url);
const workerPath = new URL('../candidate-app/public/sw.js', import.meta.url);

test('the sign-in recovery action has one declarative DOM owner', async () => {
  const [html, script] = await Promise.all([
    readFile(indexPath, 'utf8'),
    readFile(statusPath, 'utf8'),
  ]);

  assert.equal((html.match(/id="session-retry-button"/g) ?? []).length, 1);
  assert.match(script, /getElementById\('session-retry-button'\)/);
  assert.doesNotMatch(script, /sessionRetryButton\s*=\s*document\.createElement/);
});

test('the emergency login repair replaces the previously cached candidate shell', async () => {
  const worker = await readFile(workerPath, 'utf8');
  assert.match(worker, /const FORCE_TAKEOVER = true;/);
  assert.match(worker, /const RELEASE = 'candidate-shell-\d{8}-[a-z0-9-]+';/);
  assert.doesNotMatch(worker, /candidate-shell-20261022-force-all-updates/);
  assert.doesNotMatch(worker, /candidate-shell-20261022-revision-session/);
  assert.doesNotMatch(worker, /candidate-shell-20261021-login-repair-v3/);
  assert.doesNotMatch(worker, /candidate-shell-20261021-single-active-device/);
});

test('the candidate home routes activation permission failures through the session guard', async () => {
  const script = await readFile(statusPath, 'utf8');
  assert.match(script, /import \{ installCandidateSessionGuard \} from '\.\/session-guard\.js';/);
  assert.match(script, /const statusSessionGuard = installCandidateSessionGuard\(\{ auth, functions \}\);/);
  assert.match(script, /statusSessionGuard\.checkNow\(\)/);
});
