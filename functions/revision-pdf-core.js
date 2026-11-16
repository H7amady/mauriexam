import { createHash } from 'node:crypto';

export const RENDERER_VERSION = 'revision-pdf-v2';

const FORBIDDEN_KEYS = new Set(['questions', 'correctAnswers', 'options', 'answerKey']);

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function textArray(value) {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function containsForbiddenKey(value, seen = new Set()) {
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => containsForbiddenKey(item, seen));
  return Object.entries(value).some(([key, child]) => (
    FORBIDDEN_KEYS.has(key) || containsForbiddenKey(child, seen)
  ));
}

function source(raw) {
  const label = text(raw?.label);
  const url = text(raw?.url);
  return label && /^https?:\/\//i.test(url) ? { label, url } : null;
}

function section(raw) {
  const category = text(raw?.category);
  const bullets = textArray(raw?.bullets);
  if (!category || !bullets.length) return null;
  return {
    category,
    title: text(raw?.title),
    bullets,
    sources: Array.isArray(raw?.sources) ? raw.sources.map(source).filter(Boolean) : [],
  };
}

function glossaryItem(raw) {
  const term = text(raw?.term);
  const definition = text(raw?.definition);
  return term && definition ? { term, definition } : null;
}

function distinction(raw) {
  const pair = text(raw?.pair);
  const rule = text(raw?.rule);
  return pair && rule ? { pair, rule, example: text(raw?.example) } : null;
}

function writtenPrompt(raw) {
  const prompt = text(raw?.prompt);
  const outline = textArray(raw?.outline);
  return prompt && outline.length ? { prompt, outline } : null;
}

function interviewQuestion(raw) {
  const question = text(raw?.question);
  const criteria = textArray(raw?.criteria);
  return question && criteria.length
    ? { question, criteria, commonMistakes: textArray(raw?.commonMistakes) }
    : null;
}

export function validatePdfRequest(data) {
  const trackId = text(data?.trackId);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/.test(trackId)) {
    throw new Error('invalid-track-id');
  }
  return { trackId };
}

export function validateRevisionPdfSheet(raw) {
  if (!raw || typeof raw !== 'object' || containsForbiddenKey(raw)) return null;
  if (raw.pdfEnabled !== true || !['ar', 'fr'].includes(raw.language)) return null;
  const title = text(raw.title);
  const sections = Array.isArray(raw.sections) ? raw.sections.map(section).filter(Boolean) : [];
  if (!title || !sections.length) return null;
  return {
    pdfEnabled: true,
    language: raw.language,
    title,
    subtitle: text(raw.subtitle),
    updatedLabel: text(raw.updatedLabel),
    disclaimer: text(raw.disclaimer),
    howToUse: textArray(raw.howToUse),
    glossary: Array.isArray(raw.glossary) ? raw.glossary.map(glossaryItem).filter(Boolean) : [],
    distinctionCards: Array.isArray(raw.distinctionCards)
      ? raw.distinctionCards.map(distinction).filter(Boolean)
      : [],
    writtenPrompts: Array.isArray(raw.writtenPrompts)
      ? raw.writtenPrompts.map(writtenPrompt).filter(Boolean)
      : [],
    interviewQuestions: Array.isArray(raw.interviewQuestions)
      ? raw.interviewQuestions.map(interviewQuestion).filter(Boolean)
      : [],
    sections,
    sources: Array.isArray(raw.sources) ? raw.sources.map(source).filter(Boolean) : [],
  };
}

export function isCurrentCandidateSession(authToken, profile) {
  return authToken?.candidateSession === true
    && Number.isInteger(authToken.sessionGeneration)
    && Number.isInteger(profile?.sessionGeneration)
    && authToken.sessionGeneration === profile.sessionGeneration;
}

function millis(value) {
  if (value == null) return null;
  if (Number.isFinite(value)) return Number(value);
  if (value instanceof Date) return value.getTime();
  if (typeof value?.toMillis === 'function') return value.toMillis();
  return NaN;
}

export function isActiveActivation(activation, nowMillis) {
  if (activation?.status !== 'active') return false;
  const expiresAt = millis(activation.accessWindowEnd ?? activation.expiresAt);
  return expiresAt === null || (Number.isFinite(expiresAt) && expiresAt > nowMillis);
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function revisionContentVersion(sheet, rendererVersion = RENDERER_VERSION) {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize({ rendererVersion, sheet })), 'utf8')
    .digest('hex');
}

function safeSegment(value, fallback) {
  const cleaned = text(value).replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned || fallback;
}

export function revisionArtifactId(uid, trackId, contentVersion) {
  return createHash('sha256')
    .update(`${uid}\u0000${trackId}\u0000${contentVersion}`, 'utf8')
    .digest('hex');
}

export function revisionStoragePath(uid, trackId, contentVersion) {
  return `revision-pdfs/${safeSegment(uid, 'candidate')}/${safeSegment(trackId, 'track')}/${contentVersion}.pdf`;
}

export function revisionDownloadFilename(trackName, language) {
  const suffix = language === 'ar' ? 'ورقة-مراجعة' : 'fiche-de-revision';
  let base = text(trackName)
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^[-.\s]+|[-.\s]+$/g, '') || 'MauriExam';
  base = Array.from(base).slice(0, 100 - Array.from(suffix).length - 1).join('').trim();
  return `${base || 'MauriExam'}-${suffix}.pdf`;
}
