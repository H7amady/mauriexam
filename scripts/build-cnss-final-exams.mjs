#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { economicTopics } from './final-exam-content/economic.mjs';
import { economicFinalArabic } from './final-exam-content/economic-final-ar.mjs';
import { economicFinalFrench } from './final-exam-content/economic-final-fr.mjs';
import { legalTopics } from './final-exam-content/legal.mjs';
import { hrTopics } from './final-exam-content/hr.mjs';

const outputDir = path.join(process.cwd(), 'scratchpad', 'cnss-final-exams');
mkdirSync(outputDir, { recursive: true });

const trackSets = [
  ['cnss-cadre-economique', 'cnss-cadre-economique-fr', economicTopics, 'إطار اقتصادي — CNSS', 'Cadre économiste — CNSS'],
  ['cnss-cadre-juridique', 'cnss-cadre-juridique-fr', legalTopics, 'إطار قانوني — CNSS', 'Cadre juriste — CNSS'],
  ['cnss-gestionnaire-rh', 'cnss-gestionnaire-rh-fr', hrTopics, 'مسير موارد بشرية — CNSS', 'Gestionnaire des ressources humaines — CNSS'],
];

function seededShuffle(values, seed) {
  const result = [...values];
  let state = ((seed + 1) * 2654435761) >>> 0;
  const random = () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function localized(value, language) {
  return value[language === 'ar' ? 0 : 1];
}

function directStem(topic, language) {
  const prompt = localized(topic.prompt, language);
  return language === 'ar'
    ? `${prompt} ورد هذا المفهوم ضمن مذكرة فنية، وطُلب تمييزه عن المصطلحات المجاورة. أي خيار يحدد معناه الدقيق؟`
    : `${prompt} Cette notion figure dans une note technique et doit être distinguée des concepts voisins. Quelle option en donne la définition exacte ?`;
}

function principleStem(topic, language, topicIndex) {
  const prompt = localized(topic.prompt, language);
  const ar = [
    `في تحليل يتعلق بـ${prompt}، أي النتائج تبقى صحيحة بعد استبعاد التعميمات غير المبررة؟`,
    `يعرض تقرير مهني محور ${prompt} دون بيان حدوده. ما العبارات التي ينبغي اعتمادها لتصحيح التحليل؟`,
    `طُلب إبداء رأي معلل في ${prompt}. أي الاستنتاجات يمكن الدفاع عنها استنادًا إلى المفهوم نفسه؟`,
    `أثناء مناقشة ${prompt} اختلطت القاعدة بنتائج لا تلزم عنها. حدّد العبارات المنضبطة مهنيًا.`,
    `أي المقترحات الآتية تعكس تطبيقًا سليمًا لـ${prompt} دون تجاوز المعطيات المتاحة؟`,
  ];
  const fr = [
    `Dans une analyse portant sur ${prompt}, quelles conclusions demeurent exactes une fois écartées les généralisations injustifiées ?`,
    `Un rapport traite de ${prompt} sans en préciser les limites. Quelles propositions doivent être retenues pour rectifier l’analyse ?`,
    `Un avis motivé est demandé au sujet de ${prompt}. Quelles conclusions peuvent être défendues à partir de la notion elle-même ?`,
    `Lors d’un échange sur ${prompt}, la règle a été confondue avec des conséquences qui n’en découlent pas. Retenez les propositions rigoureuses.`,
    `Parmi les propositions suivantes, lesquelles appliquent correctement ${prompt} sans dépasser les données disponibles ?`,
  ];
  return (language === 'ar' ? ar : fr)[topicIndex % 5];
}

function auditStem(topic, language, topicIndex, asCase) {
  const prompt = localized(topic.prompt, language);
  if (asCase) {
    const base = localized(topic.caseStem, language).replace(/[؟?]\s*$/, '');
    return language === 'ar'
      ? `${base}. أحال المسؤول الملف إلى لجنة المراجعة قبل اتخاذ القرار، وطلب منها اختبار سلامة البيانات والافتراضات والأثر المتوقع. ما عناصر الفحص التي يجب أن تثبتها اللجنة في محضرها؟`
      : `${base}. Avant toute décision, le responsable transmet le dossier au comité de revue et lui demande de contrôler les données, les hypothèses et l’incidence attendue. Quels éléments le comité doit-il consigner ?`;
  }
  const ar = [
    `قبل اعتماد نتيجة تخص ${prompt}، ما الأدلة والاختبارات التي تمنع بناء القرار على انطباع غير موثق؟`,
    `أظهر ملف ${prompt} نتيجة موجزة دون مسار تحقق. أي عناصر يجب فحصها قبل توقيع التقرير؟`,
    `يراجع مفتش البيانات المتعلقة بـ${prompt}. ما الاختبارات التي تمنحه أساسًا مهنيًا كافيًا للنتيجة؟`,
    `اعترض مسؤول على تقرير ${prompt} لغياب الأدلة. ما الوثائق والمؤشرات التي تعالج الاعتراض فعليًا؟`,
    `عند تقييم جودة العمل في ${prompt}، أي عناصر تحقق تكشف الخطأ أو التحيز بدل إعادة وصف النتيجة؟`,
  ];
  const fr = [
    `Avant de valider une conclusion relative à ${prompt}, quelles preuves et vérifications évitent une décision fondée sur une impression non documentée ?`,
    `Un dossier sur ${prompt} présente une conclusion sans chemin de contrôle. Quels éléments faut-il examiner avant de signer le rapport ?`,
    `Un inspecteur révise les données relatives à ${prompt}. Quels contrôles lui donnent une base professionnelle suffisante ?`,
    `Un responsable conteste un rapport sur ${prompt} faute de preuves. Quels documents et indicateurs répondent réellement à cette objection ?`,
    `Pour apprécier la qualité du travail sur ${prompt}, quels contrôles révèlent l’erreur ou le biais au lieu de simplement reformuler le résultat ?`,
  ];
  return (language === 'ar' ? ar : fr)[topicIndex % 5];
}

function primaryCaseStem(topic, language) {
  const base = localized(topic.caseStem, language).replace(/[؟?]\s*$/, '');
  return language === 'ar'
    ? `${base}. قبل اعتماد الجواب، افترض أن الملف سيخضع لمراجعة مستقلة وأن كل استنتاج يجب أن يبقى داخل حدود الوقائع المذكورة. ما الخيارات التي تؤدي إلى قرار مهني سليم؟`
    : `${base}. Avant de répondre, supposez que le dossier fera l’objet d’une revue indépendante et que chaque conclusion doit rester dans les limites des faits indiqués. Quelles options conduisent à une décision professionnelle rigoureuse ?`;
}

function detailedExplanation(topic, language) {
  return language === 'ar'
    ? `${localized(topic.explanation, language)} يبدأ التصحيح بتحديد القاعدة أو المفهوم الحاكم، ثم يربط كل نتيجة بالوقائع المذكورة فقط؛ فلا يُقبل تعميم مطلق، ولا خلط بين مفاهيم متجاورة، ولا استنتاج لا يسنده الملف. وتُقرأ تعليلات الخيارات أدناه وفق ترتيبها الظاهر في هذه المحاولة.`
    : `${localized(topic.explanation, language)} La correction identifie d’abord la règle ou la notion directrice, puis rattache chaque conséquence aux seuls faits indiqués : aucune généralisation absolue, confusion de notions voisines ou conclusion non établie n’est admise. Les motifs ci-dessous suivent l’ordre affiché dans cette tentative.`;
}

function buildQuestion({ topic, topicIndex, variant, language, trackId, serial }) {
  const id = `${trackId}-final-${String(serial + 1).padStart(2, '0')}`;
  let stem;
  let correct;
  let wrong;
  if (variant === 0) {
    stem = directStem(topic, language);
    correct = [topic.definition];
    wrong = topic.neighbours;
  } else if (variant === 1) {
    stem = principleStem(topic, language, topicIndex);
    correct = topic.valid;
    wrong = topic.invalid;
  } else if (variant === 2) {
    stem = primaryCaseStem(topic, language);
    correct = topic.caseValid;
    wrong = topic.caseInvalid;
  } else {
    stem = auditStem(topic, language, topicIndex, topicIndex < 5);
    const desired = topicIndex < 6 ? 4 : 2;
    correct = topic.auditValid.slice(0, desired);
    wrong = topic.auditInvalid.slice(0, 5 - desired);
  }
  const optionSeed = serial * 17 + (language === 'fr' ? 997 : 0);
  const optionPayload = seededShuffle([
    ...correct.map((text, index) => ({ key: `c${index}`, text, correct: true })),
    ...wrong.map((text, index) => ({ key: `w${index}`, text, correct: false })),
  ], optionSeed);
  const options = optionPayload.map((item, index) => ({
    optionId: `${id}-o${index + 1}`,
    text: { [language]: localized(item.text, language) },
  }));
  const optionFeedback = Object.fromEntries(optionPayload.map((item, index) => [
    options[index].optionId,
    { [language]: language === 'ar'
      ? (item.correct
        ? 'صحيح؛ ينسجم هذا الاختيار مع القاعدة ومع حدود الوقائع المعروضة.'
        : 'غير صحيح؛ يخلط هذا الاختيار بين مفاهيم أو يستنتج نتيجة لا تثبتها الوقائع.')
      : (item.correct
        ? 'Correct ; ce choix concorde avec la règle et reste dans les limites des faits présentés.'
        : 'Incorrect ; ce choix confond des notions ou tire une conclusion que les faits n’établissent pas.') },
  ]));
  return {
    questionId: id,
    category: localized(topic.category, language),
    question: { [language]: stem },
    options,
    correctAnswers: optionPayload.flatMap((item, index) => item.correct ? [options[index].optionId] : []),
    explanation: { [language]: detailedExplanation(topic, language) },
    optionFeedback,
    sources: topic.sources,
    weight: [1.2, 1.8, 3][serial % 3],
    isCaseStudy: variant === 2 || (variant === 3 && topicIndex < 5),
  };
}

function build(trackId, language, topics, title) {
  if (topics.length !== 15) throw new Error(`${trackId}: expected 15 topics, got ${topics.length}`);
  const questions = [];
  topics.forEach((topic, topicIndex) => {
    for (let variant = 0; variant < 4; variant += 1) {
      questions.push(buildQuestion({ topic, topicIndex, variant, language, trackId, serial: questions.length }));
    }
  });
  return {
    finalExamId: trackId,
    trackId,
    language,
    name: { [language]: language === 'ar' ? `الامتحان النهائي — ${title}` : `Examen final — ${title}` },
    status: 'live',
    questionCount: 60,
    timeLimitMinutes: 120,
    version: 'final-2026-11-20-v2',
    questions,
  };
}

for (const [arTrack, frTrack, topics, arTitle, frTitle] of trackSets) {
  for (const [trackId, language, title] of [[arTrack, 'ar', arTitle], [frTrack, 'fr', frTitle]]) {
    const definition = trackId === 'cnss-cadre-economique'
      ? economicFinalArabic
      : trackId === 'cnss-cadre-economique-fr'
        ? economicFinalFrench
        : build(trackId, language, topics, title);
    writeFileSync(path.join(outputDir, `${trackId}.json`), JSON.stringify(definition, null, 2));
    console.log(`Built ${trackId}: ${definition.questions.length} questions.`);
  }
}
