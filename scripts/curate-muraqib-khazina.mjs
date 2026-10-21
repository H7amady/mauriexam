#!/usr/bin/env node
// Controlled, recoverable live curation for the Muraqib Khazina bank.
// Defaults to dry-run. --apply changes only status on non-selected records
// and repairs the known duplicate option on a retained record.

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveTarget } from './lib/target-project.mjs';

const TRACK_ID = 'muraqib-khazina';
const EXPECTED_APPROVED = 848;
const RETAINED_TOTAL = 300;
const DUPLICATE_OPTION_ID = '4bVBYssgZ1wgfsJRIHYZ';
const apply = process.argv.includes('--apply');
const summaryOnly = process.argv.includes('--summary');
const redistribute = process.argv.includes('--redistribute');
const execFileAsync = promisify(execFile);

// Proportional category coverage, rounded to exactly 300. Each category
// remains represented in every future 60-question quota-balanced draw.
const categoryTargets = new Map([
  ['الضرائب والدين العام', 25],
  ['الاقتصاد والحوكمة', 72],
  ['المحاسبة والعمليات المالية العمومية', 80],
  ['الرقابة والتفتيش المالي', 39],
  ['الخزينة والآمر بالصرف والمحاسب العمومي', 27],
  ['المالية العامة والميزانية', 57],
]);

// The live pool cannot reach the real-reference n=3 share because it only
// contains 106 valid n=3 questions. Retain all of them and give n=2 strong
// representation; n=4 is deliberately reduced from its previous excess.
const bucketTargets = new Map([
  ['الضرائب والدين العام', new Map([[1, 9], [2, 9], [3, 4], [4, 3]])],
  ['الاقتصاد والحوكمة', new Map([[1, 33], [2, 11], [3, 20], [4, 8]])],
  ['المحاسبة والعمليات المالية العمومية', new Map([[1, 24], [2, 20], [3, 29], [4, 7]])],
  ['الرقابة والتفتيش المالي', new Map([[1, 17], [2, 5], [3, 13], [4, 4]])],
  ['الخزينة والآمر بالصرف والمحاسب العمومي', new Map([[1, 6], [2, 5], [3, 13], [4, 3]])],
  ['المالية العامة والميزانية', new Map([[1, 15], [2, 10], [3, 27], [4, 5]])],
]);

// Approximately the live case-study share, with exact category coverage.
const caseTargets = new Map([
  ['الضرائب والدين العام', 6],
  ['الاقتصاد والحوكمة', 18],
  ['المحاسبة والعمليات المالية العمومية', 26],
  ['الرقابة والتفتيش المالي', 10],
  ['الخزينة والآمر بالصرف والمحاسب العمومي', 9],
  ['المالية العامة والميزانية', 14],
]);

// Approved category profile requested after the initial quality curation.
// n=3 remains fully represented because every valid n=3 record is retained;
// scarce n=2 drafts are used only where available, while n=1/n=4 remain
// materially represented without changing a question's answer key.
const redistributionTargets = new Map([
  ['الضرائب والدين العام', new Map([[1, 9], [2, 9], [3, 4], [4, 3]])],
  ['الاقتصاد والحوكمة', new Map([[3, 20]])],
  ['المحاسبة والعمليات المالية العمومية', new Map([[1, 36], [2, 20], [3, 29], [4, 15]])],
  ['الرقابة والتفتيش المالي', new Map([[1, 22], [2, 5], [3, 13], [4, 10]])],
  ['الخزينة والآمر بالصرف والمحاسب العمومي', new Map([[1, 33], [2, 6], [3, 13], [4, 13]])],
  ['المالية العامة والميزانية', new Map([[1, 3], [2, 10], [3, 27]])],
]);

function stableRank(value) {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function optionText(option) {
  return option?.text?.ar?.trim() || '';
}

function validateQuestion(question) {
  if (!Array.isArray(question.options) || question.options.length !== 5) {
    throw new Error(`${question.id}: expected exactly five options`);
  }
  const optionIds = question.options.map((option) => option.optionId);
  const texts = question.options.map(optionText);
  if (new Set(optionIds).size !== 5 || optionIds.some((id) => !id)) {
    throw new Error(`${question.id}: option IDs must be five unique values`);
  }
  if (new Set(texts).size !== 5 || texts.some((text) => !text)) {
    throw new Error(`${question.id}: options must be five non-empty, unique Arabic strings`);
  }
  if (!Array.isArray(question.correctAnswers) || question.correctAnswers.length < 1 || question.correctAnswers.length > 4) {
    throw new Error(`${question.id}: expected 1–4 correct answers`);
  }
  if (question.correctAnswers.some((id) => !optionIds.includes(id))) {
    throw new Error(`${question.id}: answer key references an unknown option`);
  }
}

function allocateCaseNeeds(bucketRows, desired) {
  const allocations = bucketRows.map(({ target, candidates }) => {
    const availableCases = candidates.filter((question) => question.case).length;
    const availableNonCases = candidates.length - availableCases;
    const expected = (target * availableCases) / candidates.length;
    const minimum = Math.max(0, target - availableNonCases);
    return { target, availableCases, minimum, expected, count: Math.max(minimum, Math.min(target, Math.floor(expected))) };
  });
  let remaining = desired - allocations.reduce((sum, row) => sum + row.count, 0);
  const eligible = () => allocations
    .map((row, index) => ({ index, room: Math.min(row.target, row.availableCases) - row.count, remainder: row.expected - Math.floor(row.expected) }))
    .filter((row) => row.room > 0)
    .sort((a, b) => b.remainder - a.remainder || b.room - a.room || a.index - b.index);
  while (remaining > 0) {
    const next = eligible()[0];
    if (!next) throw new Error('Not enough case studies to meet the selected case-study target.');
    allocations[next.index].count += 1;
    remaining -= 1;
  }
  while (remaining < 0) {
    const next = allocations
      .map((row, index) => ({ index, count: row.count, minimum: row.minimum, remainder: row.expected - Math.floor(row.expected) }))
      .filter((row) => row.count > row.minimum)
      .sort((a, b) => a.remainder - b.remainder || b.count - a.count || a.index - b.index)[0];
    if (!next) throw new Error(`Could not reduce case-study allocation to ${desired}; minimum feasible is ${allocations.reduce((sum, row) => sum + row.minimum, 0)}.`);
    allocations[next.index].count -= 1;
    remaining += 1;
  }
  return allocations.map((row) => row.count);
}

function selectBucket(candidates, target, caseNeed, forcedId) {
  const forced = candidates.filter((question) => question.id === forcedId);
  if (forced.length > 1) throw new Error(`Duplicate forced ID ${forcedId}`);
  const forcedCaseCount = forced.filter((question) => question.case).length;
  if (forced.length > target || forcedCaseCount > caseNeed) {
    throw new Error(`Forced question ${forcedId} cannot fit its bucket target.`);
  }
  const remaining = candidates.filter((question) => question.id !== forcedId);
  const selectRanked = (pool, count) => pool
    .slice()
    .sort((a, b) => stableRank(a.id) - stableRank(b.id) || a.id.localeCompare(b.id))
    .slice(0, count);
  const selectedCases = selectRanked(remaining.filter((question) => question.case), caseNeed - forcedCaseCount);
  const selectedCaseIds = new Set(selectedCases.map((question) => question.id));
  const selectedNonCases = selectRanked(
    remaining.filter((question) => !selectedCaseIds.has(question.id) && !question.case),
    target - forced.length - selectedCases.length,
  );
  const selected = [...forced, ...selectedCases, ...selectedNonCases];
  if (selected.length !== target || selected.filter((question) => question.case).length !== caseNeed) {
    throw new Error(`Could not fill a bucket with ${target} questions and ${caseNeed} case studies.`);
  }
  return selected;
}

function summarize(selected) {
  const categories = {};
  const n = {};
  const positions = [0, 0, 0, 0, 0];
  for (const question of selected) {
    categories[question.category] = (categories[question.category] || 0) + 1;
    const answerCount = question.correctAnswers.length;
    n[answerCount] = (n[answerCount] || 0) + 1;
    const ids = question.options.map((option) => option.optionId);
    for (const answer of question.correctAnswers) positions[ids.indexOf(answer)] += 1;
  }
  return { categories, n, cases: selected.filter((question) => question.case).length, positions };
}

async function runQa(label) {
  const { stdout, stderr } = await execFileAsync(process.execPath, ['scripts/verify-question-bank.mjs', TRACK_ID], {
    cwd: process.cwd(),
    env: process.env,
  });
  console.log(`QA after ${label}:\n${stdout}${stderr}`.trim());
}

function chooseForRedistribution(approved, drafts, count) {
  return [...approved]
    .sort((a, b) => stableRank(a.id) - stableRank(b.id) || a.id.localeCompare(b.id))
    .slice(0, count)
    .concat(
      [...drafts]
        .sort((a, b) => Number(b.case) - Number(a.case) || stableRank(a.id) - stableRank(b.id) || a.id.localeCompare(b.id))
        .slice(0, Math.max(0, count - approved.length)),
    )
    .slice(0, count);
}

async function redistributeApprovedPool(db) {
  const snapshot = await db.collection('questions').where('trackId', '==', TRACK_ID).get();
  if (snapshot.size !== EXPECTED_APPROVED) throw new Error(`Expected ${EXPECTED_APPROVED} track records, found ${snapshot.size}.`);
  const all = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  for (const question of all) validateQuestion(question);
  const selected = [];
  for (const [category, targets] of redistributionTargets) {
    for (const [answerCount, count] of targets) {
      const matching = all.filter((question) => question.category === category && question.correctAnswers.length === answerCount);
      const approved = matching.filter((question) => question.status === 'approved');
      const drafts = matching.filter((question) => question.status === 'draft');
      if (matching.length < count) throw new Error(`${category}, n=${answerCount}: need ${count}, found ${matching.length}.`);
      selected.push(...chooseForRedistribution(approved, drafts, count));
    }
  }
  if (selected.length !== RETAINED_TOTAL || new Set(selected.map((question) => question.id)).size !== RETAINED_TOTAL) {
    throw new Error('Redistribution does not select exactly 300 unique questions.');
  }
  const selectedIds = new Set(selected.map((question) => question.id));
  const updates = all
    .filter((question) => (selectedIds.has(question.id) ? question.status !== 'approved' : question.status === 'approved'))
    .map((question) => ({ id: question.id, status: selectedIds.has(question.id) ? 'approved' : 'draft' }));
  const report = summarize(selected);
  console.log(JSON.stringify({
    mode: apply ? 'apply redistribution' : 'dry-run redistribution',
    selected: report,
    promotions: updates.filter((update) => update.status === 'approved').length,
    demotions: updates.filter((update) => update.status === 'draft').length,
    ...(summaryOnly ? {} : { selectedIds: selected.map((question) => ({ id: question.id, rationale: `retained for requested ${question.category} coverage; n=${question.correctAnswers.length}; ${question.case ? 'case-study' : 'theory'} coverage` })) }),
  }, null, 2));
  if (!apply) return;
  const batch = db.batch();
  for (const update of updates) batch.update(db.collection('questions').doc(update.id), { status: update.status });
  await batch.commit();
  console.log(`Redistributed ${updates.length} status changes (${updates.filter((update) => update.status === 'approved').length} promotions, ${updates.filter((update) => update.status === 'draft').length} demotions).`);
  await runQa('category redistribution');
}

async function main() {
  const { projectId, usingRealProject } = resolveTarget();
  if (!usingRealProject) throw new Error('Refusing to curate the emulator. Configure credentials for the real project.');
  const db = getFirestore(initializeApp({ projectId }));
  if (redistribute) {
    await redistributeApprovedPool(db);
    return;
  }
  const snapshot = await db.collection('questions').where('trackId', '==', TRACK_ID).where('status', '==', 'approved').get();
  if (snapshot.size !== EXPECTED_APPROVED) {
    throw new Error(`Expected ${EXPECTED_APPROVED} approved questions, found ${snapshot.size}; refusing to make a stale selection.`);
  }
  const approved = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const knownDuplicate = approved.find((question) => question.id === DUPLICATE_OPTION_ID);
  if (!knownDuplicate) throw new Error(`Known duplicate question ${DUPLICATE_OPTION_ID} is not approved.`);

  // Validate all records after applying the controlled repair in memory.
  const repairedOptions = knownDuplicate.options.map((option) => (
    option.optionId === 'c'
      ? { ...option, text: { ...option.text, ar: 'تحديد سعر الفائدة الأساسي وإدارة السياسة النقدية للدولة' } }
      : option
  ));
  const repaired = { ...knownDuplicate, options: repairedOptions };
  for (const question of approved) validateQuestion(question.id === repaired.id ? repaired : question);

  const byCategoryAndN = new Map();
  for (const question of approved) {
    const key = `${question.category}\u0000${question.correctAnswers.length}`;
    if (!byCategoryAndN.has(key)) byCategoryAndN.set(key, []);
    byCategoryAndN.get(key).push(question.id === repaired.id ? repaired : question);
  }

  const selected = [];
  for (const [category, categoryTarget] of categoryTargets) {
    const targets = bucketTargets.get(category);
    if (!targets || [...targets.values()].reduce((sum, count) => sum + count, 0) !== categoryTarget) {
      throw new Error(`Invalid bucket targets for ${category}.`);
    }
    const rows = [...targets.entries()].map(([answerCount, target]) => {
      const candidates = byCategoryAndN.get(`${category}\u0000${answerCount}`) || [];
      if (candidates.length < target) throw new Error(`${category}, n=${answerCount}: need ${target}, found ${candidates.length}.`);
      return { answerCount, target, candidates };
    });
    const forcedRow = rows.find((row) => row.candidates.some((question) => question.id === DUPLICATE_OPTION_ID));
    const adjustedCaseTarget = caseTargets.get(category) - (forcedRow?.candidates.find((question) => question.id === DUPLICATE_OPTION_ID)?.case ? 1 : 0);
    const rowsWithoutForced = rows.map((row) => ({
      ...row,
      target: row.target - (row === forcedRow ? 1 : 0),
      candidates: row.candidates.filter((question) => question.id !== DUPLICATE_OPTION_ID),
    }));
    const caseNeeds = allocateCaseNeeds(rowsWithoutForced, adjustedCaseTarget);
    rows.forEach((row, index) => {
      const forcedId = row === forcedRow ? DUPLICATE_OPTION_ID : undefined;
      const target = row.target;
      const caseNeed = caseNeeds[index] + (row === forcedRow && knownDuplicate.case ? 1 : 0);
      selected.push(...selectBucket(row.candidates, target, caseNeed, forcedId));
    });
  }

  if (selected.length !== RETAINED_TOTAL || new Set(selected.map((question) => question.id)).size !== RETAINED_TOTAL) {
    throw new Error('Selection does not contain exactly 300 unique questions.');
  }
  const report = summarize(selected);
  const selectedIds = new Set(selected.map((question) => question.id));
  const nonSelected = approved.filter((question) => !selectedIds.has(question.id));
  if (nonSelected.length !== EXPECTED_APPROVED - RETAINED_TOTAL) throw new Error('Non-selected count is not 548.');

  console.log(JSON.stringify({
    mode: apply ? 'apply' : 'dry-run',
    selected: report,
    ...(summaryOnly ? {} : { selectedIds: selected.map((question) => ({
      id: question.id,
      rationale: `retained for ${question.category}; n=${question.correctAnswers.length}; ${question.case ? 'case-study' : 'theory'} coverage`,
    })) }),
    nonSelectedCount: nonSelected.length,
    repairedQuestion: DUPLICATE_OPTION_ID,
  }, null, 2));
  if (!apply) return;

  // Recoverable mutation only: the 548 unselected documents become drafts.
  for (let index = 0; index < nonSelected.length; index += 400) {
    const batch = db.batch();
    for (const question of nonSelected.slice(index, index + 400)) {
      batch.update(db.collection('questions').doc(question.id), { status: 'draft' });
    }
    await batch.commit();
    console.log(`Drafted batch ${Math.floor(index / 400) + 1}: ${Math.min(400, nonSelected.length - index)} documents.`);
    await runQa(`draft batch ${Math.floor(index / 400) + 1}`);
  }
  await db.collection('questions').doc(DUPLICATE_OPTION_ID).update({ options: repairedOptions });
  console.log(`Repaired duplicate option on ${DUPLICATE_OPTION_ID}.`);
  await runQa('duplicate-option repair');
}

main().catch((error) => {
  console.error('Muraqib Khazina curation failed:', error);
  process.exit(1);
});
