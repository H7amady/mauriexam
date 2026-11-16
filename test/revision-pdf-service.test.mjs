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
