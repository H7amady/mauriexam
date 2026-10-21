import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();
initializeApp({ projectId });
const db = getFirestore();
const TRACK_ID = 'muharrir-idara';
const CATEGORY = 'التحرير الإداري وصياغة المراسلات الرسمية';

const snap = await db.collection('questions')
  .where('trackId', '==', TRACK_ID).where('category', '==', CATEGORY).get();
const docs = snap.docs.map((d) => d.data());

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
function medianNGuess(q) {
  const n = q.correctAnswers.length;
  const sorted = [...q.options].sort((a,b)=>a.text.ar.length-b.text.ar.length);
  const start = Math.floor((5-n)/2);
  return sorted.slice(start, start+n).map(o=>o.optionId);
}
let total=0, max=0;
for (const q of docs) { total += scoreGuess(q, medianNGuess(q)); max+=1; }
console.log(`Median-N heuristic: ${total.toFixed(2)}/${max} = ${(total/max*100).toFixed(1)}%`);
process.exit(0);
