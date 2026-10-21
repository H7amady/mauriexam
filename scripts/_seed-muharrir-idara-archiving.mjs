// One-off seeding script for muharrir-idara / تنظيم الملفات وحفظ الوثائق والأرشفة الإدارية.
// Writes in batches of 10. Delete after use.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
import { QUESTIONS, CATEGORY, TRACK_ID } from './_muharrir-idara-archiving-data.mjs';

const { projectId, usingRealProject } = resolveTarget();
if (!usingRealProject) {
  console.error('GOOGLE_APPLICATION_CREDENTIALS not set — refusing to seed emulator by accident for this task.');
  process.exit(1);
}

const app = initializeApp({ projectId });
const db = getFirestore(app);

// Pre-flight checks
console.log(`Total questions to write: ${QUESTIONS.length}`);

// duplicate stem check
const stems = new Set();
let dupCount = 0;
for (const q of QUESTIONS) {
  if (stems.has(q.stem)) {
    dupCount++;
    console.error('DUPLICATE STEM:', q.stem);
  }
  stems.add(q.stem);
}
console.log('Duplicate stems:', dupCount);

// option count check
for (const [i, q] of QUESTIONS.entries()) {
  if (q.options.length !== 5) {
    console.error(`Q${i + 1} has ${q.options.length} options, expected 5`);
    process.exit(1);
  }
  if (!q.correctAnswers || q.correctAnswers.length < 1 || q.correctAnswers.length > 4) {
    console.error(`Q${i + 1} has invalid correctAnswers`, q.correctAnswers);
    process.exit(1);
  }
}

const nCounts = {};
const weightCounts = {};
let caseCount = 0;
for (const q of QUESTIONS) {
  nCounts[q.correctAnswers.length] = (nCounts[q.correctAnswers.length] || 0) + 1;
  weightCounts[q.weight] = (weightCounts[q.weight] || 0) + 1;
  if (q.case) caseCount++;
}
console.log('n-distribution:', nCounts);
console.log('weight-distribution:', weightCounts);
console.log('case-study count:', caseCount, `(${((caseCount / QUESTIONS.length) * 100).toFixed(1)}%)`);

// Write in batches of 10
const BATCH_SIZE = 10;
let written = 0;
for (let i = 0; i < QUESTIONS.length; i += BATCH_SIZE) {
  const chunk = QUESTIONS.slice(i, i + BATCH_SIZE);
  const batch = db.batch();
  for (const q of chunk) {
    const ref = db.collection('questions').doc();
    batch.set(ref, {
      trackId: TRACK_ID,
      category: CATEGORY,
      status: 'approved',
      weight: q.weight,
      case: q.case,
      question: { ar: q.stem },
      options: q.options,
      correctAnswers: q.correctAnswers,
      explanation: { ar: q.explanation },
      topic: q.topic,
      createdAt: Timestamp.now(),
    });
  }
  await batch.commit();
  written += chunk.length;
  console.log(`Wrote batch, total written: ${written}/${QUESTIONS.length}`);
}

console.log('DONE writing all questions.');
