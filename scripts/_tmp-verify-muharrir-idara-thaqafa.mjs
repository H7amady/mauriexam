// Self-verification for muharrir-idara / الثقافة الإدارية العامة للوظيفة العمومية.
// Read-only. Scoped to trackId + category.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId: PROJECT_ID } = resolveTarget();
const TRACK_ID = 'muharrir-idara';
const CATEGORY = 'الثقافة الإدارية العامة للوظيفة العمومية';

function scoreGuess(questions, pickFn) {
  // Returns average % of the per-question max score achieved by a guess
  // strategy, aggregated across all questions (each question weighted
  // equally at 100% max for this diagnostic, independent of the real
  // 1.2/1.8/3.0 weight — we're measuring the *exploit floor*, not a grade).
  let totalPct = 0;
  for (const q of questions) {
    const n = q.correctAnswers.length;
    const m = 5 - n;
    const guessedIds = pickFn(q);
    let raw = 0;
    for (const opt of q.options) {
      const isCorrect = q.correctAnswers.includes(opt.optionId);
      const isGuessed = guessedIds.includes(opt.optionId);
      if (isGuessed && isCorrect) raw += 1 / n;
      else if (isGuessed && !isCorrect) raw -= 1 / m;
    }
    raw = Math.max(0, raw); // floors at 0 per question, per this engine
    totalPct += raw; // max possible raw per question is 1.0 (all correct boxes, no wrong ones)
  }
  return (totalPct / questions.length) * 100;
}

function longestNGuess(q) {
  const n = q.correctAnswers.length;
  return [...q.options]
    .sort((a, b) => b.text.ar.length - a.text.ar.length)
    .slice(0, n)
    .map((o) => o.optionId);
}
function shortestNGuess(q) {
  const n = q.correctAnswers.length;
  return [...q.options]
    .sort((a, b) => a.text.ar.length - b.text.ar.length)
    .slice(0, n)
    .map((o) => o.optionId);
}

function monteCarloFloor(questions, trials = 2000) {
  let sum = 0;
  for (let t = 0; t < trials; t += 1) {
    let totalPct = 0;
    for (const q of questions) {
      const n = q.correctAnswers.length;
      const m = 5 - n;
      const ids = q.options.map((o) => o.optionId);
      // randomly choose n "correct" ids (independent of real answer key)
      const shuffled = [...ids].sort(() => Math.random() - 0.5);
      const fakeCorrect = shuffled.slice(0, n);
      // guess strategy: also random n ids (simulating "no useful signal")
      const guessShuffled = [...ids].sort(() => Math.random() - 0.5);
      const guessed = guessShuffled.slice(0, n);
      let raw = 0;
      for (const id of ids) {
        const isCorrect = fakeCorrect.includes(id);
        const isGuessed = guessed.includes(id);
        if (isGuessed && isCorrect) raw += 1 / n;
        else if (isGuessed && !isCorrect) raw -= 1 / m;
      }
      raw = Math.max(0, raw);
      totalPct += raw;
    }
    sum += (totalPct / questions.length) * 100;
  }
  return sum / trials;
}

async function main() {
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);

  const snap = await db
    .collection('questions')
    .where('trackId', '==', TRACK_ID)
    .where('category', '==', CATEGORY)
    .get();

  const questions = snap.docs.map((d) => d.data());
  console.log(`Fetched ${questions.length} questions for category "${CATEGORY}".`);

  // 1) exactly 5 options, a-e
  let badOptions = 0;
  for (const q of questions) {
    const ids = q.options.map((o) => o.optionId).sort().join('');
    if (q.options.length !== 5 || ids !== 'abcde') badOptions += 1;
  }
  console.log(`Questions with != 5 options or bad option ids: ${badOptions}`);

  // 2) duplicate stems
  const stemCounts = new Map();
  for (const q of questions) {
    const s = q.question.ar;
    stemCounts.set(s, (stemCounts.get(s) || 0) + 1);
  }
  const dupes = [...stemCounts.entries()].filter(([, c]) => c > 1);
  console.log(`Duplicate stems: ${dupes.length}`);

  // 3) n-distribution
  const nCounts = {};
  for (const q of questions) {
    const n = q.correctAnswers.length;
    nCounts[n] = (nCounts[n] || 0) + 1;
  }
  console.log('n-distribution:', nCounts);

  // 4) weight distribution
  const wCounts = {};
  for (const q of questions) {
    wCounts[q.weight] = (wCounts[q.weight] || 0) + 1;
  }
  console.log('weight-distribution:', wCounts);

  // 5) case share
  const caseCount = questions.filter((q) => q.case).length;
  console.log(`case:true count = ${caseCount} / ${questions.length} (${((caseCount / questions.length) * 100).toFixed(1)}%)`);

  // 6) correct-answer position distribution (per option-slot, across all correct marks)
  const posCounts = { a: 0, b: 0, c: 0, d: 0, e: 0 };
  let totalMarks = 0;
  for (const q of questions) {
    for (const id of q.correctAnswers) {
      posCounts[id] += 1;
      totalMarks += 1;
    }
  }
  console.log('correct-answer letter distribution (of total correct marks):');
  for (const [k, v] of Object.entries(posCounts)) {
    console.log(`  ${k}: ${v} (${((v / totalMarks) * 100).toFixed(1)}%)`);
  }

  // 7) exploit test
  const longestPct = scoreGuess(questions, longestNGuess);
  const shortestPct = scoreGuess(questions, shortestNGuess);
  const floorPct = monteCarloFloor(questions);
  console.log(`\nExploit test (avg %% of max per-question score):`);
  console.log(`  "pick N longest options" guess:  ${longestPct.toFixed(2)}%`);
  console.log(`  "pick N shortest options" guess: ${shortestPct.toFixed(2)}%`);
  console.log(`  Monte Carlo random-assignment floor (2000 trials): ${floorPct.toFixed(2)}%`);
  console.log(`  Delta (longest - floor): ${(longestPct - floorPct).toFixed(2)} points`);
  console.log(`  Delta (shortest - floor): ${(shortestPct - floorPct).toFixed(2)} points`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Verification failed:', error);
    process.exit(1);
  });
