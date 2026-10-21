// Self-verification: length-based exploit test + Monte Carlo floor, scoped strictly
// to trackId=muharrir-idara AND category=تنظيم الملفات وحفظ الوثائق والأرشفة الإدارية.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
import { CATEGORY, TRACK_ID } from './_muharrir-idara-archiving-data.mjs';

const { projectId, usingRealProject } = resolveTarget();
if (!usingRealProject) {
  console.error('This check must run against the real project.');
  process.exit(1);
}

const app = initializeApp({ projectId });
const db = getFirestore(app);

const snap = await db
  .collection('questions')
  .where('trackId', '==', TRACK_ID)
  .where('category', '==', CATEGORY)
  .get();

const docs = snap.docs.map((d) => d.data());
console.log(`Fetched ${docs.length} live questions for category "${CATEGORY}".`);

// sanity checks
let badOptionCount = 0;
const stemSet = new Set();
let dupStems = 0;
for (const q of docs) {
  if (!q.options || q.options.length !== 5) badOptionCount++;
  if (stemSet.has(q.question.ar)) dupStems++;
  stemSet.add(q.question.ar);
}
console.log('Questions with option count != 5:', badOptionCount);
console.log('Duplicate stems:', dupStems);

function scoreGuess(pickFn) {
  let correctBoxes = 0;
  let totalBoxes = 0;
  for (const q of docs) {
    const n = q.correctAnswers.length;
    const lens = q.options.map((o) => ({ id: o.optionId, len: o.text.ar.length }));
    const sorted = [...lens].sort((a, b) => pickFn(a, b));
    const guessed = new Set(sorted.slice(0, n).map((o) => o.id));
    for (const opt of q.options) {
      totalBoxes++;
      const isCorrect = q.correctAnswers.includes(opt.optionId);
      const isGuessed = guessed.has(opt.optionId);
      if (isCorrect === isGuessed) correctBoxes++;
    }
  }
  return (correctBoxes / totalBoxes) * 100;
}

const longestScore = scoreGuess((a, b) => b.len - a.len); // longest first
const shortestScore = scoreGuess((a, b) => a.len - b.len); // shortest first

console.log(`Longest-N guess accuracy (box-level %): ${longestScore.toFixed(2)}%`);
console.log(`Shortest-N guess accuracy (box-level %): ${shortestScore.toFixed(2)}%`);

// Monte Carlo: for each question, keep n and option texts fixed, randomly reassign
// which optionIds are "correct", then score the same longest/shortest heuristics
// against these randomized keys, averaged over many trials, to get a text-content-driven floor.
function monteCarlo(trials = 2000) {
  let totalLongest = 0;
  let totalShortest = 0;
  for (let t = 0; t < trials; t++) {
    let correctBoxesLongest = 0;
    let correctBoxesShortest = 0;
    let totalBoxes = 0;
    for (const q of docs) {
      const n = q.correctAnswers.length;
      const ids = q.options.map((o) => o.optionId);
      // random correct set of size n
      const shuffled = [...ids].sort(() => Math.random() - 0.5);
      const randomCorrect = new Set(shuffled.slice(0, n));

      const lens = q.options.map((o) => ({ id: o.optionId, len: o.text.ar.length }));
      const longestGuess = new Set(
        [...lens].sort((a, b) => b.len - a.len).slice(0, n).map((o) => o.id)
      );
      const shortestGuess = new Set(
        [...lens].sort((a, b) => a.len - b.len).slice(0, n).map((o) => o.id)
      );

      for (const id of ids) {
        totalBoxes++;
        const isRandomCorrect = randomCorrect.has(id);
        if (isRandomCorrect === longestGuess.has(id)) correctBoxesLongest++;
        if (isRandomCorrect === shortestGuess.has(id)) correctBoxesShortest++;
      }
    }
    totalLongest += (correctBoxesLongest / totalBoxes) * 100;
    totalShortest += (correctBoxesShortest / totalBoxes) * 100;
  }
  return {
    avgLongest: totalLongest / trials,
    avgShortest: totalShortest / trials,
  };
}

const mc = monteCarlo(2000);
console.log(`Monte Carlo (2000 trials) random-key floor — longest-guess: ${mc.avgLongest.toFixed(2)}%, shortest-guess: ${mc.avgShortest.toFixed(2)}%`);

console.log('\nDelta (real vs floor):');
console.log(`  longest: ${(longestScore - mc.avgLongest).toFixed(2)} points`);
console.log(`  shortest: ${(shortestScore - mc.avgShortest).toFixed(2)} points`);

// n distribution + weight + case from live data
const nCounts = {};
const weightCounts = {};
let caseCount = 0;
for (const q of docs) {
  nCounts[q.correctAnswers.length] = (nCounts[q.correctAnswers.length] || 0) + 1;
  weightCounts[q.weight] = (weightCounts[q.weight] || 0) + 1;
  if (q.case) caseCount++;
}
console.log('\nLive n-distribution:', nCounts);
console.log('Live weight-distribution:', weightCounts);
console.log('Live case-study share:', `${caseCount}/${docs.length}`, `(${((caseCount / docs.length) * 100).toFixed(1)}%)`);
