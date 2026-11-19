import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp, deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {assertSourceMatches, publishTransaction} from '../scratchpad/clerk-reviewed-120/publication-transaction.mjs';

// These tests must never resolve production credentials or contact production.
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
const projectId='demo-clerk-publication';
const app=initializeApp({projectId},'clerk-publication-test');
const db=getFirestore(app);
before(async()=>{
  const response=await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${projectId}/databases/(default)/documents`,{method:'DELETE'});
  assert.equal(response.ok,true);
});
after(async()=>{await deleteApp(app);});

async function fixture(suffix){
  const track=db.doc(`tracks/clerk-${suffix}`),query=db.collection('questions').where('trackId','==',track.id);
  const source={track:{trialEnabled:true,bankVersion:'original'},questions:Array.from({length:121},(_,i)=>({
    id:`${suffix}-${i}`,trackId:track.id,status:i<120?'approved':'archived',question:{ar:`Original ${i}`},weight:1.2,
  }))};
  const batch=db.batch();batch.set(track,source.track);
  for(const {id,...data}of source.questions)batch.set(db.doc(`questions/${id}`),data);
  await batch.commit();
  const [snapshotTrack,snapshotQuestions]=await Promise.all([track.get(),query.get()]);
  const edits=[{id:source.questions[0].id,patch:{question:{ar:'Reviewed'}}},{id:source.questions[1].id,patch:{question:{ar:'Reviewed second'}}}];
  const trackPatch={weightDrawPolicy:{mode:'bank-proportional'},bankVersion:'reviewed'};
  const execute=()=>publishTransaction({db,track,query,snapshotTrack,snapshotQuestions,
    checkSource:(liveTrack,documents)=>assertSourceMatches(liveTrack,documents,source),edits,trackPatch});
  const read=async()=>{
    const [t,s]=await Promise.all([track.get(),query.get()]);
    return {track:t.data(),questions:s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.id.localeCompare(b.id))};
  };
  return {track,source,execute,read,edits,trackPatch};
}

for(const target of ['track','approved','archived','metadata-only'])test(`publication rejects intervening ${target} changes atomically`,async()=>{
  const f=await fixture(target);
  if(target==='track')await f.track.update({bankVersion:'concurrent'});
  else{
    const original=f.source.questions[target==='archived'?120:0];
    await db.doc(`questions/${original.id}`).update(target==='metadata-only'
      ? {concurrentMarker:true}
      : {question:{ar:'Concurrent editor'}});
  }
  const afterConcurrentEdit=await f.read();
  await assert.rejects(f.execute,/changed|conflict/i);
  assert.deepEqual(await f.read(),afterConcurrentEdit,'No reviewed question or policy patch may commit after a conflict');
});

test('publication applies only reviewed patches and leaves archived questions intact',async()=>{
  const f=await fixture('success');
  await f.execute();
  const actual=await f.read();
  assert.deepEqual(actual.track,{...f.source.track,...f.trackPatch});
  const patches=new Map(f.edits.map(({id,patch})=>[id,patch]));
  assert.deepEqual(actual.questions,f.source.questions.map(q=>({...q,...patches.get(q.id)})).sort((a,b)=>a.id.localeCompare(b.id)));
  assert.equal(actual.questions.filter(q=>q.status==='approved').length,120);
});
