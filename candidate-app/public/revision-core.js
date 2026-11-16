// Pure (DOM-free) validation for a ورقات المراجعة (revision sheet) document —
// same split as status-core.js/exam-score.js so the Node test suite can
// exercise it directly. A sheet lives in trackRevisionSheets/{trackId}
// (spec-track-revision-sheets.md) and is public-safe, answer-free content;
// this module never reads or touches `questions`/`correctAnswers` in any
// way, and cannot — it only ever sees whatever shape the Firestore document
// itself has.
//
// Malformed input is dropped, never thrown: a single bad section/bullet/
// source/glossary term must not take down the whole sheet, and a wholly
// unusable document (no title, or no valid section survives) resolves to
// `null` so the caller can render the same "قريبًا" state as a genuinely
// missing sheet.
//
// Schema extended 2026-09-20 to match the richer shape the first real sheet
// (كاتب ضبط) was actually authored in: `subtitle`/`disclaimer`/`howToUse`
// (plain framing text), `glossary` (term/definition pairs), and
// `distinctionCards` (commonly-confused pair/rule/example triples), plus a
// top-level `sources` list alongside each section's own. All of these are
// optional — a minimal {title, sections} document (the original shape) is
// still perfectly valid.

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function stringArray(raw) {
  return Array.isArray(raw) ? raw.filter(isNonEmptyString).map((s) => s.trim()) : [];
}

/**
 * @param {unknown} raw
 * @returns {{label: string, url: string}|null}
 */
function validateSource(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const label = isNonEmptyString(raw.label) ? raw.label.trim() : '';
  const url = isNonEmptyString(raw.url) ? raw.url.trim() : '';
  // Never render a non-http(s) value as a clickable "official source" link —
  // a javascript:/data: URL sneaking in here would otherwise become a live
  // link on a page that must stay pure reference content.
  if (!label || !url || !/^https?:\/\//i.test(url)) return null;
  return { label, url };
}

/**
 * @param {unknown} raw
 * @returns {{term: string, definition: string}|null}
 */
function validateGlossaryTerm(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const term = isNonEmptyString(raw.term) ? raw.term.trim() : '';
  const definition = isNonEmptyString(raw.definition) ? raw.definition.trim() : '';
  if (!term || !definition) return null;
  return { term, definition };
}

/**
 * @param {unknown} raw
 * @returns {{pair: string, rule: string, example: string}|null}
 */
function validateDistinctionCard(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pair = isNonEmptyString(raw.pair) ? raw.pair.trim() : '';
  const rule = isNonEmptyString(raw.rule) ? raw.rule.trim() : '';
  const example = isNonEmptyString(raw.example) ? raw.example.trim() : '';
  if (!pair || !rule) return null;
  return { pair, rule, example };
}

function validateWrittenPrompt(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const prompt = isNonEmptyString(raw.prompt) ? raw.prompt.trim() : '';
  const outline = stringArray(raw.outline);
  return prompt && outline.length ? { prompt, outline } : null;
}

function validateInterviewQuestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const question = isNonEmptyString(raw.question) ? raw.question.trim() : '';
  const criteria = stringArray(raw.criteria);
  const commonMistakes = stringArray(raw.commonMistakes);
  return question && criteria.length ? { question, criteria, commonMistakes } : null;
}

/**
 * @param {unknown} raw
 * @returns {{category: string, title: string, bullets: string[], sources: Array<{label:string,url:string}>}|null}
 */
function validateSection(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const category = isNonEmptyString(raw.category) ? raw.category.trim() : '';
  const bullets = Array.isArray(raw.bullets)
    ? raw.bullets.filter(isNonEmptyString).map((b) => b.trim())
    : [];
  if (!category || bullets.length === 0) return null;
  const title = isNonEmptyString(raw.title) ? raw.title.trim() : '';
  const sources = Array.isArray(raw.sources)
    ? raw.sources.map(validateSource).filter(Boolean)
    : [];
  return { category, title, bullets, sources };
}

/**
 * Validates and sanitizes a raw `trackRevisionSheets/{trackId}` document.
 * Returns `null` when the document is missing/malformed enough that there's
 * nothing safe to render (no title, or every section is malformed) — the
 * caller treats this identically to "no sheet published yet".
 *
 * @param {unknown} raw
 * @returns {{
 *   title: string, subtitle: string, updatedLabel: string, disclaimer: string,
 *   howToUse: string[],
 *   glossary: Array<{term: string, definition: string}>,
 *   distinctionCards: Array<{pair: string, rule: string, example: string}>,
 *   sections: Array<{category: string, title: string, bullets: string[], sources: Array<{label:string,url:string}>}>,
 *   sources: Array<{label:string,url:string}>,
 * }|null}
 */
export function validateRevisionSheet(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = isNonEmptyString(raw.title) ? raw.title.trim() : '';
  if (!title) return null;
  const sections = Array.isArray(raw.sections)
    ? raw.sections.map(validateSection).filter(Boolean)
    : [];
  if (sections.length === 0) return null;
  return {
    pdfEnabled: raw.pdfEnabled === true,
    title,
    subtitle: isNonEmptyString(raw.subtitle) ? raw.subtitle.trim() : '',
    updatedLabel: isNonEmptyString(raw.updatedLabel) ? raw.updatedLabel.trim() : '',
    disclaimer: isNonEmptyString(raw.disclaimer) ? raw.disclaimer.trim() : '',
    howToUse: stringArray(raw.howToUse),
    glossary: Array.isArray(raw.glossary) ? raw.glossary.map(validateGlossaryTerm).filter(Boolean) : [],
    distinctionCards: Array.isArray(raw.distinctionCards) ? raw.distinctionCards.map(validateDistinctionCard).filter(Boolean) : [],
    writtenPrompts: Array.isArray(raw.writtenPrompts) ? raw.writtenPrompts.map(validateWrittenPrompt).filter(Boolean) : [],
    interviewQuestions: Array.isArray(raw.interviewQuestions) ? raw.interviewQuestions.map(validateInterviewQuestion).filter(Boolean) : [],
    sections,
    sources: Array.isArray(raw.sources) ? raw.sources.map(validateSource).filter(Boolean) : [],
  };
}
