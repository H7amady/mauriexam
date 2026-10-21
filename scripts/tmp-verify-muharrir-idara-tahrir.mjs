import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();
initializeApp({ projectId });
const db = getFirestore();

const TRACK_ID = 'muharrir-idara';
const CATEGORY = 'التحرير الإداري وصياغة المراسلات الرسمية';

const snap = await db.collection('questions')
  .where('trackId', '==', TRACK_ID)
  .where('category', '==', CATEGORY)
  .get();

const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
console.log(`Total docs in category: ${docs.length}`);

// Structural checks
let optionCountBad = 0;
const stems = new Set();
let dupStems = 0;
for (const q of docs) {
  if (!q.options || q.options.length !== 5) optionCountBad++;
  const stem = q.question?.ar;
  if (stems.has(stem)) dupStems++;
  stems.add(stem);
}
console.log('Docs with option count != 5:', optionCountBad);
console.log('Duplicate stems:', dupStems);

// n-distribution / weight / case recount from live data
const nDist = {};
const weightDist = {};
let caseCount = 0;
for (const q of docs) {
  const n = q.correctAnswers.length;
  nDist[n] = (nDist[n] || 0) + 1;
  weightDist[q.weight] = (weightDist[q.weight] || 0) + 1;
  if (q.case) caseCount++;
}
console.log('Live n-distribution:', nDist);
console.log('Live weight-distribution:', weightDist);
console.log('Live case count:', caseCount, `(${((caseCount / docs.length) * 100).toFixed(1)}%)`);

// --- Exploit test: longest-N / shortest-N heuristic vs Monte Carlo floor ---
function scoreGuess(q, guessedIds) {
  const n = q.correctAnswers.length;
  const m = 5 - n;
  let score = 0;
  for (const opt of q.options) {
    const isCorrect = q.correctAnswers.includes(opt.optionId);
    const isGuessed = guessedIds.includes(opt.optionId);
    if (isGuessed && isCorrect) score += 1 / n;
    else if (isGuessed && !isCorrect) score -= 1 / m;
  }
  return Math.max(0, score);
}

function maxPossibleScore(q) {
  // checking exactly the correct set scores 1 (full credit)
  return 1;
}

function longestNGuess(q) {
  const n = q.correctAnswers.length;
  const sorted = [...q.options].sort((a, b) => b.text.ar.length - a.text.ar.length);
  return sorted.slice(0, n).map((o) => o.optionId);
}

function shortestNGuess(q) {
  const n = q.correctAnswers.length;
  const sorted = [...q.options].sort((a, b) => a.text.ar.length - b.text.ar.length);
  return sorted.slice(0, n).map((o) => o.optionId);
}

let longestTotal = 0;
let shortestTotal = 0;
let maxTotal = 0;
for (const q of docs) {
  longestTotal += scoreGuess(q, longestNGuess(q));
  shortestTotal += scoreGuess(q, shortestNGuess(q));
  maxTotal += maxPossibleScore(q);
}
const longestPct = (longestTotal / maxTotal) * 100;
const shortestPct = (shortestTotal / maxTotal) * 100;
console.log(`\nLongest-N heuristic score: ${longestTotal.toFixed(2)}/${maxTotal} = ${longestPct.toFixed(1)}%`);
console.log(`Shortest-N heuristic score: ${shortestTotal.toFixed(2)}/${maxTotal} = ${shortestPct.toFixed(1)}%`);

// Monte Carlo: randomly reassign which options are "correct" per question,
// holding n (count) and real text lengths fixed, to get the true chance floor
// for a length-based heuristic against this specific bank's text-length shape.
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const TRIALS = 2000;
let mcLongestSum = 0;
let mcShortestSum = 0;
for (let t = 0; t < TRIALS; t++) {
  let longestTrial = 0;
  let shortestTrial = 0;
  for (const q of docs) {
    const n = q.correctAnswers.length;
    const ids = q.options.map((o) => o.optionId);
    const shuffledCorrect = shuffle(ids).slice(0, n);
    const fakeQ = { options: q.options, correctAnswers: shuffledCorrect };
    longestTrial += scoreGuess(fakeQ, longestNGuess(fakeQ));
    shortestTrial += scoreGuess(fakeQ, shortestNGuess(fakeQ));
  }
  mcLongestSum += (longestTrial / maxTotal) * 100;
  mcShortestSum += (shortestTrial / maxTotal) * 100;
}
const mcLongestAvg = mcLongestSum / TRIALS;
const mcShortestAvg = mcShortestSum / TRIALS;
console.log(`\nMonte Carlo (${TRIALS} trials) random-reassignment floor:`);
console.log(`  Longest-N random floor: ${mcLongestAvg.toFixed(1)}%`);
console.log(`  Shortest-N random floor: ${mcShortestAvg.toFixed(1)}%`);
console.log(`\nDelta (real longest - floor): ${(longestPct - mcLongestAvg).toFixed(1)} points`);
console.log(`Delta (real shortest - floor): ${(shortestPct - mcShortestAvg).toFixed(1)} points`);

process.exit(0);
