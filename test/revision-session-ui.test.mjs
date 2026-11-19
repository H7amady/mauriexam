import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const revisionPath = new URL('../candidate-app/public/revision.js', import.meta.url);
const revisionHtmlPath = new URL('../candidate-app/public/revision.html', import.meta.url);
const workerPath = new URL('../candidate-app/public/sw.js', import.meta.url);

test('revision sheets establish the protected candidate session before reading Firestore', async () => {
  const script = await readFile(revisionPath, 'utf8');

  assert.match(script, /import \{ ensureCurrentCandidateSession \} from '\.\/candidate-session\.js';/);
  assert.match(script, /await ensureCurrentCandidateSession\(\{ auth, functions \}\);/);
  assert.match(script, /await begin\(user\);/);
  assert.doesNotMatch(script, /void sessionGuard\.checkNow\(\);\s*begin\(user\);/);
});

test('the revision-session repair ships in a new candidate shell', async () => {
  const worker = await readFile(workerPath, 'utf8');
  assert.match(worker, /const RELEASE = 'candidate-shell-\d{8}-[a-z0-9-]+';/);
  assert.match(worker, /'revision\.js'/);
  assert.match(worker, /'candidate-session\.js'/);
});

test('revision page resolves every Firebase module required by session setup', async () => {
  const html = await readFile(revisionHtmlPath, 'utf8');
  assert.match(html, /"firebase\/functions"\s*:\s*"https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/firebase-functions\.js"/);
});
