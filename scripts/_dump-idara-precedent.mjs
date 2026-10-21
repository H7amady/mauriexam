import { resolveTarget } from './lib/target-project.mjs';
import { getFirestore } from 'firebase-admin/firestore';
import { initializeApp } from 'firebase-admin/app';

resolveTarget();
initializeApp();
const db = getFirestore();

const tracksToCheck = ['muraqib-hadaeq-atfal', 'katib-dabt', 'mufattish-jamarik', 'mufattish-daraeb', 'muraqib-khazina'];
for (const t of tracksToCheck) {
  const snap = await db.collection('questions')
    .where('trackId', '==', t)
    .where('category', '==', 'الثقافة الإدارية العامة للوظيفة العمومية')
    .get();
  console.log(t, '->', snap.size, 'docs');
}
process.exit(0);
