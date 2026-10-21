import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
const { projectId } = resolveTarget();
const app = initializeApp({ projectId });
const db = getFirestore(app);
const snap = await db.collection('questions')
  .where('trackId','==','muharrir-idara')
  .where('category','==','الثقافة الإدارية العامة للوظيفة العمومية')
  .get();
const qs = snap.docs.map(d=>d.data());
function score(q, guessedIds) {
  const n = q.correctAnswers.length, m = 5-n;
  let raw=0;
  for (const opt of q.options) {
    const isCorrect = q.correctAnswers.includes(opt.optionId);
    const isGuessed = guessedIds.includes(opt.optionId);
    if (isGuessed && isCorrect) raw += 1/n;
    else if (isGuessed && !isCorrect) raw -= 1/m;
  }
  return Math.max(0, raw);
}
for (const q of qs) {
  const n = q.correctAnswers.length;
  const sorted = [...q.options].sort((a,b)=>b.text.ar.length - a.text.ar.length);
  const longestIds = sorted.slice(0,n).map(o=>o.optionId);
  const s = score(q, longestIds);
  if (s > 0.01) {
    console.log(`score=${s.toFixed(2)} n=${n} topic="${q.topic}"`);
    q.options.forEach(o => console.log(`   ${o.optionId}${q.correctAnswers.includes(o.optionId)?'*':' '} len=${o.text.ar.length}`));
  }
}
