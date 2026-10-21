import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId } = resolveTarget();
initializeApp({ projectId });
const db = getFirestore();

const TRACK_ID = 'muharrir-idara';
const CATEGORY = 'التحرير الإداري وصياغة المراسلات الرسمية';

const fixes = {
  'تمييز البرقية عن المذكرة': {
    c: 'البرقية تُستخدم في الحالات المستعجلة التي تستوجب تصرفًا فوريًا حتمًا',
  },
  'اختيار الوثيقة المناسبة: المحضر': {
    a: 'محضر يوثق أسماء الحاضرين، ومجريات الاجتماع، والقرارات المتخذة فيه',
  },
  'خطأ صيغة العنونة': {
    c: 'استخدام عبارات مخاطبة لا تراعي رتبة المخاطَب ومكانته الإدارية',
  },
  'تمييز التقرير عن المحضر': {
    d: 'التقرير يتضمن تحليلاً وتقييمًا ورأي محرره خلافًا لسرد المحضر',
  },
  'بنية المراسلة: الترويسة': {
    e: 'توقيع المسؤول المخوّل بإصدار مضمون المراسلة النهائي',
  },
  'عناصر بيان التوقيع': {
    b: 'تأشيرة مصلحة غير معنية بالموضوع تُدرَج ضمن بيان التوقيع',
  },
  'التحقق قبل إرسال المراسلة': {
    d: 'ترقيم فقرات المتن برقم مستقل تسهيلًا للإحالة إليها لاحقًا',
  },
};

const snap = await db.collection('questions')
  .where('trackId', '==', TRACK_ID)
  .where('category', '==', CATEGORY)
  .get();

const applyFlag = process.argv.includes('--apply');
let matched = 0;
const batch = db.batch();

for (const doc of snap.docs) {
  const data = doc.data();
  const fix = fixes[data.topic];
  if (!fix) continue;
  matched++;
  const newOptions = data.options.map((o) =>
    fix[o.optionId] ? { optionId: o.optionId, text: { ar: fix[o.optionId] } } : o
  );
  console.log(`\nFixing topic="${data.topic}" (doc ${doc.id})`);
  for (const [optId, newText] of Object.entries(fix)) {
    const old = data.options.find((o) => o.optionId === optId).text.ar;
    console.log(`  ${optId}: [${old.length}] "${old}" -> [${newText.length}] "${newText}"`);
  }
  if (applyFlag) batch.update(doc.ref, { options: newOptions });
}

console.log(`\nMatched ${matched} of ${Object.keys(fixes).length} expected topics.`);
if (matched !== Object.keys(fixes).length) throw new Error('Topic mismatch — aborting.');

if (applyFlag) {
  await batch.commit();
  console.log('Applied round-2 fixes to Firestore.');
} else {
  console.log('\nDry run only (no --apply). No writes performed.');
}
process.exit(0);
