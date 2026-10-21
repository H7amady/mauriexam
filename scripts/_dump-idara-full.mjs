import { resolveTarget } from './lib/target-project.mjs';
import { getFirestore } from 'firebase-admin/firestore';
import { initializeApp } from 'firebase-admin/app';
import fs from 'fs';

resolveTarget();
initializeApp();
const db = getFirestore();

const snap = await db.collection('questions')
  .where('trackId', '==', 'muraqib-hadaeq-atfal')
  .where('category', '==', 'الثقافة الإدارية العامة للوظيفة العمومية')
  .get();
console.log('total', snap.size);
const docs = snap.docs.map(d => d.data());
fs.writeFileSync('scratchpad/idara-precedent-dump.json', JSON.stringify(docs, null, 2));
process.exit(0);
