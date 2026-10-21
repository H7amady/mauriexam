import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
import { CATEGORY, TRACK_ID } from './_muharrir-idara-archiving-data.mjs';

const { projectId } = resolveTarget();
const app = initializeApp({ projectId });
const db = getFirestore(app);

const snap = await db.collection('questions').where('trackId','==',TRACK_ID).where('category','==',CATEGORY).get();
const docs = snap.docs.map(d=>d.data());

docs.forEach((q,i)=>{
  const n = q.correctAnswers.length;
  const lens = q.options.map(o=>({id:o.optionId, len:o.text.ar.length, correct:q.correctAnswers.includes(o.optionId)}));
  const avgCorrect = lens.filter(l=>l.correct).reduce((s,l)=>s+l.len,0)/n;
  const avgWrong = lens.filter(l=>!l.correct).reduce((s,l)=>s+l.len,0)/(5-n);
  console.log(`Q${i+1} n=${n} avgCorrect=${avgCorrect.toFixed(0)} avgWrong=${avgWrong.toFixed(0)} diff=${(avgCorrect-avgWrong).toFixed(0)}`, lens.map(l=>`${l.id}${l.correct?'*':''}:${l.len}`).join(' '));
});
