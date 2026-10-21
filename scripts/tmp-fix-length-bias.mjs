import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId, usingRealProject } = resolveTarget();
initializeApp({ projectId });
const db = getFirestore();

const TRACK_ID = 'muharrir-idara';
const CATEGORY = 'التحرير الإداري وصياغة المراسلات الرسمية';

// topic -> { optionId -> new text } minimal surgical edits to break the
// length<->correctness alignment the exploit test flagged (score=1.00 cases).
const fixes = {
  'ممارسات جيدة في الصياغة الإدارية': {
    e: 'تقسيم المتن إلى فقرات، كل فقرة تعالج فكرة واحدة',
  },
  'غموض الموضوع': {
    a: 'تجاوز الموضوع للحد الأقصى المسموح به من عدد الكلمات المعتمد في العنونة الإدارية',
  },
  'فروق بين المذكرة والمراسلة': {
    d: 'المذكرة تُستخدم للتواصل داخل الجهة نفسها، والمراسلة بين جهات مختلفة',
  },
  'تمييز البرقية عن المذكرة': {
    c: 'البرقية تُستخدم في الحالات المستعجلة التي تستوجب تصرفًا فوريًا',
  },
  'اختيار الوثيقة المناسبة: المحضر': {
    a: 'محضر يوثق الحاضرين ومجريات الاجتماع والقرارات المتخذة',
  },
  'الفرق بين الموضوع والمرجع': {
    b: 'الموضوع يلخص مضمون المراسلة الحالية، والمرجع يحيل إلى مراسلة سابقة مرتبطة بها',
  },
  'وظيفة نسخة إلى': {
    b: 'إعلام جهات أخرى معنية بالمراسلة دون أن تكون هي المخاطَب المباشر',
  },
  'خطأ صيغة العنونة': {
    c: 'استخدام عبارات لا تراعي رتبة المخاطَب ومكانته الإدارية',
  },
  'أثر إغفال الإحالة إلى مراسلة سابقة': {
    e: 'احتمال التباس الموضوع لدى متابع عدة مراسلات متزامنة',
  },
  'تمييز التقرير عن المحضر': {
    d: 'التقرير يتضمن تحليلاً ورأي محرره، والمحضر سرد موضوعي فقط',
  },
  'تسمية خاطئة لوثيقة': {
    d: "تسمية الوثيقة 'مذكرة' رغم حملها خصائص القرار الإداري الملزم",
  },
  'مآخذ على مراسلة صادرة': {
    c: 'صياغة الموضوع بعبارة لا تعكس مضمون المتن الوارد في المراسلة',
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
  const newOptions = data.options.map((o) => {
    if (fix[o.optionId]) {
      return { optionId: o.optionId, text: { ar: fix[o.optionId] } };
    }
    return o;
  });
  console.log(`\nFixing topic="${data.topic}" (doc ${doc.id})`);
  for (const [optId, newText] of Object.entries(fix)) {
    const old = data.options.find((o) => o.optionId === optId).text.ar;
    console.log(`  ${optId}: [${old.length}] "${old}"`);
    console.log(`   -> [${newText.length}] "${newText}"`);
  }
  if (applyFlag) {
    batch.update(doc.ref, { options: newOptions });
  }
}

console.log(`\nMatched ${matched} of ${Object.keys(fixes).length} expected topics.`);
if (matched !== Object.keys(fixes).length) {
  throw new Error('Topic mismatch — aborting without writing.');
}

if (applyFlag) {
  await batch.commit();
  console.log('Applied fixes to Firestore.');
} else {
  console.log('\nDry run only (no --apply). No writes performed.');
}

process.exit(0);
