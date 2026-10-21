import assert from 'node:assert/strict';
import { initializeApp, applicationDefault, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { drawQuestions } from '../candidate-app/public/exam-draw.js';

const ids = ['cnss-cadre-economique-fr','cnss-cadre-juridique-fr','cnss-gestionnaire-rh-fr','inspecteur-prix-fr'];
const app = initializeApp({ credential: applicationDefault(), projectId: 'mauriexam' }, 'verify-fr-four');
const db = getFirestore(app);
try {
  const report=[];
  for (const id of ids) {
    const [trackSnap, questionSnap, revisionSnap] = await Promise.all([
      db.collection('tracks').doc(id).get(),
      db.collection('questions').where('trackId','==',id).where('status','==','approved').get(),
      db.collection('trackRevisionSheets').doc(id).get(),
    ]);
    assert(trackSnap.exists); const track=trackSnap.data();
    assert.equal(track.published,true); assert.equal(track.trialEnabled,true);
    const questions=questionSnap.docs.map(doc=>({questionId:doc.id,...doc.data()}));
    assert.equal(questions.length,120); assert(revisionSnap.exists);
    for(const q of questions){
      assert.equal(q.options?.length,5);
      assert(q.question?.fr?.trim()); assert(!/[\u0600-\u06ff]/.test(q.question.fr));
      const idsInOptions=new Set(q.options.map(o=>o.optionId));
      assert(q.correctAnswers?.length>=1 && q.correctAnswers.length<=4);
      for(const answer of q.correctAnswers) assert(idsInOptions.has(answer));
      for(const option of q.options){assert(option.text?.fr?.trim());assert(!/[\u0600-\u06ff]/.test(option.text.fr));}
    }
    const weights=Object.fromEntries([1.2,1.8,3].map(weight=>[weight,questions.filter(q=>q.weight===weight).length]));
    assert.deepEqual(weights,{'1.2':40,'1.8':40,'3':40});
    for(let i=0;i<200;i++){
      const draw=drawQuestions(questions,track.categoryQuotas,Math.random,null,track.weightDrawPolicy);
      assert.equal(draw.length,60);
      for(const weight of [1.2,1.8,3]) assert.equal(draw.filter(q=>q.weight===weight).length,20);
    }
    const sheet=revisionSnap.data();
    report.push({id,questions:questions.length,weights,quotaTotal:Object.values(track.categoryQuotas).reduce((a,b)=>a+b,0),draws:200,revisionSections:sheet.sections?.length,glossary:sheet.glossary?.length,distinctions:sheet.distinctionCards?.length,published:track.published,trialEnabled:track.trialEnabled});
  }
  console.log(JSON.stringify(report,null,2));
} finally { await deleteApp(app); }
