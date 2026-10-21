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
for (const q of qs) {
  const n = q.correctAnswers.length;
  const sorted = [...q.options].sort((a,b)=>b.text.ar.length - a.text.ar.length);
  const longestIds = sorted.slice(0,n).map(o=>o.optionId).sort();
  const correctIds = [...q.correctAnswers].sort();
  const match = JSON.stringify(longestIds) === JSON.stringify(correctIds);
  const overlap = longestIds.filter(id=>correctIds.includes(id)).length;
  console.log(`${match ? 'EXACT ' : ''}overlap=${overlap}/${n}  topic="${q.topic}"`);
  if (overlap > 0) {
    q.options.forEach(o => console.log(`   ${o.optionId}${correctIds.includes(o.optionId)?'*':' '} len=${o.text.ar.length}  ${o.text.ar.slice(0,50)}`));
  }
}
