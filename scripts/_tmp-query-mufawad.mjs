import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();

async function main() {
  const app = initializeApp({ projectId });
  const db = getFirestore(app);

  const snap = await db.collection('questions').where('trackId', '==', 'muraqib-hadaeq-atfal').limit(2).get();
  snap.forEach((d) => console.log(JSON.stringify(d.data(), null, 2)));

  const track = await db.collection('tracks').doc('mufawad-shabab').get();
  console.log('TRACK:', JSON.stringify(track.data(), null, 2));

  const existing = await db.collection('questions').where('trackId', '==', 'mufawad-shabab').get();
  console.log('existing count', existing.size);
  const cats = new Set();
  existing.forEach((d) => cats.add(d.data().category));
  console.log('existing categories', [...cats]);

  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
