import { applicationDefault, deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const apply = process.argv.includes('--apply');
const app = initializeApp({ credential: applicationDefault(), projectId: 'mauriexam' });
const db = getFirestore(app);

try {
  const [tracksSnap, configsSnap] = await Promise.all([
    db.collection('tracks').where('published', '==', true).get(),
    db.collection('trackConfigs').get(),
  ]);
  const configured = new Set(configsSnap.docs.map((doc) => doc.id));
  const missing = tracksSnap.docs.filter((doc) => {
    const track = doc.data();
    return track.trialEnabled === true && !configured.has(doc.id);
  });

  const planned = missing.map((doc) => {
    const track = doc.data();
    const categoryQuotas = track.categoryQuotas || {};
    const quotaTotal = Object.values(categoryQuotas).reduce((sum, value) => sum + Number(value), 0);
    if (quotaTotal !== 60) throw new Error(`${doc.id}: category quotas total ${quotaTotal}, expected 60`);
    return {
      id: doc.id,
      config: {
        categoryQuotas,
        weightDrawPolicy: track.weightDrawPolicy || { mode: 'bank-proportional' },
      },
    };
  });

  console.log(JSON.stringify({ apply, missing: planned.map(({ id }) => id) }, null, 2));
  if (!apply) {
    if (planned.length > 0) process.exitCode = 1;
  } else if (planned.length > 0) {
    const batch = db.batch();
    for (const { id, config } of planned) {
      batch.set(db.collection('trackConfigs').doc(id), {
        ...config,
        syncedAt: Timestamp.now(),
      });
    }
    await batch.commit();
  }
} finally {
  await deleteApp(app);
}
