import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();
const TRACK_ID = 'mufawad-shabab';
const CATEGORY = 'التوجيه والإدماج السوسيومهني للشباب';

async function main() {
  const app = initializeApp({ projectId });
  const db = getFirestore(app);
  const snap = await db.collection('questions')
    .where('trackId', '==', TRACK_ID)
    .where('category', '==', CATEGORY)
    .get();
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  docs.sort((a,b) => (a.id > b.id ? 1 : -1));

  for (const q of docs) {
    const n = q.correctAnswers.length;
    const sortedByLen = [...q.options].sort((a,b) => b.text.ar.length - a.text.ar.length);
    const longestNIds = new Set(sortedByLen.slice(0, n).map(o => o.optionId));
    const correctSet = new Set(q.correctAnswers);
    const matchesLongest = [...correctSet].every(id => longestNIds.has(id)) && correctSet.size === longestNIds.size;
    console.log('====', q.id, 'n=', n, 'weight=', q.weight, 'case=', !!q.case, 'matchesLongestExact=', matchesLongest);
    console.log('Q:', q.question.ar);
    for (const o of q.options) {
      const isCorrect = correctSet.has(o.optionId);
      console.log(`  [${o.optionId}]${isCorrect ? '*' : ' '} (len=${o.text.ar.length}) ${o.text.ar}`);
    }
  }
  process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1);});
