import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();
const TRACK_ID = 'mufawad-shabab';
const CATEGORY = 'التربية على المواطنة والقيم لدى الشباب';

async function main() {
  const app = initializeApp({ projectId });
  const db = getFirestore(app);
  const snap = await db.collection('questions')
    .where('trackId', '==', TRACK_ID)
    .where('category', '==', CATEGORY)
    .get();

  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  console.log('Total docs:', docs.length);

  // structural checks
  let bad5 = 0, badN = 0;
  const stemCount = new Map();
  for (const d of docs) {
    if (!d.options || d.options.length !== 5) bad5++;
    const n = d.correctAnswers.length;
    if (n < 1 || n > 4) badN++;
    stemCount.set(d.question.ar, (stemCount.get(d.question.ar) || 0) + 1);
  }
  console.log('docs with != 5 options:', bad5);
  console.log('docs with n outside 1-4:', badN);
  const dupes = [...stemCount.entries()].filter(([, c]) => c > 1);
  console.log('duplicate stems:', dupes.length, dupes);

  // n distribution
  const nDist = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const d of docs) nDist[d.correctAnswers.length]++;
  console.log('n distribution:', nDist);

  // weight distribution
  const wDist = {};
  for (const d of docs) wDist[d.weight] = (wDist[d.weight] || 0) + 1;
  console.log('weight distribution:', wDist);

  // case share
  const caseCount = docs.filter((d) => d.case).length;
  console.log('case share:', caseCount, '/', docs.length, '=', (100 * caseCount / docs.length).toFixed(1) + '%');

  // position distribution of correct answers (each correct mark counted once)
  const posCount = { a: 0, b: 0, c: 0, d: 0, e: 0 };
  let totalMarks = 0;
  for (const d of docs) {
    for (const letter of d.correctAnswers) { posCount[letter]++; totalMarks++; }
  }
  console.log('correct-mark position distribution (count):', posCount);
  console.log('correct-mark position distribution (%):', Object.fromEntries(
    Object.entries(posCount).map(([k, v]) => [k, (100 * v / totalMarks).toFixed(1) + '%'])
  ));

  // front-loaded prefix pattern check: does correctAnswers == first n letters (a,b,c...)?
  let frontLoaded = 0;
  for (const d of docs) {
    const n = d.correctAnswers.length;
    const prefix = ['a', 'b', 'c', 'd', 'e'].slice(0, n);
    const sortedCorrect = [...d.correctAnswers].sort();
    if (JSON.stringify(sortedCorrect) === JSON.stringify(prefix)) frontLoaded++;
  }
  console.log('front-loaded (prefix-pattern) questions:', frontLoaded, '/', docs.length,
    '=', (100 * frontLoaded / docs.length).toFixed(1) + '%');

  // fixed guess-pattern test: for each single letter, checking ONLY that box on every question
  // score = sum over questions of (correct ? +1/n : (checked_wrong ? -1/m : 0)), floored at 0 per question, out of weight
  function scoreFixedGuess(guessLetters) {
    let total = 0, max = 0;
    for (const d of docs) {
      const n = d.correctAnswers.length;
      const m = 5 - n;
      let qScore = 0;
      for (const letter of guessLetters) {
        if (d.correctAnswers.includes(letter)) qScore += 1 / n;
        else qScore -= 1 / m;
      }
      qScore = Math.max(0, qScore);
      qScore = Math.min(qScore, 1); // cap conceptually at "fully correct" fraction
      total += qScore * d.weight;
      max += d.weight;
    }
    return { total, max, pct: (100 * total / max) };
  }

  console.log('\n--- Fixed single-letter guess patterns ---');
  for (const letter of ['a', 'b', 'c', 'd', 'e']) {
    const r = scoreFixedGuess([letter]);
    console.log(`always check ${letter}: ${r.total.toFixed(2)}/${r.max.toFixed(2)} = ${r.pct.toFixed(1)}%`);
  }
  console.log('--- Fixed two-letter guess patterns ---');
  for (const pair of [['a', 'b'], ['a', 'c'], ['b', 'c'], ['a', 'e'], ['c', 'd'], ['d', 'e']]) {
    const r = scoreFixedGuess(pair);
    console.log(`always check ${pair.join('+')}: ${r.total.toFixed(2)}/${r.max.toFixed(2)} = ${r.pct.toFixed(1)}%`);
  }

  // check-all-5 pattern (should score near 0 since it always includes correct+wrong)
  const rAll = scoreFixedGuess(['a', 'b', 'c', 'd', 'e']);
  console.log(`always check all 5: ${rAll.total.toFixed(2)}/${rAll.max.toFixed(2)} = ${rAll.pct.toFixed(1)}%`);

  // Monte Carlo: random guessing floor (random subset of size 1-4 per question, no domain knowledge)
  function randomAttemptScore() {
    let total = 0, max = 0;
    for (const d of docs) {
      const n = d.correctAnswers.length;
      const m = 5 - n;
      // simulate a candidate randomly checking each box independently w/ p=0.5
      let qScore = 0;
      for (const letter of ['a', 'b', 'c', 'd', 'e']) {
        const checked = Math.random() < 0.5;
        if (!checked) continue;
        if (d.correctAnswers.includes(letter)) qScore += 1 / n;
        else qScore -= 1 / m;
      }
      qScore = Math.max(0, qScore);
      total += qScore * d.weight;
      max += d.weight;
    }
    return (100 * total / max);
  }
  const trials = 2000;
  let sum = 0, sumSq = 0;
  for (let i = 0; i < trials; i++) {
    const pct = randomAttemptScore();
    sum += pct; sumSq += pct * pct;
  }
  const mean = sum / trials;
  const variance = sumSq / trials - mean * mean;
  console.log(`\nMonte Carlo random-guess (p=0.5 per box, ${trials} trials): mean=${mean.toFixed(2)}% stddev=${Math.sqrt(variance).toFixed(2)}%`);

  // length-based exploit test: pick the longest option(s) per question matching n, score it
  function scoreByLength(pickLongest) {
    let total = 0, max = 0;
    for (const d of docs) {
      const n = d.correctAnswers.length;
      const m = 5 - n;
      const sorted = [...d.options].sort((x, y) => pickLongest
        ? y.text.ar.length - x.text.ar.length
        : x.text.ar.length - y.text.ar.length);
      const picked = sorted.slice(0, n).map((o) => o.optionId);
      let qScore = 0;
      for (const letter of picked) {
        if (d.correctAnswers.includes(letter)) qScore += 1 / n;
        else qScore -= 1 / m;
      }
      qScore = Math.max(0, qScore);
      total += qScore * d.weight;
      max += d.weight;
    }
    return (100 * total / max);
  }
  console.log('\nExploit test — always pick the N longest options:', scoreByLength(true).toFixed(1) + '%');
  console.log('Exploit test — always pick the N shortest options:', scoreByLength(false).toFixed(1) + '%');

  // sample 3 docs
  console.log('\n--- Sample docs ---');
  for (const d of docs.slice(0, 2)) console.log(JSON.stringify(d, null, 2));
  console.log(JSON.stringify(docs[docs.length - 1], null, 2));

  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
