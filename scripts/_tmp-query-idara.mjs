import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
import { writeFileSync } from 'node:fs';

const { projectId } = resolveTarget();
initializeApp({ projectId });
const db = getFirestore();

const TRACK_ID = 'muraqib-hadaeq-atfal';
const CATEGORY = 'إدارة وتسيير حدائق الأطفال ومهام المراقبة';

const snap = await db.collection('questions')
  .where('trackId', '==', TRACK_ID)
  .where('category', '==', CATEGORY)
  .get();

console.log('Count:', snap.size);
const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
writeFileSync(
  'C:/Users/medva/AppData/Local/Temp/claude/C--Users-medva-Desktop-mauriexam/bfc384a7-1617-4fa1-b9a8-f9f357732dab/scratchpad/existing-idara-14.json',
  JSON.stringify(docs, null, 2),
  'utf8'
);
console.log('Written.');
process.exit(0);
