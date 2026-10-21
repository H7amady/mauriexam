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

function longestNGuess(q) {
  const n = q.correctAnswers.length;
  const sorted = [...q.options].sort((a, b) => b.text.ar.length - a.text.ar.length);
  return sorted.slice(0, n).map((o) => o.optionId);
}

for (const q of docs) {
  const guess = longestNGuess(q);
  const score = scoreGuess(q, guess);
  if (score > 0) {
    console.log(`\n[score=${score.toFixed(2)}] topic=${q.topic}`);
    console.log('stem:', q.question.ar);
    for (const o of q.options) {
      const len = o.text.ar.length;
      const isCorrect = q.correctAnswers.includes(o.optionId);
      console.log(`  ${o.optionId}${isCorrect ? '*' : ' '} (len=${len}): ${o.text.ar}`);
    }
    console.log('correctAnswers:', q.correctAnswers, 'longestGuess:', guess);
  }
}

process.exit(0);
