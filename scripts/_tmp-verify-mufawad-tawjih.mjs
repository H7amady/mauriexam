#!/usr/bin/env node
// Self-verification for mufawad-shabab / التوجيه والإدماج السوسيومهني للشباب.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId, usingRealProject } = resolveTarget();
if (!usingRealProject) {
  console.error('Needs GOOGLE_APPLICATION_CREDENTIALS.');
  process.exit(1);
}

const TRACK_ID = 'mufawad-shabab';
const CATEGORY = 'التوجيه والإدماج السوسيومهني للشباب';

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
  let badOptionCount = 0;
  const stemSet = new Set();
  let dupStems = 0;
  const nCounts = {};
  const weightCounts = {};
  let caseCount = 0;
  const posCounts = { a: 0, b: 0, c: 0, d: 0, e: 0 };

  for (const q of docs) {
    if (!q.options || q.options.length !== 5) badOptionCount++;
    if (stemSet.has(q.question?.ar)) dupStems++;
    stemSet.add(q.question?.ar);
    const n = q.correctAnswers?.length || 0;
    nCounts[n] = (nCounts[n] || 0) + 1;
    weightCounts[q.weight] = (weightCounts[q.weight] || 0) + 1;
    if (q.case) caseCount++;
    for (const letter of q.correctAnswers || []) posCounts[letter] = (posCounts[letter] || 0) + 1;
  }

  console.log('Bad option count (!=5):', badOptionCount);
  console.log('Duplicate stems:', dupStems);
  console.log('n-distribution:', nCounts);
  console.log('weight distribution:', weightCounts);
  console.log('case-study count:', caseCount, `(${((caseCount / docs.length) * 100).toFixed(1)}%)`);
  console.log('correct-answer position counts (a-e):', posCounts);

  // meta-clue / number-leak scan
  const metaClueRe = /(وفق|بحسب) (المذكرة|الوثيقة|النص|الفصل)/;
  const dualLeakRe = /(الإجابتين|العبارتين|الأسلوبين|الطريقتين|الخيارين)/;
  let metaHits = 0, dualHits = 0;
  for (const q of docs) {
    if (metaClueRe.test(q.question?.ar || '')) { metaHits++; console.log('META CLUE:', q.question.ar); }
    if (dualLeakRe.test(q.question?.ar || '')) { dualHits++; console.log('DUAL LEAK:', q.question.ar); }
  }
  console.log('meta-clue hits:', metaHits, 'dual-form leak hits:', dualHits);

  // filler-decoy scan
  const fillerRe = /(لا شيء مما سبق|كل ما سبق خاطئ|كل ما سبق صحيح)/;
  let fillerCount = 0, fillerCorrect = 0;
  for (const q of docs) {
    for (const opt of q.options) {
      if (fillerRe.test(opt.text?.ar || '')) {
        fillerCount++;
        if (q.correctAnswers.includes(opt.optionId)) fillerCorrect++;
      }
    }
  }
  console.log('filler-phrase options found:', fillerCount, 'ever correct:', fillerCorrect);

  // ---- Exploit test: sort options by text length, guess N longest / N shortest ----
  function scoreGuess(guessFn) {
    let totalScore = 0;
    let maxScore = 0;
    for (const q of docs) {
      const n = q.correctAnswers.length;
      const m = 5 - n;
      const guessSet = guessFn(q);
      let score = 0;
      for (const opt of q.options) {
        const isCorrect = q.correctAnswers.includes(opt.optionId);
        const guessed = guessSet.has(opt.optionId);
        if (guessed && isCorrect) score += 1 / n;
        if (guessed && !isCorrect) score -= 1 / m;
      }
      score = Math.max(0, score);
      totalScore += score * q.weight;
      maxScore += q.weight;
    }
    return (totalScore / maxScore) * 100;
  }

  function longestNGuess(q) {
    const n = q.correctAnswers.length;
    const sorted = [...q.options].sort((a, b) => (b.text.ar.length - a.text.ar.length));
    return new Set(sorted.slice(0, n).map((o) => o.optionId));
  }
  function shortestNGuess(q) {
    const n = q.correctAnswers.length;
    const sorted = [...q.options].sort((a, b) => (a.text.ar.length - b.text.ar.length));
    return new Set(sorted.slice(0, n).map((o) => o.optionId));
  }

  const longestScore = scoreGuess(longestNGuess);
  const shortestScore = scoreGuess(shortestNGuess);
  console.log(`Exploit test - guess ${'N-longest'}: ${longestScore.toFixed(2)}%`);
  console.log(`Exploit test - guess ${'N-shortest'}: ${shortestScore.toFixed(2)}%`);

  // ---- Monte Carlo floor: random reassignment of which options are correct
  // (n held fixed per question, real text lengths held fixed), run the same
  // "longest-N" guess strategy against random ground truth, many trials.
  function shuffleIdx(n) {
    const arr = Array.from({ length: n }, (_, i) => i);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const TRIALS = 2000;
  let mcTotal = 0;
  for (let t = 0; t < TRIALS; t++) {
    let totalScore = 0;
    let maxScore = 0;
    for (const q of docs) {
      const n = q.correctAnswers.length;
      const m = 5 - n;
      // random ground truth over the 5 options (same n), independent of text
      const idx = shuffleIdx(5);
      const randomCorrectIdx = new Set(idx.slice(0, n));
      // guess = N-longest (fixed strategy, based on real text lengths)
      const sortedIdx = q.options
        .map((o, i) => ({ i, len: o.text.ar.length }))
        .sort((a, b) => b.len - a.len)
        .slice(0, n)
        .map((o) => o.i);
      const guessSet = new Set(sortedIdx);
      let score = 0;
      for (let i = 0; i < 5; i++) {
        const isCorrect = randomCorrectIdx.has(i);
        const guessed = guessSet.has(i);
        if (guessed && isCorrect) score += 1 / n;
        if (guessed && !isCorrect) score -= 1 / m;
      }
      score = Math.max(0, score);
      totalScore += score * q.weight;
      maxScore += q.weight;
    }
    mcTotal += (totalScore / maxScore) * 100;
  }
  const mcFloor = mcTotal / TRIALS;
  console.log(`Monte Carlo random-truth floor (${TRIALS} trials): ${mcFloor.toFixed(2)}%`);
  console.log(`Delta (longest-guess vs floor): ${(longestScore - mcFloor).toFixed(2)} points`);
  console.log(`Delta (shortest-guess vs floor): ${(shortestScore - mcFloor).toFixed(2)} points`);

  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
