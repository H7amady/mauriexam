import { QUESTIONS } from './_muharrir-idara-archiving-data.mjs';
QUESTIONS.forEach((q,i)=>{
  const n = q.correctAnswers.length;
  const lens = q.options.map(o=>({id:o.optionId, len:o.text.ar.length}));
  const longestGuess = new Set([...lens].sort((a,b)=>b.len-a.len).slice(0,n).map(o=>o.id));
  const shortestGuess = new Set([...lens].sort((a,b)=>a.len-b.len).slice(0,n).map(o=>o.id));
  const correctSet = new Set(q.correctAnswers);
  const longestMatch = [...longestGuess].every(id=>correctSet.has(id)) && longestGuess.size===correctSet.size;
  const shortestMatch = [...shortestGuess].every(id=>correctSet.has(id)) && shortestGuess.size===correctSet.size;
  if (longestMatch || shortestMatch) {
    console.log(`Q${i+1} [${q.topic}] n=${n} longestMatch=${longestMatch} shortestMatch=${shortestMatch}`, lens.map(l=>`${l.id}${correctSet.has(l.id)?'*':''}:${l.len}`).join(' '));
  }
});
