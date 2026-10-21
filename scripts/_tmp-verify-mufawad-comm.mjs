// TEMP self-verification for mufawad-shabab / "الاتصال والإعلام والعمل الميداني مع الشباب".
// Read-only except for nothing (no writes). DELETE after use.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
import { fixText } from './fix-arabic-lam-alef.mjs';

const { projectId: PROJECT_ID } = resolveTarget();
const TRACK_ID = 'mufawad-shabab';
const CATEGORY = 'الاتصال والإعلام والعمل الميداني مع الشباب';

async function main() {
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);

  const snap = await db.collection('questions')
    .where('trackId', '==', TRACK_ID)
    .where('category', '==', CATEGORY)
    .get();

  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  console.log(`Total docs in this category: ${docs.length}`);

  // --- lam-alef corruption scan ---
  const samples = [];
  let corruptionHits = 0;
  for (const q of docs) {
    const fields = [q.question?.ar, q.explanation?.ar, ...(q.options || []).map((o) => o.text?.ar)];
    for (const f of fields) {
      if (!f) continue;
      const fixed = fixText(f, samples);
      if (fixed !== f) corruptionHits += 1;
    }
  }
  console.log(`Lam-alef corruption hits: ${corruptionHits}`);
  if (samples.length) console.log('Samples:', samples.slice(0, 10));

  // --- exactly 5 options, valid correctAnswers subset ---
  let badOptionCount = 0;
  let badCorrect = 0;
  for (const q of docs) {
    if (!q.options || q.options.length !== 5) { badOptionCount += 1; console.log('BAD OPTION COUNT', q.id, q.options?.length); }
    const ids = (q.options || []).map((o) => o.optionId);
    for (const c of q.correctAnswers || []) {
      if (!ids.includes(c)) { badCorrect += 1; console.log('BAD CORRECT REF', q.id, c); }
    }
  }
  console.log(`Docs with option count != 5: ${badOptionCount}`);
  console.log(`Correct-answer refs not in options: ${badCorrect}`);

  // --- duplicate stems ---
  const stemCounts = new Map();
  for (const q of docs) {
    const s = q.question?.ar?.trim();
    stemCounts.set(s, (stemCounts.get(s) || 0) + 1);
  }
  const dups = [...stemCounts.entries()].filter(([, c]) => c > 1);
  console.log(`Duplicate stems: ${dups.length}`, dups);

  // --- filler/meta-clue scan ---
  const fillerPatterns = [/لا شيء مما سبق/, /كل ما سبق/, /جميع ما سبق/];
  const metaPatterns = [/وفق المذكرة/, /وفق النص/, /وفق الوثيقة/, /أوردت(?:ه|ها) المذكرة/, /حسب المذكرة/];
  const dualLeakPatterns = [/العبارتين/, /الإجابتين/, /الخيارين/, /اختر الإجابتين/];
  let fillerHits = 0, metaHits = 0, dualHits = 0;
  for (const q of docs) {
    const allText = [q.question?.ar, ...(q.options || []).map((o) => o.text?.ar)].join(' ');
    if (fillerPatterns.some((p) => p.test(allText))) { fillerHits += 1; console.log('FILLER', q.id); }
    if (metaPatterns.some((p) => p.test(allText))) { metaHits += 1; console.log('META-CLUE', q.id); }
    if (dualLeakPatterns.some((p) => p.test(allText))) { dualHits += 1; console.log('DUAL-LEAK', q.id); }
  }
  console.log(`Filler-decoy hits: ${fillerHits}, meta-clue hits: ${metaHits}, dual-form answer-count-leak hits: ${dualHits}`);

  // --- n distribution, weight distribution, case share ---
  const nCounts = new Map();
  const weightCounts = new Map();
  let caseCount = 0;
  for (const q of docs) {
    const n = (q.correctAnswers || []).length;
    nCounts.set(n, (nCounts.get(n) || 0) + 1);
    weightCounts.set(q.weight, (weightCounts.get(q.weight) || 0) + 1);
    if (q.case) caseCount += 1;
  }
  console.log('n distribution:', Object.fromEntries(nCounts));
  console.log('weight distribution:', Object.fromEntries(weightCounts));
  console.log(`case:true count: ${caseCount}/${docs.length} (${((caseCount / docs.length) * 100).toFixed(1)}%)`);

  // --- position distribution of correct answers ---
  const posCounts = new Map();
  let frontLoaded = 0;
  for (const q of docs) {
    const ids = q.options.map((o) => o.optionId);
    const positions = q.correctAnswers.map((c) => ids.indexOf(c)).sort((a, b) => a - b);
    for (const p of positions) posCounts.set(p, (posCounts.get(p) || 0) + 1);
    const isPrefix = positions.every((p, i) => p === i);
    if (isPrefix && positions.length !== 5) frontLoaded += 1;
  }
  console.log('position distribution (0=a..4=e):', Object.fromEntries(posCounts));
  console.log(`front-loaded (prefix pattern) questions: ${frontLoaded}/${docs.length}`);

  // --- exploit test: length-based guess (5 longest-option-text picks vs floor) ---
  function scoreAttempt(pickFn) {
    let total = 0;
    for (const q of docs) {
      const n = q.correctAnswers.length;
      const m = 5 - n;
      const picks = pickFn(q); // array of optionIds guessed as correct
      let qScore = 0;
      for (const optId of picks) {
        if (q.correctAnswers.includes(optId)) qScore += 1 / n;
        else qScore -= 1 / m;
      }
      qScore = Math.max(0, qScore);
      total += qScore * q.weight;
    }
    return total;
  }
  const maxTotal = docs.reduce((a, q) => a + q.weight, 0);

  // longest-N-options heuristic: guess the n longest-text options per question (using its OWN true n — worst case for candidate = knows n; still just a text-length heuristic, no domain knowledge)
  const longestScore = scoreAttempt((q) => {
    const n = q.correctAnswers.length;
    return [...q.options].sort((a, b) => b.text.ar.length - a.text.ar.length).slice(0, n).map((o) => o.optionId);
  });
  const shortestScore = scoreAttempt((q) => {
    const n = q.correctAnswers.length;
    return [...q.options].sort((a, b) => a.text.ar.length - b.text.ar.length).slice(0, n).map((o) => o.optionId);
  });
  // fixed-letter-pattern heuristic (always pick 'a', or always pick first n letters a,b,c...)
  const alwaysAScore = scoreAttempt((q) => ['a']);
  const alwaysPrefixScore = scoreAttempt((q) => {
    const n = q.correctAnswers.length;
    return ['a', 'b', 'c', 'd', 'e'].slice(0, n);
  });

  console.log(`\nMax possible (perfect) score: ${maxTotal}`);
  console.log(`Longest-option heuristic score: ${longestScore.toFixed(2)} (${((longestScore / maxTotal) * 100).toFixed(1)}%)`);
  console.log(`Shortest-option heuristic score: ${shortestScore.toFixed(2)} (${((shortestScore / maxTotal) * 100).toFixed(1)}%)`);
  console.log(`Always-'a' heuristic score: ${alwaysAScore.toFixed(2)} (${((alwaysAScore / maxTotal) * 100).toFixed(1)}%)`);
  console.log(`Always-prefix (a,b,c... up to true n) heuristic score: ${alwaysPrefixScore.toFixed(2)} (${((alwaysPrefixScore / maxTotal) * 100).toFixed(1)}%)`);

  // --- Monte Carlo floor: random n-sized guess per question (candidate knows true n but nothing else), ~2000 trials ---
  function randomPickScore() {
    let total = 0;
    for (const q of docs) {
      const n = q.correctAnswers.length;
      const m = 5 - n;
      const shuffled = [...q.options].sort(() => Math.random() - 0.5).slice(0, n).map((o) => o.optionId);
      let qScore = 0;
      for (const optId of shuffled) {
        if (q.correctAnswers.includes(optId)) qScore += 1 / n;
        else qScore -= 1 / m;
      }
      qScore = Math.max(0, qScore);
      total += qScore * q.weight;
    }
    return total;
  }
  const trials = 2000;
  let sum = 0;
  let min = Infinity, max = -Infinity;
  for (let t = 0; t < trials; t += 1) {
    const s = randomPickScore();
    sum += s;
    if (s < min) min = s;
    if (s > max) max = s;
  }
  const meanRandom = sum / trials;
  console.log(`\nMonte Carlo (${trials} trials) random-guess-with-known-n score: mean=${meanRandom.toFixed(2)} (${((meanRandom / maxTotal) * 100).toFixed(1)}%), min=${min.toFixed(2)}, max=${max.toFixed(2)}, maxTotal=${maxTotal}`);

  console.log('\nSample docs (2):');
  console.log(JSON.stringify(docs[0], null, 2));
  console.log(JSON.stringify(docs[20], null, 2));

  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
