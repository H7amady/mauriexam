import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { writeFileSync } from 'node:fs';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();
const app = initializeApp({ projectId });
const db = getFirestore(app);

const trackId = 'mufattish-jamarik';
const category = 'الحوكمة والنزاهة والانضباط الوظيفي';

const snap = await db.collection('questions')
  .where('trackId', '==', trackId)
  .where('category', '==', category)
  .get();

const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
writeFileSync(
  process.argv[2] || 'C:\\Users\\medva\\AppData\\Local\\Temp\\claude\\C--Users-medva-Desktop-mauriexam\\bfc384a7-1617-4fa1-b9a8-f9f357732dab\\scratchpad\\jamarik\\dump.json',
  JSON.stringify(docs, null, 2),
  'utf8'
);
console.log(`Dumped ${docs.length} questions from category "${category}".`);
process.exit(0);
