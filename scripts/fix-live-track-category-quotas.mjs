import fs from 'node:fs';
import { initializeApp, applicationDefault, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { drawQuestions } from '../candidate-app/public/exam-draw.js';

const QUOTAS = {
  'cnss-cadre-economique': {
    'الاقتصاد الكلي والجزئي': 12, 'المالية العامة والنقود': 12, 'المحاسبة والتحليل المالي': 9,
    'الإحصاء والتحليل الكمي': 9, 'اقتصاد الحماية الاجتماعية': 9, 'الحوكمة وتقييم البرامج': 9,
  },
  'cnss-cadre-juridique': {
    'مدخل دراسة القانون والمبادئ العامة': 12, 'قانون الشغل والعلاقات المهنية': 12,
    'الضمان الاجتماعي وتطبيقات الصندوق': 12, 'العقود والقانون التجاري والشركات': 10,
    'القانون العام والمشروعية والمنازعات': 9, 'المنطق والحساب التطبيقي': 5,
  },
  'cnss-gestionnaire-rh': {
    'تخطيط الموارد البشرية والتنظيم': 12, 'الاستقطاب والاختيار والإدماج': 12,
    'الأداء والتكوين والمسار المهني': 9, 'إدارة العاملين والأجور والتصريحات': 9,
    'قانون الشغل والحماية والسلامة': 9, 'العلاقات المهنية والأخلاقيات والبيانات': 9,
  },
  'mufattish-asaar': {
    'قانون الأسعار والمنافسة': 12, 'حماية المستهلك والممارسات التجارية': 12,
    'التفتيش والمحاضر والإثبات': 9, 'الأسواق والتموين وتحليل الأسعار': 9,
    'الجودة والغش والمقاييس': 9, 'الحساب والإحصاء والسلوك المهني': 9,
  },
};

const app = initializeApp({ credential: applicationDefault(), projectId: 'mauriexam' }, 'fix-live-quotas');
const db = getFirestore(app);
try {
  const backup = {};
  for (const [trackId, quotas] of Object.entries(QUOTAS)) {
    const trackRef = db.collection('tracks').doc(trackId);
    const trackSnap = await trackRef.get();
    if (!trackSnap.exists) throw new Error(`Missing track ${trackId}`);
    backup[trackId] = trackSnap.data();
    const questionSnap = await db.collection('questions').where('trackId', '==', trackId).where('status', '==', 'approved').get();
    const questions = questionSnap.docs.map((doc) => ({ questionId: doc.id, ...doc.data() }));
    for (let i = 0; i < 500; i += 1) {
      const draw = drawQuestions(questions, quotas, Math.random, null, trackSnap.get('weightDrawPolicy'));
      if (draw.length !== 60) throw new Error(`${trackId}: bad draw length`);
      for (const weight of [1.2, 1.8, 3]) {
        if (draw.filter((q) => q.weight === weight).length !== 20) throw new Error(`${trackId}: bad ${weight} split`);
      }
    }
  }
  fs.mkdirSync('scratchpad/backups', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(`scratchpad/backups/live-track-quotas-${stamp}.json`, `${JSON.stringify(backup, null, 2)}\n`);
  const batch = db.batch();
  for (const [trackId, categoryQuotas] of Object.entries(QUOTAS)) batch.update(db.collection('tracks').doc(trackId), { categoryQuotas });
  await batch.commit();
  console.log(JSON.stringify({ fixed: Object.keys(QUOTAS), preflightDrawsPerTrack: 500 }, null, 2));
} finally {
  await deleteApp(app);
}
