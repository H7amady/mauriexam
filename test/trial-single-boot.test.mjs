import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../candidate-app/public/trial.js', import.meta.url), 'utf8');

test('trial page has a cross-module guard against duplicate boot', () => {
  assert.match(source, /globalThis\.__mauriExamTrialBoot/);
  assert.match(source, /globalThis\.__mauriExamTrialBoot\s*=\s*begin\(\)/);
});
