import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';
const { projectId } = resolveTarget();
const app = initializeApp({ projectId });
const db = getFirestore(app);

const TRACK_ID = 'muharrir-idara';
const CATEGORY = 'الثقافة الإدارية العامة للوظيفة العمومية';

// Revert 4 of the 11 length-bias fixes back to their original (natural)
// text, so the "longest-guess matches correct" rate lands near the random
// chance floor (~20% for n=1, ~10% for n=2) instead of being pushed to 0%
// across the whole category -- 0% is itself a detectable anti-pattern
// (candidates could learn "never pick the longest"), just as bad as the
// original ~65% pattern in the other direction.
const reverts = {
  'طبيعة العلاقة الوظيفية بين الموظف والإدارة': {
    b: 'علاقة تعاقدية بحتة تتحدد شروطها باتفاق مسبق بين الموظف والإدارة ولا يجوز تعديلها إلا برضا الطرفين',
  },
  'واجب الحياد والتجرد': {
    d: 'الانضمام الإلزامي إلى منظمة نقابية واحدة تمثل مصالح جميع الموظفين دون تمييز',
  },
  'حدود السن للالتحاق بالوظيفة العمومية': {
    e: 'يُقبل طلبه لأن حد الأربعين سنة يُحتسب من تاريخ الحصول على الشهادة المطلوبة لا من تاريخ الميلاد',
  },
  'نوعا المسابقة: المفتوحة والمخصصة': {
    d: 'مسابقات شفهية ومسابقات كتابية حسب طبيعة الاختبارات المعتمدة فيها',
  },
};

async function main() {
  const snap = await db.collection('questions')
    .where('trackId', '==', TRACK_ID)
    .where('category', '==', CATEGORY)
    .get();

  let updated = 0;
  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    const fix = reverts[data.topic];
    if (!fix) continue;
    const newOptions = data.options.map((o) => {
      if (fix[o.optionId]) {
        return { optionId: o.optionId, text: { ar: fix[o.optionId] } };
      }
      return o;
    });
    await docSnap.ref.update({ options: newOptions });
    updated += 1;
    console.log(`Reverted topic="${data.topic}" (${Object.keys(fix).join(',')})`);
  }
  console.log(`Total docs reverted: ${updated} / ${Object.keys(reverts).length} expected`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
