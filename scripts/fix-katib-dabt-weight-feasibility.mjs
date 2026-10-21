// Repairs only four weights in the live Katib Dabt bank; no question text/key is changed.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeApp,applicationDefault,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {drawQuestions} from '../candidate-app/public/exam-draw.js';
import {resolveTarget} from './lib/target-project.mjs';
const APPLY=process.argv.includes('--apply');
const ids=[
 'katib-dabt-rebuild20260920-org-07',
 'katib-dabt-rebuild20260920-org-12',
 'katib-dabt-rebuild20260920-r-reason-01',
 'katib-dabt-rebuild20260920-r-reason-05'
];
const {projectId,usingRealProject}=resolveTarget();if(!usingRealProject)throw new Error('GOOGLE_APPLICATION_CREDENTIALS is required.');
const app=initializeApp({projectId,credential:applicationDefault()});
try{
 const db=getFirestore(app),trackRef=db.doc('tracks/katib-dabt'),track=await trackRef.get(),all=await db.collection('questions').where('trackId','==','katib-dabt').get();
 assert(track.exists);const approved=all.docs.filter(d=>d.get('status')==='approved');assert.equal(approved.length,120);
 const chosen=ids.map(id=>approved.find(d=>d.id===id));assert(chosen.every(Boolean),'Missing target question.');assert(chosen.every(d=>d.get('weight')===1.2),'Target weight changed concurrently.');
 const proposed=approved.map(d=>({questionId:d.id,...d.data(),weight:ids.includes(d.id)?1.8:d.get('weight')}));
 const weights=proposed.reduce((a,q)=>(a[q.weight]=(a[q.weight]||0)+1,a),{});assert.deepEqual(weights,{1.2:85,1.8:35});
 for(let i=0;i<200;i++){const draw=drawQuestions(proposed,track.get('categoryQuotas'));assert.equal(draw.length,60);assert.equal(draw.filter(q=>q.weight===1.2).length,30);assert.equal(draw.filter(q=>q.weight===1.8).length,30);}
 console.log(JSON.stringify({mode:APPLY?'apply':'dry-run',trackId:'katib-dabt',changed:ids,weights,drawTests:200},null,2));
 if(!APPLY)process.exit(0);
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');fs.writeFileSync(`scratchpad/katib-dabt-weight-fix-backup-${stamp}.json`,JSON.stringify({track:track.data(),questions:chosen.map(d=>({id:d.id,...d.data()}))},null,2)+'\n');
 const batch=db.batch();for(const doc of chosen)batch.update(doc.ref,{weight:1.8},{lastUpdateTime:doc.updateTime});await batch.commit();
 const verify=await db.collection('questions').where('trackId','==','katib-dabt').get(),live=verify.docs.filter(d=>d.get('status')==='approved').map(d=>({questionId:d.id,...d.data()}));
 for(let i=0;i<100;i++){const draw=drawQuestions(live,track.get('categoryQuotas'));assert.equal(draw.filter(q=>q.weight===1.2).length,30);assert.equal(draw.filter(q=>q.weight===1.8).length,30);}
 console.log(JSON.stringify({fixed:true,approved:live.length,drawTests:100},null,2));
}finally{await deleteApp(app);}
