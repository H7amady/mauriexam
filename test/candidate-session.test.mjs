import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCandidateTokenClaims,
  computeClaimWindow,
  createCheckCandidateSession,
  createClaimCandidateSession,
  createResetCandidateSession,
  normalizeGeneration,
  sanitizeDeviceMetadata,
} from '../functions/candidate-session.js';
import {
  classifySessionFailure,
  describeDeviceLabel,
  tokenSessionState,
} from '../candidate-app/public/candidate-session-core.js';
import {
  claimCurrentCandidateSession,
  ensureCurrentCandidateSession,
  getOrCreateInstallationId,
} from '../candidate-app/public/candidate-session.js';
import { installCandidateSessionGuard } from '../candidate-app/public/session-guard.js';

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

describe('candidate session trusted handlers', () => {
  function profileHarness(initial = { sessionGeneration: 0 }) {
    let profile = initial;
    return {
      get profile() { return profile; },
      async transactProfile(uid, mutate) {
        assert.equal(uid, 'candidate-1');
        if (!profile) throw Object.assign(new Error('missing'), { code: 'not-found' });
        const { patch, value } = mutate(profile);
        profile = { ...profile, ...patch };
        return value;
      },
      async loadProfile(uid) {
        assert.equal(uid, 'candidate-1');
        return profile;
      },
    };
  }

  it('atomically advances a candidate and issues matching custom claims', async () => {
    const store = profileHarness({ sessionGeneration: 0, activeSessionClaimedAt: 100 });
    const issued = [];
    const handler = createClaimCandidateSession({
      ...store,
      nowMillis: () => 1_000,
      serverTimestamp: () => 'SERVER_TIME',
      createCustomToken: async (uid, claims) => {
        issued.push({ uid, claims });
        return 'custom-token-1';
      },
    });
    const result = await handler({
      auth: { uid: 'candidate-1', token: { firebase: { sign_in_provider: 'password' } } },
      data: { deviceId: 'install-1', deviceLabel: 'Android · Chrome' },
    });
    assert.deepEqual(result, { customToken: 'custom-token-1', generation: 1 });
    assert.deepEqual(issued, [{ uid: 'candidate-1', claims: { candidateSession: true, sessionGeneration: 1 } }]);
    assert.equal(store.profile.sessionGeneration, 1);
    assert.equal(store.profile.activeSessionDeviceId, 'install-1');
    assert.equal(store.profile.previousSessionClaimedAt, 100);
    assert.equal(store.profile.activeSessionClaimedAt, 'SERVER_TIME');
    assert.equal(store.profile.sessionClaimCount, 1);
  });

  it('rejects anonymous, missing-profile, and rate-limited claims', async () => {
    const normal = profileHarness({ sessionGeneration: 4 });
    const handler = createClaimCandidateSession({ ...normal, nowMillis: () => 5_000, serverTimestamp: () => 5_000, createCustomToken: async () => 'unused' });
    await assert.rejects(
      handler({ auth: { uid: 'candidate-1', token: { firebase: { sign_in_provider: 'anonymous' } } }, data: { deviceId: 'x' } }),
      (error) => error.code === 'permission-denied',
    );

    const missing = profileHarness(null);
    const missingHandler = createClaimCandidateSession({ ...missing, nowMillis: () => 5_000, serverTimestamp: () => 5_000, createCustomToken: async () => 'unused' });
    await assert.rejects(
      missingHandler({ auth: { uid: 'candidate-1', token: {} }, data: { deviceId: 'x' } }),
      (error) => error.code === 'not-found',
    );

    const limited = profileHarness({ sessionGeneration: 4, sessionClaimCount: 12, sessionClaimWindowStartedAtMillis: 1_000 });
    const limitedHandler = createClaimCandidateSession({ ...limited, nowMillis: () => 2_000, serverTimestamp: () => 2_000, createCustomToken: async () => 'unused' });
    await assert.rejects(
      limitedHandler({ auth: { uid: 'candidate-1', token: {} }, data: { deviceId: 'x' } }),
      (error) => error.code === 'resource-exhausted',
    );
    assert.equal(limited.profile.sessionGeneration, 4);
  });

  it('reissues the current generation to the same installation without advancing it', async () => {
    const store = profileHarness({ sessionGeneration: 6, activeSessionDeviceId: 'same-device', sessionClaimCount: 4 });
    const handler = createClaimCandidateSession({
      ...store,
      nowMillis: () => 5_000,
      serverTimestamp: () => 5_000,
      createCustomToken: async (_uid, claims) => JSON.stringify(claims),
    });
    const result = await handler({ auth: { uid: 'candidate-1', token: {} }, data: { deviceId: 'same-device', deviceLabel: 'Android · Chrome' } });
    assert.equal(result.generation, 6);
    assert.equal(store.profile.sessionGeneration, 6);
    assert.equal(store.profile.sessionClaimCount, 4);
  });

  it('reports displacement only for a real generation mismatch', async () => {
    const store = profileHarness({ sessionGeneration: 3 });
    const handler = createCheckCandidateSession(store);
    assert.deepEqual(await handler({ auth: { uid: 'candidate-1', token: { candidateSession: true, sessionGeneration: 3 } } }), { state: 'current', generation: 3 });
    assert.deepEqual(await handler({ auth: { uid: 'candidate-1', token: { candidateSession: true, sessionGeneration: 2 } } }), { state: 'displaced', generation: 3 });
    await assert.rejects(
      handler({ auth: { uid: 'candidate-1', token: {} } }),
      (error) => error.code === 'failed-precondition',
    );
  });

  it('lets only an admin reset the session without changing product access', async () => {
    const store = profileHarness({ sessionGeneration: 8, phone: '49020690', activeSessionDeviceId: 'old' });
    const handler = createResetCandidateSession({ ...store, serverTimestamp: () => 'SERVER_TIME' });
    await assert.rejects(
      handler({ auth: { uid: 'candidate-1', token: {} }, data: { candidateUid: 'candidate-1' } }),
      (error) => error.code === 'permission-denied',
    );
    assert.deepEqual(
      await handler({ auth: { uid: 'admin-1', token: { admin: true } }, data: { candidateUid: 'candidate-1' } }),
      { generation: 9 },
    );
    assert.equal(store.profile.phone, '49020690');
    assert.equal(store.profile.activeSessionDeviceId, null);
    assert.equal(store.profile.sessionGeneration, 9);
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

describe('candidate session client boundary', () => {
  it('claims after password authentication and exchanges the returned token once', async () => {
    const calls = [];
    const user = { uid: 'candidate-1', isAnonymous: false, getIdTokenResult: async () => ({ claims: {} }) };
    const auth = { currentUser: user };
    const result = await claimCurrentCandidateSession({
      auth,
      functions: {},
      storage: { getItem: () => 'installation-1', setItem: () => {} },
      navigatorLike: { userAgent: 'Android Chrome/140', platform: 'Linux' },
      callFunction: () => async (data) => {
        calls.push(data);
        return { data: { customToken: 'custom-1', generation: 1 } };
      },
      exchangeToken: async (receivedAuth, token) => {
        assert.equal(receivedAuth, auth);
        assert.equal(token, 'custom-1');
        auth.currentUser = { ...user, getIdTokenResult: async () => ({ claims: { candidateSession: true, sessionGeneration: 1 } }) };
      },
    });
    assert.equal(result.uid, 'candidate-1');
    assert.deepEqual(calls, [{ deviceId: 'installation-1', deviceLabel: 'Android · Chrome' }]);
  });

  it('reuses persisted candidate, anonymous, and admin sessions without claiming', async () => {
    for (const fixture of [
      { user: { uid: 'candidate-1', isAnonymous: false }, claims: { candidateSession: true, sessionGeneration: 4 }, expected: 'current', checks: 1 },
      { user: { uid: 'anonymous', isAnonymous: true }, claims: {}, expected: 'anonymous', checks: 0 },
      { user: { uid: 'admin', isAnonymous: false }, claims: { admin: true }, expected: 'admin', checks: 0 },
    ]) {
      const calls = [];
      fixture.user.getIdTokenResult = async () => ({ claims: fixture.claims });
      const state = await ensureCurrentCandidateSession({
        auth: { currentUser: fixture.user },
        functions: {},
        callFunction: (_functions, name) => async () => {
          calls.push(name);
          return { data: { state: 'current', generation: 4 } };
        },
      });
      assert.equal(state, fixture.expected);
      assert.equal(calls.filter(name => name === 'claimCandidateSession').length, 0);
      assert.equal(calls.filter(name => name === 'checkCandidateSession').length, fixture.checks);
    }
  });

  it('rejects a persisted candidate whose claimed generation was displaced on another device', async () => {
    const user = {
      uid: 'candidate-1',
      isAnonymous: false,
      getIdTokenResult: async () => ({
        claims: { candidateSession: true, sessionGeneration: 4 },
      }),
    };
    await assert.rejects(
      ensureCurrentCandidateSession({
        auth: { currentUser: user },
        functions: {},
        callFunction: (_functions, name) => {
          assert.equal(name, 'checkCandidateSession');
          return async () => ({ data: { state: 'displaced', generation: 5 } });
        },
      }),
      /candidate-session-displaced/,
    );
  });

  it('an explicit password login claims this device even when its token carries a stale session', async () => {
    const calls = [];
    const user = {
      uid: 'candidate-1',
      isAnonymous: false,
      getIdTokenResult: async () => ({
        claims: { candidateSession: true, sessionGeneration: 4 },
      }),
    };
    const auth = { currentUser: user };
    const state = await ensureCurrentCandidateSession({
      auth,
      functions: {},
      forceClaim: true,
      storage: { getItem: () => 'this-device', setItem: () => {} },
      callFunction: (_functions, name) => async () => {
        calls.push(name);
        return { data: { customToken: 'fresh-session-token', generation: 6 } };
      },
      exchangeToken: async () => {
        auth.currentUser = {
          ...user,
          getIdTokenResult: async () => ({
            claims: { candidateSession: true, sessionGeneration: 6 },
          }),
        };
      },
    });

    assert.equal(state, 'current');
    assert.deepEqual(calls, ['claimCandidateSession']);
  });

  it('upgrades a legacy persisted password session exactly once', async () => {
    let claimCalls = 0;
    const user = { uid: 'candidate-1', isAnonymous: false, getIdTokenResult: async () => ({ claims: {} }) };
    const auth = { currentUser: user };
    const state = await ensureCurrentCandidateSession({
      auth,
      functions: {},
      storage: { getItem: () => 'install-legacy', setItem: () => {} },
      navigatorLike: { userAgent: 'Safari/604.1', platform: 'iPhone' },
      callFunction: () => async () => {
        claimCalls += 1;
        return { data: { customToken: 'custom-legacy', generation: 5 } };
      },
      exchangeToken: async () => {
        auth.currentUser = { ...user, getIdTokenResult: async () => ({ claims: { candidateSession: true, sessionGeneration: 5 } }) };
      },
    });
    assert.equal(state, 'current');
    assert.equal(claimCalls, 1);
  });

  it('creates a stable installation id and survives blocked storage', () => {
    const values = new Map();
    const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
    assert.equal(getOrCreateInstallationId({ storage, randomUUID: () => 'uuid-1' }), 'uuid-1');
    assert.equal(getOrCreateInstallationId({ storage, randomUUID: () => 'uuid-2' }), 'uuid-1');
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.equal(getOrCreateInstallationId({ storage: blocked, randomUUID: () => 'uuid-fallback' }), 'uuid-fallback');
  });
});

describe('candidate session guard', () => {
  it('checks at startup and confirmed displacement signs out and redirects', async () => {
    const events = new Map();
    const windowLike = {
      addEventListener: (name, fn) => events.set(`w:${name}`, fn),
      removeEventListener: name => events.delete(`w:${name}`),
      setInterval: fn => { events.set('interval', fn); return 7; },
      clearInterval: () => events.delete('interval'),
    };
    const documentLike = {
      visibilityState: 'visible',
      addEventListener: (name, fn) => events.set(`d:${name}`, fn),
      removeEventListener: name => events.delete(`d:${name}`),
    };
    const order = [];
    const user = { uid: 'candidate', isAnonymous: false, getIdTokenResult: async () => ({ claims: { candidateSession: true, sessionGeneration: 2 } }) };
    const guard = installCandidateSessionGuard({
      auth: { currentUser: user }, functions: {}, windowLike, documentLike,
      callFunction: () => async () => ({ data: { state: 'displaced', generation: 3 } }),
      beforeDisplacement: async () => order.push('preserve'),
      signOutUser: async () => order.push('signout'),
      navigate: url => order.push(url),
    });
    assert.equal(await guard.checkNow(), 'displaced');
    assert.deepEqual(order, ['preserve', 'signout', './index.html?session=displaced']);
    assert.equal(events.has('interval'), false);
  });

  it('keeps transient failures non-destructive and checks lifecycle signals', async () => {
    const events = new Map(); let calls = 0; let signedOut = false;
    const windowLike = {
      addEventListener: (name, fn) => events.set(`w:${name}`, fn), removeEventListener() {},
      setInterval: fn => { events.set('interval', fn); return 1; }, clearInterval() {},
    };
    const documentLike = {
      visibilityState: 'visible', addEventListener: (name, fn) => events.set(`d:${name}`, fn), removeEventListener() {},
    };
    const guard = installCandidateSessionGuard({
      auth: { currentUser: { uid: 'candidate', isAnonymous: false, getIdTokenResult: async () => ({ claims: { candidateSession: true, sessionGeneration: 1 } }) } },
      functions: {}, windowLike, documentLike,
      callFunction: () => async () => { calls += 1; throw Object.assign(new Error('offline'), { code: 'functions/unavailable' }); },
      signOutUser: async () => { signedOut = true; }, navigate: () => assert.fail('must not navigate'),
    });
    await guard.checkNow();
    for (const trigger of [events.get('w:online'), events.get('d:visibilitychange'), events.get('interval')]) {
      trigger(); await new Promise(resolve => setTimeout(resolve, 0));
    }
    assert.ok(calls >= 4); assert.equal(signedOut, false); guard.stop();
  });
});
