import fs from 'node:fs';

const DEFAULT_BANKS = [
  ['economic-ar', 'scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json', 'ar'],
  ['legal-ar', 'scratchpad/cnss-240/cnss-cadre-juridique-official-style-candidate.json', 'ar'],
  ['hr-ar', 'scratchpad/cnss-240/cnss-gestionnaire-rh-official-style-candidate.json', 'ar'],
];

const ARABIC_TEMPLATE_PATTERNS = [
  /من حيث التعريف الدقيق/u,
  /عند التمييز بين تفسيرات/u,
  /وبالنظر إلى واقعة/u,
  /سلامة خطوة واحدة.*تثبت تلقائي/u,
  /تقتضي المساواة.*ولو اختلفت وقائعها/u,
];

const FRENCH_TEMPLATE_PATTERNS = [
  /du point de vue de la définition précise/iu,
  /pour distinguer les interprétations/iu,
  /au regard de la situation/iu,
  /la validité d’une seule étape.*automatiquement/iu,
];

const FACT_MARKERS = {
  ar: /(?:شركة|مؤسسة|عامل|موظف|مكلف|ملف|نزاع|قرار|عقد|مشروع|سنة|شهر|وحدة|أوقية|%|٪|بيانات|تقرير|ميزانية)/u,
  fr: /(?:entreprise|institution|salarié|employé|dossier|litige|décision|contrat|projet|année|mois|unité|ouguiya|%|données|rapport|budget)/iu,
};

const DISPUTE_MARKERS = {
  ar: /(?:اعتبر|ادعى|رفض|اعترض|نازع|قرر|طلب|برر|افترض|يرى|يدعي|دون أن|رغم)/u,
  fr: /(?:considère|soutient|refuse|conteste|décide|demande|justifie|suppose|prétend|sans|malgré)/iu,
};

const DEPENDENT_OPTION_PATTERNS = {
  ar: /^(?:لأن|بما أن|مع أن|رغم أن|إذا كان|عندما|حيث إن|وذلك لأن|حتى لو)\b/u,
  fr: /^(?:parce que|puisque|bien que|si |lorsque|quand |alors que|afin de|même si)\b/iu,
};

function textOf(value, lang) {
  if (typeof value === 'string') return value;
  return String(value?.[lang] ?? '');
}

function words(value) {
  return String(value).trim().split(/\s+/u).filter(Boolean);
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

export function auditBank(bank, lang) {
  const questions = bank.questions ?? [];
  const templatePatterns = lang === 'fr' ? FRENCH_TEMPLATE_PATTERNS : ARABIC_TEMPLATE_PATTERNS;
  const report = {
    trackId: bank.trackId,
    questions: questions.length,
    weights: {},
    correctAnswerCounts: {},
    cases: 0,
    templateQuestions: [],
    templateOptions: [],
    dependentOptionFragments: [],
    repeatedGenericOptions: [],
    weakCases: [],
    shortHeavyQuestions: [],
    stemEchoOptions: [],
    mediansByWeight: {},
  };

  const lengthsByWeight = new Map();
  const optionOccurrences = new Map();
  for (const question of questions) {
    const id = question.questionId ?? question.id;
    const stem = textOf(question.question, lang);
    const weight = Number(question.weight);
    const correctCount = question.correctAnswers?.length ?? 0;
    const options = question.options?.map(option => textOf(option.text, lang)) ?? [];
    const stemWords = words(stem).length;

    report.weights[weight] = (report.weights[weight] ?? 0) + 1;
    report.correctAnswerCounts[correctCount] = (report.correctAnswerCounts[correctCount] ?? 0) + 1;
    if (question.case) report.cases += 1;
    if (!lengthsByWeight.has(weight)) lengthsByWeight.set(weight, []);
    lengthsByWeight.get(weight).push(stemWords);

    if (templatePatterns.some(pattern => pattern.test(stem))) report.templateQuestions.push(id);
    if (options.some(option => templatePatterns.some(pattern => pattern.test(option)))) report.templateOptions.push(id);
    if (options.some(option => {
      const trimmed = option.trim();
      return DEPENDENT_OPTION_PATTERNS[lang].test(trimmed)
        && (!trimmed.includes(',') || words(trimmed).length < 8);
    })) {
      report.dependentOptionFragments.push(id);
    }
    for (const option of options) {
      const normalized = option.toLocaleLowerCase(lang === 'ar' ? 'ar' : 'fr')
        .replace(/[«»"'؟?،,.؛:()]/gu, ' ')
        .replace(/\s+/gu, ' ')
        .trim();
      if (words(normalized).length < 5) continue;
      const categories = optionOccurrences.get(normalized) ?? new Map();
      const category = textOf(question.category, lang) || String(question.category ?? '');
      categories.set(category, (categories.get(category) ?? 0) + 1);
      optionOccurrences.set(normalized, categories);
    }

    const normalizedStem = stem.replace(/[«»"'؟?،,.؛:()]/gu, ' ').replace(/\s+/gu, ' ').trim();
    const meaningfulStem = words(normalizedStem).filter(word => word.length >= 5);
    const echoed = options.filter(option => {
      const normalizedOption = option.replace(/[«»"'؟?،,.؛:()]/gu, ' ').replace(/\s+/gu, ' ').trim();
      const overlap = meaningfulStem.filter(word => normalizedOption.includes(word)).length;
      return meaningfulStem.length >= 3 && overlap / meaningfulStem.length >= 0.75;
    });
    if (echoed.length >= 2) report.stemEchoOptions.push(id);

    if (question.case) {
      const hasFacts = FACT_MARKERS[lang].test(stem);
      const hasDispute = DISPUTE_MARKERS[lang].test(stem);
      // A heavy official-style item may be a concrete file without an express dispute,
      // or an express disputed assumption without named actors. It is weak only when it
      // is short, or when it provides neither kind of anchor.
      if (stemWords < 18 || (!hasFacts && !hasDispute)) report.weakCases.push(id);
    }
    if (weight === 3 && stemWords < 18) report.shortHeavyQuestions.push(id);
  }

  for (const [option, categories] of optionOccurrences) {
    if (categories.size >= 2) report.repeatedGenericOptions.push({ option, categories: [...categories.keys()] });
  }

  for (const [weight, lengths] of lengthsByWeight) report.mediansByWeight[weight] = median(lengths);
  report.ratios = {
    cases: round(report.cases / Math.max(questions.length, 1)),
    templateQuestions: round(report.templateQuestions.length / Math.max(questions.length, 1)),
    templateOptions: round(report.templateOptions.length / Math.max(questions.length, 1)),
    dependentOptionFragments: round(report.dependentOptionFragments.length / Math.max(questions.length, 1)),
    repeatedGenericOptions: round(report.repeatedGenericOptions.length / Math.max(questions.length, 1)),
    weakCases: round(report.weakCases.length / Math.max(report.cases, 1)),
    shortHeavyQuestions: round(report.shortHeavyQuestions.length / Math.max(report.weights[3] ?? 1, 1)),
    stemEchoOptions: round(report.stemEchoOptions.length / Math.max(questions.length, 1)),
  };
  return report;
}

function printReport(label, report) {
  console.log(`\n${label} (${report.trackId})`);
  console.log(JSON.stringify({
    questions: report.questions,
    weights: report.weights,
    correctAnswerCounts: report.correctAnswerCounts,
    cases: report.cases,
    mediansByWeight: report.mediansByWeight,
    ratios: report.ratios,
    firstFailures: {
      templateQuestions: report.templateQuestions.slice(0, 8),
      templateOptions: report.templateOptions.slice(0, 8),
      dependentOptionFragments: report.dependentOptionFragments.slice(0, 8),
      repeatedGenericOptions: report.repeatedGenericOptions.slice(0, 8),
      weakCases: report.weakCases.slice(0, 8),
      shortHeavyQuestions: report.shortHeavyQuestions.slice(0, 8),
      stemEchoOptions: report.stemEchoOptions.slice(0, 8),
    },
  }, null, 2));
}

if (import.meta.url === new URL(`file://${process.argv[1].replaceAll('\\', '/')}`).href) {
  const requested = process.argv.slice(2);
  const banks = requested.length
    ? requested.map((path, index) => [`bank-${index + 1}`, path, path.includes('-fr') ? 'fr' : 'ar'])
    : DEFAULT_BANKS;
  for (const [label, path, lang] of banks) {
    const bank = JSON.parse(fs.readFileSync(path, 'utf8'));
    printReport(label, auditBank(bank, lang));
  }
}
