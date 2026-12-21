import fs from 'node:fs';

const files = [
  'scratchpad/french-four/mufattish-asaar.json',
  'scratchpad/french-four/inspecteur-prix-fr.json',
];

const count = (values) => Object.fromEntries(
  Object.entries(Object.groupBy(values, String)).map(([key, group]) => [key, group.length]),
);
const wordCount = (value) => value.trim().split(/\s+/u).filter(Boolean).length;
const normalized = (value) => String(value ?? '').trim().toLocaleLowerCase().replace(/\s+/gu, ' ');

for (const file of files) {
  const bank = JSON.parse(fs.readFileSync(file, 'utf8'));
  const language = bank.track.requiredLanguages[0];
  const questions = bank.questions;
  const stems = questions.map((question) => question.question?.[language] ?? '');
  const options = questions.flatMap((question) => question.options.map((option) => normalized(option.text?.[language])));
  const optionCounts = count(options);
  const explanations = questions.map((question) => normalized(question.explanation?.[language]));
  const openings = count(stems.map((stem) => normalized(stem).split(/\s+/u).slice(0, 7).join(' ')));
  const repeatedPhrases = [
    'يراجع مفتش الأسعار ملفًا يتعلق',
    'بالاستناد إلى',
    'طُلب من مفتش الأسعار تقييم الملف',
    'L’inspecteur des prix examine un dossier',
    'Sur la base de',
    "Il a été demandé à l'inspecteur des prix d'évaluer le dossier",
  ].map((phrase) => ({ phrase, count: stems.filter((stem) => stem.includes(phrase)).length }))
    .filter((item) => item.count > 0);
  console.log(JSON.stringify({
    file,
    trackId: bank.trackId,
    published: bank.track.published,
    contentStatus: bank.track.contentStatus,
    questions: questions.length,
    weights: count(questions.map((question) => question.weight)),
    categories: count(questions.map((question) => question.category)),
    cases: questions.filter((question) => question.case === true).length,
    correctAnswerCounts: count(questions.map((question) => question.correctAnswers.length)),
    averageStemWords: Number((stems.reduce((sum, stem) => sum + wordCount(stem), 0) / stems.length).toFixed(1)),
    shortStems: stems.filter((stem) => wordCount(stem) < 12).length,
    longStems: stems.filter((stem) => wordCount(stem) > 80).length,
    uniqueStems: new Set(stems).size,
    uniqueOptionRatio: Number((new Set(options).size / options.length).toFixed(4)),
    maxOptionFrequency: Math.max(...Object.values(optionCounts)),
    uniqueExplanationRatio: Number((new Set(explanations).size / explanations.length).toFixed(4)),
    maxSevenWordOpeningFrequency: Math.max(...Object.values(openings)),
    languageMetadataMismatches: questions.filter((question) => question.assessmentLanguage !== language).length,
    missingSources: questions.filter((question) => !question.sourceRefs?.length).length,
    missingExplanations: questions.filter((question) => !question.explanation?.[language]?.trim()).length,
    repeatedPhrases,
    revision: {
      glossary: bank.revision.glossary?.length ?? 0,
      distinctions: bank.revision.distinctionCards?.length ?? 0,
      sections: bank.revision.sections?.length ?? 0,
      sources: bank.revision.sources?.length ?? 0,
      sectionKeys: bank.revision.sections?.map((section) => ({
        title: section.title,
        keys: Object.keys(section),
        jsonCharacters: JSON.stringify(section).length,
      })),
    },
  }, null, 2));
}
