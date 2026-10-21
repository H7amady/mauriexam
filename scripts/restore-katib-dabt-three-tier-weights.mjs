// Restores the shared 20/20/20 engine weight shape for Katib Dabt using existing complex questions only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeApp,applicationDefault,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {drawQuestions} from '../candidate-app/public/exam-draw.js';
import {resolveTarget} from './lib/target-project.mjs';
const APPLY=process.argv.includes('--apply');
const allocation={
 'مدخل لدراسة القانون':3,
 'التنظيم القضائي وأدوار الفاعلين':4,
 'مبادئ الإجراءات المدنية':4,
 'أساسيات الإجراءات الجنائية':2,
 'أعمال كتابة الضبط والوثائق':3,
 'الأخلاقيات والسرية وخدمة المتقاضين':1,
 'فهم النصوص والمنطق والحساب التطبيقي':3
};
const {projectId,usingRealProject}=resolveTarget();if(!usingRealProject)throw new Error('GOOGLE_APPLICATION_CREDENTIALS is required.');
const app=initializeApp({projectId,credential:applicationDefault()});
try{
 const db=getFirestore(app),track=await db.doc('tracks/katib-dabt').get(),all=await db.collection('questions').where('trackId','==','katib-dabt').get();assert(track.exists);
 const approved=all.docs.filter(d=>d.get('status')==='approved');assert.equal(approved.length,120);
 const selected=[];
 for(const [category,count] of Object.entries(allocation)){
   const candidates=approved.filter(d=>d.get('category')===category&&d.get('weight')===1.2).sort((a,b)=>{
     const caseGap=Number(Boolean(b.get('case')))-Number(Boolean(a.get('case')));if(caseGap)return caseGap;
     return (b.get('question')?.ar?.length??0)-(a.get('question')?.ar?.length??0);
   });
   assert(candidates.length>=count,`Not enough 1.2 candidates in ${category}`);selected.push(...candidates.slice(0,count));
 }
 assert.equal(selected.length,20);assert.equal(new Set(selected.map(d=>d.id)).size,20);
 const ids=new Set(selected.map(d=>d.id));const proposed=approved.map(d=>({questionId:d.id,...d.data(),weight:ids.has(d.id)?3:d.get('weight')}));
 const weights=proposed.reduce((a,q)=>(a[q.weight]=(a[q.weight]||0)+1,a),{});assert.deepEqual(weights,{1.2:65,1.8:35,3:20});
 for(let i=0;i<500;i++){const draw=drawQuestions(proposed,track.get('categoryQuotas'));assert.equal(draw.length,60);for(const w of [1.2,1.8,3])assert.equal(draw.filter(q=>q.weight===w).length,20);}
 console.log(JSON.stringify({mode:APPLY?'apply':'dry-run',selected:selected.map(d=>({id:d.id,category:d.get('category'),topic:d.get('topic'),case:Boolean(d.get('case'))})),weights,drawTests:500},null,2));
 if(!APPLY)process.exit(0);
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');fs.writeFileSync(`scratchpad/katib-dabt-three-tier-backup-${stamp}.json`,JSON.stringify({track:track.data(),questions:selected.map(d=>({id:d.id,...d.data()}))},null,2)+'\n');
 const batch=db.batch();for(const doc of selected)batch.update(doc.ref,{weight:3},{lastUpdateTime:doc.updateTime});await batch.commit();
 const after=await db.collection('questions').where('trackId','==','katib-dabt').get(),live=after.docs.filter(d=>d.get('status')==='approved').map(d=>({questionId:d.id,...d.data()}));for(let i=0;i<100;i++){const draw=drawQuestions(live,track.get('categoryQuotas'));for(const w of [1.2,1.8,3])assert.equal(draw.filter(q=>q.weight===w).length,20);}
 console.log(JSON.stringify({fixed:true,approved:live.length,drawTests:100},null,2));
}finally{await deleteApp(app);}
