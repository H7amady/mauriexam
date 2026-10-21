import { initializeApp, applicationDefault, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { drawQuestions } from '../candidate-app/public/exam-draw.js';

const app = initializeApp({ credential: applicationDefault(), projectId: 'mauriexam' }, 'audit-live-tracks');
const db = getFirestore(app);
try {
  const tracksSnap = await db.collection('tracks').get();
  const rows = [];
  for (const trackDoc of tracksSnap.docs) {
    const track = trackDoc.data();
    if (track.published !== true) continue;
    const questionsSnap = await db.collection('questions').where('trackId', '==', trackDoc.id).where('status', '==', 'approved').get();
    const questions = questionsSnap.docs.map((doc) => ({ questionId: doc.id, ...doc.data() }));
    const weights = questions.reduce((out, q) => ((out[String(q.weight)] = (out[String(q.weight)] || 0) + 1), out), {});
    const categories = questions.reduce((out, q) => ((out[String(q.category)] = (out[String(q.category)] || 0) + 1), out), {});
    let error = null;
    let successfulDraws = 0;
    const effectiveQuotas = track.categoryQuotas || Object.fromEntries(Object.entries(categories).map(([category, count]) => [category, count / 2]));
    try {
      for (let i = 0; i < 100; i += 1) {
        const draw = drawQuestions(questions, effectiveQuotas, Math.random, null, track.weightDrawPolicy);
        if (draw.length !== 60) throw new Error(`draw-length-${draw.length}`);
        for (const weight of [1.2, 1.8, 3]) {
          if (draw.filter((question) => question.weight === weight).length !== 20) throw new Error(`weight-split-${weight}`);
        }
        successfulDraws += 1;
      }
    } catch (cause) {
      error = { code: cause.code, message: cause.message };
    }
    rows.push({ id: trackDoc.id, name: track.name?.ar || track.name || '', declared: track.questionCount, approved: questions.length, weights, categories, quotas: track.categoryQuotas, proposedQuotas: effectiveQuotas, policy: track.weightDrawPolicy, successfulDraws, error });
  }
  console.log(JSON.stringify(rows, null, 2));
} finally {
  await deleteApp(app);
}
