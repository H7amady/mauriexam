#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { economicTopics } from './final-exam-content/economic.mjs';
import { legalTopics } from './final-exam-content/legal.mjs';
import { hrTopics } from './final-exam-content/hr.mjs';

const outputDir = path.join(process.cwd(), 'scratchpad', 'cnss-final-exams');
mkdirSync(outputDir, { recursive: true });

const trackSets = [
  ['cnss-cadre-economique', 'cnss-cadre-economique-fr', economicTopics, 'إطار اقتصادي — CNSS', 'Cadre économiste — CNSS'],
  ['cnss-cadre-juridique', 'cnss-cadre-juridique-fr', legalTopics, 'إطار قانوني — CNSS', 'Cadre juriste — CNSS'],
  ['cnss-gestionnaire-rh', 'cnss-gestionnaire-rh-fr', hrTopics, 'مسير موارد بشرية — CNSS', 'Gestionnaire des ressources humaines — CNSS'],
];

const definitionStems = [
  ['أي العبارات الآتية تضبط المفهوم المقصود بدقة؟', 'Quelle proposition définit avec précision la notion visée ?'],
  ['اختر التحديد الاصطلاحي الصحيح دون الخلط بمفهوم مجاور.', 'Retenez la définition exacte, sans la confondre avec une notion voisine.'],
  ['أي خيار يعبّر عن المعنى المهني الأدق؟', 'Quelle option exprime le sens professionnel le plus exact ?'],
];
const principleStems = [
  ['بناءً على القاعدة المعروضة، ما النتائج أو الضوابط الصحيحة؟', 'Au regard de la règle présentée, quelles conséquences ou précautions sont exactes ?'],
  ['ما العبارات التي تنسجم مع التحليل السليم لهذا المحور؟', 'Quelles propositions concordent avec une analyse correcte de ce thème ?'],
  ['حدّد الاستنتاجات التي يمكن الدفاع عنها مهنيًا.', 'Identifiez les conclusions professionnellement défendables.'],
];
const auditStems = [
  ['عند فحص ملف أو تقرير في هذا المحور، ما الاختبارات الصحيحة؟', 'Lors du contrôle d’un dossier ou d’un rapport sur ce thème, quelles vérifications sont pertinentes ?'],
  ['ما المؤشرات التي تدعم قرارًا معللًا بدل الانطباع العام؟', 'Quels éléments étayent une décision motivée plutôt qu’une simple impression ?'],
  ['اختر عناصر التحليل التي ينبغي تثبيتها قبل اعتماد النتيجة.', 'Retenez les éléments d’analyse à établir avant de valider la conclusion.'],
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

function buildQuestion({ topic, topicIndex, variant, language, trackId, serial }) {
  const id = `${trackId}-final-${String(serial + 1).padStart(2, '0')}`;
  let stem;
  let correct;
  let wrong;
  if (variant === 0) {
    stem = `${localized(definitionStems[topicIndex % definitionStems.length], language)} ${localized(topic.prompt, language)}`;
    correct = [topic.definition];
    wrong = topic.neighbours;
  } else if (variant === 1) {
    stem = `${localized(principleStems[topicIndex % principleStems.length], language)} ${localized(topic.prompt, language)}`;
    correct = topic.valid;
    wrong = topic.invalid;
  } else if (variant === 2) {
    stem = localized(topic.caseStem, language);
    correct = topic.caseValid;
    wrong = topic.caseInvalid;
  } else {
    stem = `${localized(auditStems[topicIndex % auditStems.length], language)} ${localized(topic.prompt, language)}`;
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
  return {
    questionId: id,
    category: localized(topic.category, language),
    question: { [language]: stem },
    options,
    correctAnswers: optionPayload.flatMap((item, index) => item.correct ? [options[index].optionId] : []),
    explanation: { [language]: localized(topic.explanation, language) },
    sources: topic.sources,
    weight: [1.2, 1.8, 3][serial % 3],
    isCaseStudy: variant === 2,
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
    version: 'final-2026-11-19-v1',
    questions,
  };
}

for (const [arTrack, frTrack, topics, arTitle, frTitle] of trackSets) {
  for (const [trackId, language, title] of [[arTrack, 'ar', arTitle], [frTrack, 'fr', frTitle]]) {
    const definition = build(trackId, language, topics, title);
    writeFileSync(path.join(outputDir, `${trackId}.json`), JSON.stringify(definition, null, 2));
    console.log(`Built ${trackId}: ${definition.questions.length} questions.`);
  }
}
