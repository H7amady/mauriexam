import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCandidateTokenClaims,
  computeClaimWindow,
  normalizeGeneration,
  sanitizeDeviceMetadata,
} from '../functions/candidate-session.js';
import {
  classifySessionFailure,
  describeDeviceLabel,
  tokenSessionState,
} from '../candidate-app/public/candidate-session-core.js';

describe('candidate session server domain', () => {
  it('normalizes only non-negative integer generations', () => {
    assert.equal(normalizeGeneration(undefined), 0);
    assert.equal(normalizeGeneration(0), 0);
    assert.equal(normalizeGeneration(7), 7);
    for (const malformed of [-1, 1.5, '2', NaN, Infinity]) {
      assert.equal(normalizeGeneration(malformed), 0);
    }
  });

  it('sanitizes bounded device metadata and rejects an empty device id', () => {
    assert.deepEqual(
      sanitizeDeviceMetadata({ deviceId: `  dev\u0000-${'x'.repeat(140)}  `, deviceLabel: ` Android\nChrome ${'y'.repeat(90)}` }),
      { deviceId: `dev-${'x'.repeat(124)}`, deviceLabel: `Android Chrome ${'y'.repeat(65)}` },
    );
    assert.throws(() => sanitizeDeviceMetadata({ deviceId: '\u0000\n', deviceLabel: 'Chrome' }), /invalid-device-id/);
  });

  it('builds the claims Firestore rules will enforce', () => {
    assert.deepEqual(buildCandidateTokenClaims(7), {
      candidateSession: true,
      sessionGeneration: 7,
    });
  });

  it('limits claims to twelve inside a fixed ten-minute window', () => {
    const start = Date.parse('2026-10-21T12:00:00Z');
    assert.deepEqual(computeClaimWindow(null, start), {
      allowed: true,
      count: 1,
      windowStartedAtMillis: start,
    });
    assert.deepEqual(computeClaimWindow({ count: 11, windowStartedAtMillis: start }, start + 599_999), {
      allowed: true,
      count: 12,
      windowStartedAtMillis: start,
    });
    assert.deepEqual(computeClaimWindow({ count: 12, windowStartedAtMillis: start }, start + 599_999), {
      allowed: false,
      count: 12,
      windowStartedAtMillis: start,
    });
    assert.deepEqual(computeClaimWindow({ count: 12, windowStartedAtMillis: start }, start + 600_000), {
      allowed: true,
      count: 1,
      windowStartedAtMillis: start + 600_000,
    });
  });
});

describe('candidate session client domain', () => {
  it('classifies candidate token state without restricting trials or admins', () => {
    assert.equal(tokenSessionState({ user: { uid: 'anon', isAnonymous: true }, token: {}, profileGeneration: null }), 'anonymous');
    assert.equal(tokenSessionState({ user: { uid: 'admin' }, token: { admin: true }, profileGeneration: null }), 'admin');
    assert.equal(tokenSessionState({ user: { uid: 'u1' }, token: {}, profileGeneration: 1 }), 'bootstrap');
    assert.equal(tokenSessionState({ user: { uid: 'u1' }, token: { candidateSession: true, sessionGeneration: 3 }, profileGeneration: 3 }), 'current');
    assert.equal(tokenSessionState({ user: { uid: 'u1' }, token: { candidateSession: true, sessionGeneration: 2 }, profileGeneration: 3 }), 'displaced');
  });

  it('creates broad labels without retaining a full user agent', () => {
    const android = describeDeviceLabel({ platform: 'Linux armv8l', userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36' });
    const iphone = describeDeviceLabel({ platform: 'iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1' });
    assert.equal(android, 'Android · Chrome');
    assert.equal(iphone, 'iPhone · Safari');
    assert.doesNotMatch(android + iphone, /14|18|SM-A155F|Mozilla/);
  });

  it('requires confirmed server state before labeling a failure as displacement', () => {
    assert.equal(classifySessionFailure({ error: { code: 'firestore/permission-denied' }, checkResult: { state: 'displaced' } }), 'displaced');
    assert.equal(classifySessionFailure({ error: { code: 'firestore/permission-denied' }, checkResult: null }), 'other');
    assert.equal(classifySessionFailure({ error: { code: 'functions/unavailable' }, checkResult: null }), 'retryable');
    assert.equal(classifySessionFailure({ error: new TypeError('Failed to fetch'), checkResult: null }), 'retryable');
  });
});
