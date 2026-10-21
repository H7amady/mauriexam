import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
import { fixText, newSamples } from './fix-arabic-lam-alef.mjs';

const { projectId } = resolveTarget();
const app = initializeApp({ projectId });
const db = getFirestore(app);
const snap = await db.collection('questions')
  .where('trackId','==','muharrir-idara')
  .where('category','==','الثقافة الإدارية العامة للوظيفة العمومية')
  .get();

let hits = 0;
const samples = newSamples();
for (const doc of snap.docs) {
  const data = doc.data();
  const texts = [data.question.ar, data.explanation.ar, data.topic, ...data.options.map(o=>o.text.ar)];
  for (const t of texts) {
    const result = fixText(t, samples);
    if (result && result.changed) {
      hits += 1;
      console.log('BEFORE:', t);
      console.log('AFTER :', result.fixed);
      console.log('---');
    }
  }
}
console.log(`Total texts with a suggested fix: ${hits}`);
