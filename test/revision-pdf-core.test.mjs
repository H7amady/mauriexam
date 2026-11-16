import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RENDERER_VERSION,
  isActiveActivation,
  isCurrentCandidateSession,
  revisionArtifactId,
  revisionContentVersion,
  revisionDownloadFilename,
  revisionStoragePath,
  validatePdfRequest,
  validateRevisionPdfSheet,
} from '../functions/revision-pdf-core.js';

const arSheet = {
  pdfEnabled: true,
  language: 'ar',
  title: 'ورقة مراجعة',
  sections: [{ category: 'القانون', title: 'مدخل', bullets: ['قاعدة أولى'] }],
};

test('validates the request and normalizes an enabled Arabic sheet', () => {
  assert.deepEqual(validatePdfRequest({ trackId: ' cnss-gestionnaire-rh ' }), {
    trackId: 'cnss-gestionnaire-rh',
  });
  const sheet = validateRevisionPdfSheet(arSheet);
  assert.equal(sheet.language, 'ar');
  assert.equal(sheet.pdfEnabled, true);
  assert.equal(sheet.sections[0].category, 'القانون');
});

test('accepts French but rejects disabled, malformed, or unknown-language sheets', () => {
  assert.equal(validateRevisionPdfSheet({ ...arSheet, language: 'fr' })?.language, 'fr');
  assert.equal(validateRevisionPdfSheet({ ...arSheet, pdfEnabled: false }), null);
  assert.equal(validateRevisionPdfSheet({ ...arSheet, language: 'en' }), null);
  assert.equal(validateRevisionPdfSheet({ ...arSheet, title: '' }), null);
  assert.equal(validateRevisionPdfSheet({ ...arSheet, sections: [] }), null);
  assert.throws(() => validatePdfRequest({ trackId: '../bad' }), /invalid-track-id/);
});

test('rejects answer-bearing keys recursively', () => {
  for (const key of ['questions', 'correctAnswers', 'options', 'answerKey']) {
    assert.equal(validateRevisionPdfSheet({
      ...arSheet,
      sections: [{ ...arSheet.sections[0], nested: { [key]: ['secret'] } }],
    }), null, key);
  }
});

test('checks current device session and activation state', () => {
  assert.equal(isCurrentCandidateSession(
    { candidateSession: true, sessionGeneration: 4 },
    { sessionGeneration: 4 },
  ), true);
  assert.equal(isCurrentCandidateSession(
    { candidateSession: true, sessionGeneration: 3 },
    { sessionGeneration: 4 },
  ), false);
  assert.equal(isCurrentCandidateSession({}, { sessionGeneration: 0 }), false);

  const now = Date.UTC(2026, 10, 16);
  assert.equal(isActiveActivation({ status: 'active', expiresAt: null }, now), true);
  assert.equal(isActiveActivation({ status: 'active', expiresAt: now + 1 }, now), true);
  assert.equal(isActiveActivation({ status: 'active', expiresAt: { toMillis: () => now - 1 } }, now), false);
  assert.equal(isActiveActivation({ status: 'inactive', expiresAt: null }, now), false);
});

test('content versions are canonical and renderer-sensitive', () => {
  const reordered = {
    sections: arSheet.sections,
    title: arSheet.title,
    language: arSheet.language,
    pdfEnabled: true,
  };
  const v1 = revisionContentVersion(arSheet, RENDERER_VERSION);
  assert.match(v1, /^[a-f0-9]{64}$/);
  assert.equal(v1, revisionContentVersion(reordered, RENDERER_VERSION));
  assert.notEqual(v1, revisionContentVersion({ ...arSheet, title: 'نسخة جديدة' }, RENDERER_VERSION));
  assert.notEqual(v1, revisionContentVersion(arSheet, 'revision-pdf-v2'));
});

test('artifact ids and paths are isolated and filenames remain safe', () => {
  const version = revisionContentVersion(arSheet, RENDERER_VERSION);
  assert.notEqual(revisionArtifactId('u1', 'track', version), revisionArtifactId('u2', 'track', version));
  assert.equal(revisionStoragePath('u1', 'track', version), `revision-pdfs/u1/track/${version}.pdf`);
  assert.equal(revisionDownloadFilename('مفتش/ضرائب\u0000', 'ar'), 'مفتش-ضرائب-ورقة-مراجعة.pdf');
  assert.equal(revisionDownloadFilename('Inspecteur des impôts / CNSS', 'fr'), 'Inspecteur des impôts - CNSS-fiche-de-revision.pdf');
  assert.equal(revisionDownloadFilename('', 'fr'), 'MauriExam-fiche-de-revision.pdf');
  assert.ok(revisionDownloadFilename('أ'.repeat(150), 'ar').length <= 104);
});
