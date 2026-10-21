import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
process.env.GCLOUD_PROJECT='demo-trial-policy';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
const {startTrial}=await import('../functions/index.js');
const {getFirestore}=await import('../functions/node_modules/firebase-admin/lib/firestore/index.js');
const {getApps,deleteApp}=await import('../functions/node_modules/firebase-admin/lib/app/index.js');
const db=getFirestore();
const fixture=JSON.parse(readFileSync(new URL('../scratchpad/katib-live-check-20260917.json',import.meta.url),'utf8'));
const trackId='clerk-policy-trial', track=db.doc(`tracks/${trackId}`);
before(async()=>{
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/demo-trial-policy/databases/(default)/documents`,{method:'DELETE'});
  const batch=db.batch();
  batch.set(track,{...fixture.track,weightDrawPolicy:{mode:'bank-proportional'}});
  for(const q of fixture.questions.filter(q=>q.status==='approved'))batch.set(db.doc(`questions/${q.id}`),{...q,trackId});
  await batch.commit();
});
after(async()=>{await Promise.all(getApps().map(app=>deleteApp(app)));});
test('anonymous callable uses proportional policy, keeps time restriction and resumes the stored snapshot',async()=>{
  const request={auth:{uid:'anon-policy',token:{firebase:{sign_in_provider:'anonymous'}}},data:{trackId}};
  const first=await startTrial.run(request), ref=db.doc(`attempts/${first.attemptId}`), saved=(await ref.get()).data();
  assert.equal(saved.timeLimitMinutes,3);assert.equal(saved.isTrial,true);assert.equal(saved.questions.length,60);
  assert.ok([44,45].includes(saved.questions.filter(q=>q.weight===1.2).length));
  for(const [category,count]of Object.entries(fixture.track.categoryQuotas))assert.equal(saved.questions.filter(q=>q.category===category).length,count);
  await track.update({weightDrawPolicy:{mode:'unsupported'}});
  assert.equal((await startTrial.run(request)).resumed,true);
  assert.deepEqual((await ref.get()).data(),saved);
});
test('unknown or malformed policy fails without creating a trial, and opt-out/private gates remain enforced',async()=>{
  for(const [i,patch]of [
    {weightDrawPolicy:{mode:'unsupported'}},{weightDrawPolicy:null},
    {weightDrawPolicy:{mode:'bank-proportional'},trialEnabled:false},
    {weightDrawPolicy:{mode:'bank-proportional'},trialEnabled:true,questionBankType:'private'},
  ].entries()){
    await track.update(patch);const uid=`rejected-${i}`;
    await assert.rejects(startTrial.run({auth:{uid},data:{trackId}}),{code:'failed-precondition'});
    assert.equal((await db.doc(`attempts/trial_${uid}_${trackId}`).get()).exists,false);
  }
});
