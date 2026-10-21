import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { provisionCandidateAccount } from '../functions/candidate-provisioning.js';

function harness({ existingUser = null, existingProfile = false } = {}) {
  const calls = [];
  const user = existingUser || { uid: 'candidate-1', email: '49020690@mauriexam.local' };
  return {
    calls,
    deps: {
      async findUserByEmail() {
        calls.push('find-user');
        if (!existingUser) {
          const error = new Error('missing');
          error.code = 'auth/user-not-found';
          throw error;
        }
        return user;
      },
      async createUser(data) {
        calls.push(['create-user', data]);
        return user;
      },
      async updateUser(uid, data) {
        calls.push(['update-user', uid, data]);
      },
      async profileExists(uid) {
        calls.push(['profile-exists', uid]);
        return existingProfile;
      },
      async writeCandidateAndActivation(payload) {
        calls.push(['write-docs', payload]);
      },
    },
  };
}

describe('idempotent candidate provisioning', () => {
  it('creates Auth plus candidate and activation documents for a new phone', async () => {
    const { deps, calls } = harness();
    const result = await provisionCandidateAccount(deps, {
      email: '49020690@mauriexam.local', phone: '49020690', password: '12345678', trackId: 'track-1',
    });

    assert.equal(result.uid, 'candidate-1');
    assert.equal(result.repaired, false);
    assert.ok(calls.some((entry) => Array.isArray(entry) && entry[0] === 'create-user'));
    assert.ok(calls.some((entry) => Array.isArray(entry) && entry[0] === 'write-docs'));
  });

  it('repairs an orphan Auth account left by an interrupted first attempt', async () => {
    const { deps, calls } = harness({ existingUser: { uid: 'orphan-1' }, existingProfile: false });
    const result = await provisionCandidateAccount(deps, {
      email: '49020690@mauriexam.local', phone: '49020690', password: '87654321', trackId: 'track-1',
    });

    assert.deepEqual(result, { uid: 'orphan-1', repaired: true });
    assert.ok(calls.some((entry) => Array.isArray(entry) && entry[0] === 'update-user'));
    assert.ok(calls.some((entry) => Array.isArray(entry) && entry[0] === 'write-docs'));
  });

  it('rejects a real duplicate without resetting its password or documents', async () => {
    const { deps, calls } = harness({ existingUser: { uid: 'existing-1' }, existingProfile: true });

    await assert.rejects(
      () => provisionCandidateAccount(deps, {
        email: '49020690@mauriexam.local', phone: '49020690', password: '87654321', trackId: 'track-1',
      }),
      (error) => error.code === 'already-exists'
    );
    assert.equal(calls.some((entry) => Array.isArray(entry) && entry[0] === 'update-user'), false);
    assert.equal(calls.some((entry) => Array.isArray(entry) && entry[0] === 'write-docs'), false);
  });
});
