import test from 'node:test';
import assert from 'node:assert/strict';

import { createRevisionPdfService } from '../functions/revision-pdf-service.js';

const sheet = {
  pdfEnabled: true,
  language: 'ar',
  title: 'ورقة مراجعة',
  sections: [{ category: 'القانون', bullets: ['قاعدة'] }],
};

function fixture(overrides = {}) {
  let artifactReached = false;
  const deps = {
    nowMillis: () => 1000,
    makeError: (code, message) => Object.assign(new Error(message), { code }),
    loadProfile: async () => ({ phone: '31794724', sessionGeneration: 2 }),
    loadActivation: async () => ({ status: 'active', accessWindowEnd: null }),
    loadTrack: async () => ({ published: true, revisionPdfEnabled: true, language: 'ar', name: 'المسار' }),
    loadRevisionSheet: async () => sheet,
    reserveArtifact: async () => { artifactReached = true; return { state: 'reserved' }; },
    renderPdf: async () => Buffer.from('%PDF-test'),
    uploadPdf: async () => {},
    artifactExists: async () => false,
    createSignedUrl: async () => 'https://storage.test/file',
    markArtifactReady: async () => {},
    markArtifactFailed: async () => {},
    ...overrides,
  };
  return {
    service: createRevisionPdfService(deps),
    artifactReached: () => artifactReached,
  };
}

function request(overrides = {}) {
  return {
    auth: {
      uid: 'candidate-1',
      token: { candidateSession: true, sessionGeneration: 2, firebase: { sign_in_provider: 'password' } },
    },
    data: { trackId: 'cnss-gestionnaire-rh' },
    ...overrides,
  };
}

test('valid current candidate reaches the artifact layer', async () => {
  const ctx = fixture();
  const result = await ctx.service(request());
  assert.equal(ctx.artifactReached(), true);
  assert.equal(result.downloadUrl, 'https://storage.test/file');
  assert.equal(result.cached, false);
});

test('passes a safe localized filename to private object upload', async () => {
  let upload;
  const ctx = fixture({
    nowMillis: () => Date.UTC(2026, 10, 16),
    loadActivation: async () => ({
      status: 'active',
      accessWindowEnd: Date.UTC(2026, 10, 30),
    }),
    uploadPdf: async (storagePath, _buffer, filename, deleteAtMillis) => {
      upload = { storagePath, filename, deleteAtMillis };
    },
  });
  await ctx.service(request());
  assert.match(upload.filename, /المسار-ورقة-مراجعة\.pdf$/);
  assert.equal(upload.deleteAtMillis, Date.UTC(2026, 10, 30));
});

test('expires unlimited access PDFs after sixty days and removes obsolete versions', async () => {
  const now = Date.UTC(2026, 10, 16);
  let cleanup;
  const ctx = fixture({
    nowMillis: () => now,
    deleteObsoleteArtifacts: async (value) => { cleanup = value; },
  });
  await ctx.service(request());
  assert.equal(cleanup.deleteAtMillis, now + 60 * 24 * 60 * 60 * 1000);
  assert.match(cleanup.keepStoragePath, /^revision-pdfs\/candidate-1\/cnss-gestionnaire-rh\//);
});

test('denies unauthenticated, anonymous, and admin callers', async () => {
  await assert.rejects(fixture().service(request({ auth: null })), { code: 'unauthenticated' });
  await assert.rejects(fixture().service(request({ auth: { uid: 'a', token: { firebase: { sign_in_provider: 'anonymous' } } } })), { code: 'permission-denied' });
  await assert.rejects(fixture().service(request({ auth: { uid: 'a', token: { admin: true } } })), { code: 'permission-denied' });
});

test('denies missing, unestablished, and displaced candidate profiles', async () => {
  await assert.rejects(fixture({ loadProfile: async () => null }).service(request()), { code: 'not-found' });
  await assert.rejects(fixture().service(request({ auth: { uid: 'a', token: {} } })), { code: 'failed-precondition' });
  await assert.rejects(fixture({ loadProfile: async () => ({ phone: '31794724', sessionGeneration: 3 }) }).service(request()), { code: 'permission-denied' });
});

test('denies missing, inactive, expired, and wrong-track activations', async () => {
  await assert.rejects(fixture({ loadActivation: async () => null }).service(request()), { code: 'permission-denied' });
  await assert.rejects(fixture({ loadActivation: async () => ({ status: 'inactive' }) }).service(request()), { code: 'permission-denied' });
  await assert.rejects(fixture({ loadActivation: async () => ({ status: 'active', accessWindowEnd: 999 }) }).service(request()), { code: 'permission-denied' });
  await assert.rejects(fixture({ loadActivation: async () => ({ status: 'active', trackId: 'other' }) }).service(request()), { code: 'permission-denied' });
});

test('denies unpublished or PDF-disabled tracks and malformed sheets', async () => {
  await assert.rejects(fixture({ loadTrack: async () => ({ published: false, revisionPdfEnabled: true }) }).service(request()), { code: 'failed-precondition' });
  await assert.rejects(fixture({ loadTrack: async () => ({ published: true, revisionPdfEnabled: false }) }).service(request()), { code: 'failed-precondition' });
  await assert.rejects(fixture({ loadRevisionSheet: async () => null }).service(request()), { code: 'not-found' });
  await assert.rejects(fixture({ loadRevisionSheet: async () => ({ ...sheet, pdfEnabled: false }) }).service(request()), { code: 'failed-precondition' });
});

test('denies language mismatch and accepts unlimited activation', async () => {
  await assert.rejects(fixture({ loadTrack: async () => ({ published: true, revisionPdfEnabled: true, language: 'fr' }) }).service(request()), { code: 'failed-precondition' });
  const ctx = fixture({ loadActivation: async () => ({ status: 'active' }) });
  await ctx.service(request());
  assert.equal(ctx.artifactReached(), true);
});

test('reuses a ready private object with a fresh ten-minute URL', async () => {
  let renders = 0;
  const ctx = fixture({
    reserveArtifact: async () => ({ state: 'ready' }),
    artifactExists: async () => true,
    renderPdf: async () => { renders += 1; return Buffer.from('%PDF'); },
  });
  const result = await ctx.service(request());
  assert.equal(result.cached, true);
  assert.equal(result.expiresAtMillis, 601000);
  assert.equal(renders, 0);
});

test('rejects a concurrent in-flight generation without rendering', async () => {
  let renders = 0;
  const ctx = fixture({
    reserveArtifact: async () => ({ state: 'generating' }),
    renderPdf: async () => { renders += 1; return Buffer.from('%PDF'); },
  });
  await assert.rejects(ctx.service(request()), { code: 'resource-exhausted' });
  assert.equal(renders, 0);
});

test('repairs stale ready metadata when the object is missing', async () => {
  let renders = 0;
  const ctx = fixture({
    reserveArtifact: async () => ({ state: 'ready' }),
    artifactExists: async () => false,
    renderPdf: async () => { renders += 1; return Buffer.from('%PDF'); },
  });
  const result = await ctx.service(request());
  assert.equal(result.cached, false);
  assert.equal(renders, 1);
});

test('marks failed generation and allows the error to surface', async () => {
  let failure;
  const ctx = fixture({
    renderPdf: async () => { throw Object.assign(new Error('boom'), { code: 'renderer-failed' }); },
    markArtifactFailed: async (value) => { failure = value; },
  });
  await assert.rejects(ctx.service(request()), { code: 'renderer-failed' });
  assert.equal(failure.failureCode, 'renderer-failed');
});

test('changed sheet content produces a different artifact reservation', async () => {
  const ids = [];
  const reserveArtifact = async ({ artifactId }) => { ids.push(artifactId); return { state: 'reserved' }; };
  await fixture({ reserveArtifact }).service(request());
  await fixture({ reserveArtifact, loadRevisionSheet: async () => ({ ...sheet, title: 'نسخة محدثة' }) }).service(request());
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});
