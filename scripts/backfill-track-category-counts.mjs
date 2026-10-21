import fs from 'node:fs';
import { initializeApp, applicationDefault, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const apply = process.argv.includes('--apply');
const app = initializeApp({ credential: applicationDefault(), projectId: 'mauriexam' }, `category-counts-${Date.now()}`);
const db = getFirestore(app);
try {
  const tracks = await db.collection('tracks').get();
  const plan=[];
  for(const trackDoc of tracks.docs){
    if(trackDoc.get('questionBankType') === 'private') continue;
    const questions=await db.collection('questions').where('trackId','==',trackDoc.id).where('status','==','approved').get();
    if(questions.empty) continue;
    const categoryBankCounts={};
    for(const question of questions.docs){const category=question.get('category');if(category)categoryBankCounts[category]=(categoryBankCounts[category]||0)+1;}
    if(Object.keys(categoryBankCounts).length===0) continue;
    plan.push({id:trackDoc.id,before:trackDoc.get('categoryBankCounts')||null,after:categoryBankCounts});
  }
  console.log(JSON.stringify({apply,tracks:plan.map(({id,after})=>({id,categories:Object.keys(after).length,questions:Object.values(after).reduce((a,b)=>a+b,0)}))},null,2));
  if(!apply) process.exitCode=0;
  else{
    fs.mkdirSync('scratchpad/backups',{recursive:true});
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    fs.writeFileSync(`scratchpad/backups/category-bank-counts-${stamp}.json`,JSON.stringify(plan,null,2)+'\n');
    let batch=db.batch(),writes=0;
    for(const item of plan){batch.update(db.doc(`tracks/${item.id}`),{categoryBankCounts:item.after});writes++;if(writes===400){await batch.commit();batch=db.batch();writes=0;}}
    if(writes)await batch.commit();
    console.log(JSON.stringify({updated:plan.length},null,2));
  }
}finally{await deleteApp(app);}
