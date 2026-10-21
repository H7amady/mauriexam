#!/usr/bin/env node
// QA gate for any Track's question bank, per CLAUDE.md's "Known Failure Mode"
// mandatory checklist: catches the exact bug class where correct answers are
// front-loaded (e.g. always option index 0), which would let a candidate
// score well with a fixed guess-pattern and zero domain knowledge.
//
// Read-only. Defaults to the emulator; set GOOGLE_APPLICATION_CREDENTIALS to
// check the real project's data instead (see scripts/lib/target-project.mjs).
//
// Usage: node scripts/verify-question-bank.mjs <trackId>

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId: PROJECT_ID } = resolveTarget();

const trackId = process.argv[2];
if (!trackId) {
  console.error('Usage: node scripts/verify-question-bank.mjs <trackId>');
  process.exit(1);
}

async function main() {
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);

  const snapshot = await db
    .collection('questions')
    .where('trackId', '==', trackId)
    .where('status', '==', 'approved')
    .get();

  if (snapshot.empty) {
    console.error(`No approved questions found for track "${trackId}".`);
    process.exit(1);
  }

  const questions = snapshot.docs.map((doc) => doc.data());
  const total = questions.length;
  const failures = [];

  // --- Check 2: position frequency of correct answers should be roughly
  // uniform (CLAUDE.md targets 15-25% per position for a 5-option bank).
  const positionCounts = new Map();
  let frontLoadedCount = 0; // Check 3: correct answer(s) occupy a literal prefix (0, 0-1, 0-1-2, ...)
  const nCounts = new Map(); // Check 5: distribution of n (correct-answer count)

  const numOptions = questions[0]?.options?.length || 5;

  for (const q of questions) {
    const optionIds = q.options.map((o) => o.optionId);
    const correctPositions = q.correctAnswers
      .map((id) => optionIds.indexOf(id))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b);

    for (const pos of correctPositions) {
      positionCounts.set(pos, (positionCounts.get(pos) || 0) + 1);
    }

    const n = correctPositions.length;
    nCounts.set(n, (nCounts.get(n) || 0) + 1);

    // A "select all" question (every option correct) has no positional
    // exploit — see Check 3's comment below for why it's excluded here too.
    const isPrefix = correctPositions.every((pos, i) => pos === i);
    if (isPrefix && n !== numOptions) frontLoadedCount += 1;
  }
  console.log(`\nQuestion bank QA — track "${trackId}" (${total} approved questions)\n`);

  console.log('Correct-answer position distribution (target: ~%s%% each for %d options):', (100 / numOptions).toFixed(0), numOptions);
  const totalCorrectSlots = [...positionCounts.values()].reduce((a, b) => a + b, 0);
  for (let pos = 0; pos < numOptions; pos += 1) {
    const count = positionCounts.get(pos) || 0;
    const pct = totalCorrectSlots > 0 ? ((count / totalCorrectSlots) * 100).toFixed(1) : '0.0';
    console.log(`  position ${pos}: ${count} (${pct}%)`);
    if (totalCorrectSlots > 0 && (count / totalCorrectSlots) > 0.40) {
      failures.push(`Position ${pos} holds ${pct}% of all correct answers (> 40%) — likely front-loaded.`);
    }
  }

  // --- Check 3: front-loaded (prefix-pattern) questions should be a small
  // minority (~10%), not the norm.
  // Baseline: for an n-correct-answer question drawn from `numOptions`
  // options, "landing exactly on the leading prefix by chance alone" has
  // probability 1/C(numOptions, n) — e.g. 1/5 for n=1, 1/10 for n=3 out of 5.
  // Flag only when the observed rate clearly exceeds chance, not naive noise
  // on a small bank (a handful of coincidental prefix-matches is expected).
  //
  // "Select all" questions (n === numOptions, every option correct) are
  // excluded from both the numerator and denominator here: with nothing to
  // guess between (every box must be checked), the correct-answer set is
  // trivially the full prefix regardless of authoring order — counting them
  // isn't measuring front-loading risk, it's measuring how many "select all"
  // questions the bank happens to have (found via mufattish-jamarik's real
  // import, 2026-08-26: 33 multi_select_all questions inflated this check to
  // a false failure even though none of them carry any positional exploit).
  const positionalTotal = total - (nCounts.get(numOptions) || 0);
  const frontLoadedPct = positionalTotal > 0 ? (frontLoadedCount / positionalTotal) * 100 : 0;
  const expectedFrontLoadedPct = (100 / numOptions) * 1.5; // 1.5x margin over pure chance
  console.log(`\nFront-loaded (prefix-pattern) questions: ${frontLoadedCount}/${positionalTotal} (${frontLoadedPct.toFixed(1)}%, chance baseline ~${(100 / numOptions).toFixed(0)}%, excluding ${nCounts.get(numOptions) || 0} "select all" questions with no positional exploit)`);
  if (positionalTotal > 0 && frontLoadedPct > expectedFrontLoadedPct) {
    failures.push(`${frontLoadedPct.toFixed(1)}% of questions have correct answers in a literal prefix pattern (chance baseline ~${(100 / numOptions).toFixed(0)}%, flag threshold ~${expectedFrontLoadedPct.toFixed(0)}%).`);
  }

  // --- Check 4: no single fixed guess-pattern should score above ~10% of
  // questions outright. Approximated here by checking the single most
  // common exact correct-answer-position-set against the total.
  const patternCounts = new Map();
  for (const q of questions) {
    const optionIds = q.options.map((o) => o.optionId);
    const key = q.correctAnswers
      .map((id) => optionIds.indexOf(id))
      .sort((a, b) => a - b)
      .join(',');
    patternCounts.set(key, (patternCounts.get(key) || 0) + 1);
  }
  const [mostCommonPattern, mostCommonCount] = [...patternCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const mostCommonPct = (mostCommonCount / total) * 100;
  // Same chance-baseline reasoning as above: a single-position pattern (n=1)
  // has ~1/numOptions chance of matching any given question, so the flag
  // threshold scales with option count rather than a flat percentage that
  // would misfire whenever n=1 questions dominate a small bank.
  const mostCommonThreshold = Math.max(10, (100 / numOptions) * 1.5);
  console.log(`Most common exact correct-position pattern: [${mostCommonPattern}] — ${mostCommonCount}/${total} (${mostCommonPct.toFixed(1)}%)`);
  if (mostCommonPct > mostCommonThreshold) {
    failures.push(`A single fixed answer-position-pattern [${mostCommonPattern}] would score ${mostCommonPct.toFixed(1)}% of questions outright (flag threshold ~${mostCommonThreshold.toFixed(0)}%).`);
  }

  // --- Check 5: n (correct-answer count) should not be dominated by one value.
  console.log('\nCorrect-answer-count (n) distribution:');
  for (const [n, count] of [...nCounts.entries()].sort((a, b) => a[0] - b[0])) {
    const pct = (count / total) * 100;
    console.log(`  n=${n}: ${count} (${pct.toFixed(1)}%)`);
    if (pct > 70) {
      failures.push(`n=${n} accounts for ${pct.toFixed(1)}% of questions (target: no single value should dominate above ~70%).`);
    }
  }

  console.log('');
  if (failures.length > 0) {
    console.error(`QA FAILED (${failures.length} issue(s)):`);
    failures.forEach((f) => console.error(`  - ${f}`));
    process.exit(1);
  }

  console.log('QA PASSED — no front-loading or fixed-guess-pattern risk detected.');
  process.exit(0);
}

main().catch((error) => {
  console.error('Question bank verification failed:', error);
  process.exit(1);
});
