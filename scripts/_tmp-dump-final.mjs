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
qs.forEach((q,i) => {
  console.log(`\n[${i+1}] (n=${q.correctAnswers.length}, w=${q.weight}, case=${q.case}) ${q.topic}`);
  console.log('Q: ' + q.question.ar);
  q.options.forEach(o => console.log(`  ${o.optionId}${q.correctAnswers.includes(o.optionId)?'*':' '}: ${o.text.ar}`));
  console.log('E: ' + q.explanation.ar);
});
