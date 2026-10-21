import { QUESTIONS } from './_muharrir-idara-archiving-data.mjs';
[3,8,10,13,17,20,21,22,23,28].forEach(i=>{
  const q = QUESTIONS[i];
  const n = q.correctAnswers.length;
  const lens = q.options.map(o=>({id:o.optionId, len:o.text.ar.length, correct:q.correctAnswers.includes(o.optionId)}));
  console.log(`Q${i+1} [${q.topic}] n=${n}`, lens.map(l=>`${l.id}${l.correct?'*':''}:${l.len}`).join(' '));
});
