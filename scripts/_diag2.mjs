import { QUESTIONS } from './_muharrir-idara-archiving-data.mjs';
let diffs = [];
QUESTIONS.forEach((q,i)=>{
  const n = q.correctAnswers.length;
  const lens = q.options.map(o=>({id:o.optionId, len:o.text.ar.length, correct:q.correctAnswers.includes(o.optionId)}));
  const avgCorrect = lens.filter(l=>l.correct).reduce((s,l)=>s+l.len,0)/n;
  const avgWrong = lens.filter(l=>!l.correct).reduce((s,l)=>s+l.len,0)/(5-n);
  diffs.push(avgCorrect-avgWrong);
});
console.log('mean diff:', (diffs.reduce((a,b)=>a+b,0)/diffs.length).toFixed(2));
console.log('all diffs:', diffs.map(d=>d.toFixed(1)).join(', '));
