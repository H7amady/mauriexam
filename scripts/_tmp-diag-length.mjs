import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
const { projectId } = resolveTarget();
const TRACK_ID = 'mufawad-shabab';
const CATEGORY = 'التوجيه والإدماج السوسيومهني للشباب';
async function main() {
  const app = initializeApp({ projectId });
  const db = getFirestore(app);
  const snap = await db.collection('questions').where('trackId','==',TRACK_ID).where('category','==',CATEGORY).get();
  const docs = snap.docs.map(d=>({id:d.id, ...d.data()}));
  const rows = docs.map(q=>{
    const correctLens = q.options.filter(o=>q.correctAnswers.includes(o.optionId)).map(o=>o.text.ar.length);
    const wrongLens = q.options.filter(o=>!q.correctAnswers.includes(o.optionId)).map(o=>o.text.ar.length);
    const avgC = correctLens.reduce((a,b)=>a+b,0)/correctLens.length;
    const avgW = wrongLens.length ? wrongLens.reduce((a,b)=>a+b,0)/wrongLens.length : 0;
    return {id:q.id, topic:q.topic, diff: avgC-avgW, avgC, avgW};
  });
  rows.sort((a,b)=>b.diff-a.diff);
  for (const r of rows) console.log(r.diff.toFixed(1).padStart(6), r.id, r.topic, `C=${r.avgC.toFixed(0)} W=${r.avgW.toFixed(0)}`);
  process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1);});
