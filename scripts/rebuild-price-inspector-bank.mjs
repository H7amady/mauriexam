#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arPath = path.join(ROOT, 'scratchpad/french-four/mufattish-asaar.json');
const frPath = path.join(ROOT, 'scratchpad/french-four/inspecteur-prix-fr.json');
function readCommittedJson(relativePath) {
  return JSON.parse(execFileSync('git', ['show', `HEAD:${relativePath.replaceAll('\\', '/')}`], {
    cwd: ROOT,
    encoding: 'utf8',
  }));
}

// Always rebuild from the reviewed committed source bank. This makes the script
// idempotent and prevents a second run from treating its generated output as input.
const arBank = readCommittedJson('scratchpad/french-four/mufattish-asaar.json');
const frBank = readCommittedJson('scratchpad/french-four/inspecteur-prix-fr.json');

const ids = ['a', 'b', 'c', 'd', 'e'];
const weights = [1.2, 1.8, 3];
const arCategories = Object.keys(arBank.track.categoryQuotas);
const frCategories = Object.keys(frBank.track.categoryQuotas);
const sources = {
  law: [
    'https://www.commerce.gov.mr/?q=node/1568',
    'https://commerce.gov.mr/?q=node/1242',
    'https://www.msgg.gov.mr/sites/default/files/2025-07/J.O.1585ADU15.07.2025.pdf',
  ],
  consumer: [
    'https://www.msgg.gov.mr/sites/default/files/2021-04/J.O.%201465A%20DU%2015.07.2020.pdf',
    'https://commerce.gov.mr/?q=node/1242',
    'https://www.commerce.gov.mr/?q=node/1276',
  ],
};

function unique(values) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function groupByTopic(bank) {
  const groups = new Map();
  for (const question of bank.questions) {
    const key = `${question.category}\u0000${question.topic}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(question);
  }
  return [...groups.values()].map((group) => group.sort((a, b) => weights.indexOf(a.weight) - weights.indexOf(b.weight)));
}

function fixFrench(value) {
  const replacements = [
    ['La toiture', 'Le plafonnement'], ['la toiture', 'le plafonnement'],
    ['produit gratuit et non couvert', 'produit dont le prix est libre et non plafonné'],
    ['Chaque randonnée est une violation', 'Toute hausse constitue une infraction'],
    ['sans discrimination', 'sans distinction'], ['une violation', 'une infraction'],
    ["qu'une infraction ne soit émise", 'de constater une infraction'],
    ['avant d’atterrir', 'avant l’intervention'], ["avant d'atterrir", "avant l'intervention"],
    ['après avoir atterri', "après l'intervention"],
    ['la « minute »', 'le « procès-verbal »'], ['Sur la base de la « minute »', 'À propos du « procès-verbal »'],
    ['analyses dans un seul conteneur', 'lots dans un même récipient'],
    ["dilution du pétrole", "dilution de l’huile"],
    ['carence constante de 40 grammes', 'écart constant de 40 grammes'],
    ['outils de mesure', 'instruments de mesure'], ['guide de triche', 'indice de fraude'],
    ['la balise et des données', 'l’étiquetage et les mentions obligatoires'],
    ['focalisation économique', 'concentration économique'],
    ['Le projet de loi annule l’inspection', 'La facture écarte tout contrôle'],
    ["Le projet de loi annule l'inspection", 'La facture écarte tout contrôle'],
    ['un organisme officiel', 'un agent public'], ['Une belle forme suffit', 'Une présentation soignée suffit'],
    ['Tous très d’accord', 'Tous les commerçants se sont nécessairement entendus'],
    ['Tous très d\'accord', 'Tous les commerçants se sont nécessairement entendus'],
    ['le reste des éléments du fichier', 'les autres éléments du dossier'],
    ['éléments du fichier', 'éléments du dossier'],
    ["J'ai trouvé des colis", "L'inspecteur a relevé des emballages"],
    ['une date floue', 'une date effacée'],
  ];
  let result = String(value ?? '').replace(/\s+/gu, ' ').trim();
  for (const [from, to] of replacements) result = result.split(from).join(to);
  return result.replace(/\s+([?!:;])/gu, ' $1').replace(/\.\.+/gu, '.');
}

function fixArabic(value) {
  return String(value ?? '')
    .replace(/، وذلك في جميع صور «[^»]+» دون تمييز/gu, '')
    .replace(/، ولو خالفت ذلك بقية عناصر الملف/gu, '')
    .replace(/، ويغني ذلك عن أي تحقق إضافي/gu, '')
    .replace(/\.،/gu, '،')
    .replace(/\.\.+/gu, '.')
    .replace(/\s+/gu, ' ')
    .trim();
}

function scenarioFrom(question, language) {
  let stem = question.question[language];
  stem = stem.split(language === 'ar' ? ' طُلب من مفتش الأسعار' : " Il a été demandé à l'inspecteur des prix")[0];
  if (language === 'ar') stem = stem.replace(/\s*بالاستناد إلى .+$/u, '');
  else stem = stem.replace(/\s*(Sur la base de|En fonction de) .+$/iu, '');
  return language === 'fr' ? fixFrench(stem) : fixArabic(stem);
}

function extract(group, language) {
  const good = [];
  const bad = [];
  for (const question of group) {
    for (const option of question.options) {
      const target = question.correctAnswers.includes(option.optionId) ? good : bad;
      const cleaned = language === 'fr' ? fixFrench(option.text[language]) : fixArabic(option.text[language]);
      const lowValue = language === 'ar'
        ? /النتيجة الحسابية الصحيحة تثبت|تكفي الشبهة|تغني السرعة|يجوز تعميم عينة واحدة|الإجراء الأشد هو الأنسب دائمًا|موافقة المسؤول تصحح|رفض التوقيع اعتراف|يمكن تغيير المعيار بعد معرفة|يمكن إهمال رد المعني/u.test(cleaned)
        : /résultat mathématique correct|soupçon suffit|rapidité élimine|échantillon peut être diffusé|action la plus sévère|approbation du fonctionnaire|Refuser de signer équivaut|critère peut être modifié après|réponse de la personne concernée peut être négligée/iu.test(cleaned);
      if (!lowValue) target.push(cleaned);
    }
  }
  return {
    topic: language === 'fr' ? fixFrench(group[0].topic) : group[0].topic,
    good: unique(good),
    bad: unique(bad),
    scenario: scenarioFrom(group.find((question) => question.weight === 3), language),
  };
}

function padFacts(facts, topic, language, correct) {
  const result = [...facts];
  const additions = language === 'ar'
    ? correct
      ? [`يقتضي «${topic}» فحص الوقائع القابلة للإثبات قبل اعتماد النتيجة`, `يرتبط تطبيق «${topic}» بالسند النافذ وبحدود الاختصاص`, `تُوثق البيانات المؤثرة في «${topic}» بطريقة تسمح بالمراجعة`]
      : [`يكفي اسم «${topic}» للحكم دون فحص الوقائع`, `يجوز افتراض عناصر «${topic}» غير الموجودة في الملف`, `يلغي الاعتراض كل إجراء متعلق بـ«${topic}» تلقائيًا`, `يصح اعتماد نتيجة «${topic}» قبل فحص المستندات المؤثرة`, `يمكن تجاوز حدود الاختصاص متى بدا الاستنتاج متعلقًا بـ«${topic}»`, `لا يلزم بيان الوقائع المخالفة في تقييم «${topic}»`]
    : correct
      ? [`L’analyse de « ${topic} » exige des faits vérifiables avant toute conclusion.`, `L’application de « ${topic} » doit respecter le texte en vigueur et la compétence de l’agent.`, `Les données utiles à « ${topic} » doivent être documentées de façon contrôlable.`]
      : [`La seule mention de « ${topic} » suffit sans examen des faits.`, `L’agent peut supposer les éléments de « ${topic} » absents du dossier.`, `Toute contestation annule automatiquement le contrôle relatif à « ${topic} ».`, `Une conclusion sur « ${topic} » peut précéder l’examen des pièces déterminantes.`, `La référence à « ${topic} » permet de dépasser les limites de compétence.`, `L’évaluation de « ${topic} » n’a pas à préciser les faits reprochés.`];
  for (const addition of additions) if (!result.includes(addition)) result.push(addition);
  return result;
}

const arOpenings = [
  (topic) => `أي عبارة تضبط مفهوم «${topic}» دون توسيع غير مسند؟`,
  (topic) => `في الرقابة الاقتصادية، ما الوصف الأدق لـ«${topic}»؟`,
  (topic) => `ما القاعدة المهنية في «${topic}» التي يقوم عليها الفحص؟`,
  (topic) => `عند مراجعة ملف عن «${topic}»، أي مبدأ يبدأ به التحليل؟`,
];
const frOpenings = [
  (topic) => `Quelle proposition définit correctement « ${topic} » sans en étendre la portée ?`,
  (topic) => `Pour « ${topic} », quelle description est la plus rigoureuse en contrôle économique ?`,
  (topic) => `Pour « ${topic} », quel principe professionnel doit guider l’examen ?`,
  (topic) => `Dans « ${topic} », quel principe faut-il vérifier en premier lors de l’étude du dossier ?`,
];

function stemFor(source, variant, language, index) {
  const topic = source.topic;
  if (variant === 0) return (language === 'ar' ? arOpenings : frOpenings)[index % 4](topic);
  if (variant === 1) {
    const arAnalytical = [
      `يتضمن ملف «${topic}» مؤشرات متعارضة ووثائق متفاوتة القوة. ما الضوابط التي تميز الاستنتاج المهني من النتيجة غير المثبتة؟`,
      `عند مقارنة الأدلة المتعلقة بـ«${topic}»، ظهرت قرائن مؤيدة وأخرى مناقضة. أي معايير تصلح لبناء نتيجة قابلة للدفاع؟`,
      `اختلفت دلالة الوثائق في ملف «${topic}» بين قرينة أولية ودليل مباشر. ما الاختبارات المهنية الواجبة قبل الحسم؟`,
      `أثار فحص «${topic}» تعارضًا بين أقوال الأطراف والبيانات المسجلة. ما عناصر التحليل التي تمنع التسرع في التكييف؟`,
    ];
    const frAnalytical = [
      `Un dossier relatif à « ${topic} » contient des indices contradictoires et des pièces de valeur inégale. Quels critères distinguent une analyse professionnelle d’une conclusion non établie ?`,
      `À propos de « ${topic} », la confrontation des preuves fait apparaître des indices favorables et contraires. Quels critères permettent une conclusion défendable ?`,
      `Dans le dossier « ${topic} », certaines pièces constituent de simples indices et d’autres des preuves directes. Quelles vérifications doivent précéder la décision ?`,
      `L’examen de « ${topic} » révèle un écart entre les déclarations et les données enregistrées. Quels éléments évitent une qualification précipitée ?`,
    ];
    return (language === 'ar' ? arAnalytical : frAnalytical)[index % 4];
  }
  const arClosings = [
    'في ضوء الوقائع المثبتة وحدود اختصاص المفتش، ما التحليلات أو الإجراءات التي ينبغي اعتمادها؟',
    'ما القرارات التي يبررها الملف، مع استبعاد ما لا يقوم على دليل أو سند؟',
    'كيف ينبغي تكييف الوقائع وترتيب إجراءات الرقابة دون افتراض عناصر غائبة؟',
    'أي نتائج مهنية يمكن تثبيتها مع احترام الاختصاص وحقوق الأطراف؟',
  ];
  const frClosings = [
    'Au regard des faits établis et des limites de compétence de l’inspecteur, quelles analyses ou mesures convient-il de retenir ?',
    'Quelles décisions le dossier permet-il de justifier, à l’exclusion de celles dépourvues de preuve ou de fondement ?',
    'Comment qualifier les faits et ordonner le contrôle sans supposer des éléments absents du dossier ?',
    'Quelles conclusions professionnelles peuvent être établies dans le respect des compétences et des droits des parties ?',
  ];
  return `${source.scenario} ${(language === 'ar' ? arClosings : frClosings)[index % 4]}`;
}

function contextualize(value, topic, language, variant, correct) {
  if (variant === 0) {
    return language === 'ar'
      ? `في محور «${topic}»: ${value}`
      : `Au titre de « ${topic} » : ${value}`;
  }
  if (language === 'ar') {
    if (variant === 1) return `في تحليل «${topic}»، يعرض الملف العبارة الآتية للتقييم: ${value}`;
    return `في ملف «${topic}»، طُرح الاستنتاج الآتي: ${value}`;
  }
  if (variant === 1) return `Dans l’analyse de « ${topic} », le dossier soumet à l’examen l’affirmation suivante : ${value}`;
  return `Dans le dossier « ${topic} », la conclusion suivante est proposée : ${value}`;
}

function rotate(values, amount) {
  return values.map((_, index) => values[(index + amount) % values.length]);
}

function buildQuestion({ source, original, language, category, categoryIndex, groupIndex, variant, arId }) {
  const correctCount = original.correctAnswers.length;
  const good = padFacts(source.good, source.topic, language, true);
  const bad = padFacts(source.bad, source.topic, language, false);
  const selected = [
    ...good.slice(variant, variant + correctCount).concat(good.slice(0, variant)).slice(0, correctCount).map((text) => ({ text, correct: true })),
    ...bad.slice(variant, variant + 5 - correctCount).concat(bad.slice(0, variant)).slice(0, 5 - correctCount).map((text) => ({ text, correct: false })),
  ].map((choice) => ({ ...choice, text: contextualize(choice.text, source.topic, language, variant, choice.correct) }));
  const choices = rotate(selected, (groupIndex * 2 + variant) % 5);
  const questionId = language === 'ar' ? arId : `inspecteur-prix-fr-r3-${String(groupIndex * 3 + variant + 1).padStart(3, '0')}`;
  const correctAnswers = choices.flatMap((choice, index) => choice.correct ? [ids[index]] : []);
  const letters = correctAnswers.map((id) => id.toUpperCase()).join(language === 'ar' ? '، ' : ', ');
  const mainReasons = choices.filter((choice) => choice.correct).map((choice) => choice.text).join(language === 'ar' ? '؛ ' : ' ; ');
  const explanation = language === 'ar'
    ? `الإجابات الصحيحة هي ${letters}. ${mainReasons}. تُرفض البدائل الأخرى لأنها تفترض واقعة غير ثابتة أو تتجاوز السند والاختصاص أو تستبدل التحقق بانطباع أولي. يتعلق هذا التصحيح تحديدًا بمحور «${source.topic}» وبالمعطيات الواردة في السؤال.`
    : `Les réponses exactes sont ${letters}. ${mainReasons}. Les autres propositions sont écartées parce qu’elles ajoutent un fait non établi, dépassent le fondement ou la compétence, ou remplacent la vérification par une présomption. Cette correction se rapporte précisément à « ${source.topic} » et aux données de la question.`;
  const categorySources = categoryIndex <= 1 ? sources.consumer : sources.law;
  return {
    id: questionId,
    questionId,
    trackId: language === 'ar' ? 'mufattish-asaar' : 'inspecteur-prix-fr',
    status: 'approved',
    category,
    topic: source.topic,
    semanticId: `price-inspector-${String(groupIndex + 1).padStart(2, '0')}-${variant + 1}`,
    question: { [language]: stemFor(source, variant, language, groupIndex) },
    options: choices.map((choice, index) => ({ optionId: ids[index], text: { [language]: choice.text } })),
    correctAnswers,
    explanation: { [language]: explanation },
    case: variant === 2,
    weight: weights[variant],
    difficulty: ['bac-plus3-moderate', 'bac-plus3-challenging', 'bac-plus3-advanced'][variant],
    assessmentLanguage: language,
    authoringOrigin: 'reviewed-price-inspector-simulation-2026',
    sourceRefs: categorySources.map((url) => ({ url })),
    bankVersion: language === 'ar' ? 'price-inspector-240-v3-20261123' : 'inspecteur-prix-fr-v2-20261123',
    ...(language === 'fr' ? { sourceTrackId: 'mufattish-asaar', sourceQuestionId: arId } : {}),
  };
}

const arGroups = groupByTopic(arBank);
const frGroups = groupByTopic(frBank);
if (arGroups.length !== 80 || frGroups.length !== 80) throw new Error('expected 80 aligned topic groups');

const arQuestions = [];
const frQuestions = [];
for (let groupIndex = 0; groupIndex < arGroups.length; groupIndex += 1) {
  const arGroup = arGroups[groupIndex];
  const firstId = arGroup[0].id;
  const sourceIdPrefix = firstId.replace(/-\d+$/u, '');
  const frGroup = frGroups.find((group) => group.some((question) => question.sourceQuestionId?.startsWith(sourceIdPrefix)));
  if (!frGroup) throw new Error(`missing French source group for ${sourceIdPrefix}`);
  const arSource = extract(arGroup, 'ar');
  const frSource = extract(frGroup, 'fr');
  const categoryIndex = arCategories.indexOf(arGroup[0].category);
  for (let variant = 0; variant < 3; variant += 1) {
    const arId = `mufattish-asaar-r3-${String(groupIndex * 3 + variant + 1).padStart(3, '0')}`;
    arQuestions.push(buildQuestion({ source: arSource, original: arGroup[variant], language: 'ar', category: arCategories[categoryIndex], categoryIndex, groupIndex, variant, arId }));
    frQuestions.push(buildQuestion({ source: frSource, original: frGroup[variant], language: 'fr', category: frCategories[categoryIndex], categoryIndex, groupIndex, variant, arId }));
  }
}

arBank.questions = arQuestions;
frBank.questions = frQuestions;
arBank.track.bankVersion = 'price-inspector-240-v3-20261123';
frBank.track.bankVersion = 'inspecteur-prix-fr-v2-20261123';
arBank.track.bankSize = 240;
frBank.track.bankSize = 240;
arBank.track.caseStudyTarget = 80;
frBank.track.caseStudyTarget = 80;
frBank.track.published = true;

fs.writeFileSync(arPath, `${JSON.stringify(arBank, null, 2)}\n`);
fs.writeFileSync(frPath, `${JSON.stringify(frBank, null, 2)}\n`);
console.log(JSON.stringify({ ar: arQuestions.length, fr: frQuestions.length, cases: arQuestions.filter((question) => question.case).length }));
