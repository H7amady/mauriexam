import { QUESTIONS } from './_muharrir-idara-archiving-data.mjs';
[0,2,17,24].forEach(i=>{
  const q = QUESTIONS[i];
  const lens = q.options.map(o=>({id:o.optionId, len:o.text.ar.length, correct:q.correctAnswers.includes(o.optionId)}));
  console.log(`Q${i+1} [${q.topic}]`, lens.map(l=>`${l.id}${l.correct?'*':''}:${l.len}`).join(' '));
});
