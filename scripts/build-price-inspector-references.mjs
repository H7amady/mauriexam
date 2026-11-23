#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRevisionPdfSheet } from '../functions/revision-pdf-core.js';
import { applyPriceInspectorReference } from './price-inspector-reference-content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = [
  { language: 'ar', file: 'scratchpad/french-four/mufattish-asaar.json' },
  { language: 'fr', file: 'scratchpad/french-four/inspecteur-prix-fr.json' },
];
const check = process.argv.includes('--check');

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

let stale = false;
for (const target of targets) {
  const filename = path.join(ROOT, target.file);
  const current = JSON.parse(await readFile(filename, 'utf8'));
  const before = hash(current.questions);
  const updated = applyPriceInspectorReference(current, target.language);
  const validated = validateRevisionPdfSheet(updated.revision);
  if (!validated) throw new Error(`invalid revision PDF content: ${target.file}`);
  if (before !== hash(updated.questions) || updated.questions.length !== 240) {
    throw new Error(`question bank changed: ${target.file}`);
  }
  const changed = JSON.stringify(current.revision) !== JSON.stringify(updated.revision);
  stale ||= changed;
  if (!check && changed) await writeFile(filename, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ file: target.file, language: target.language, changed, questions: updated.questions.length }));
}

if (check && stale) {
  console.error('Price-inspector references are not generated from the canonical source.');
  process.exitCode = 1;
}
