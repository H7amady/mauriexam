import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublication, sha, validateReceiptFreshness, privatePlan, compareOldSnapshots } from '../scratchpad/hamady-publication-core.mjs';

const bytes = readFileSync(new URL('../scratchpad/muraqib-khazina-bac-240/bank-240-reviewed.json', import.meta.url));
const expectedHash = '8a2610a65574c08c6a56c0d0bbb15dcfd0c0ebd3b74fac2f06b3a15cc9167ce3';
const emptyTargets = () => ({ track: { exists: false }, activation: { exists: false }, parent: { exists: false },
  bank: { empty: true }, global: { empty: true }, activations: [] });
function harness(overrides = {}) {
  const calls = { batches: 0, creates: [], commits: 0, backups: 0 };
  const params = { mode: 'apply', bytes, expectedHash, targets: emptyTargets(),
    documents: Array.from({ length: 242 }, (_, i) => [`target/${i}`, { i }]),
    beforeCommit: () => { calls.backups++; },
    db: { batch() { calls.batches++; return {
      create(ref, data) { calls.creates.push([ref, data]); },
      async commit() { calls.commits++; },
    }; } }, ...overrides };
  return { calls, params };
}

it('changed reviewed source aborts the executable write boundary before batch or backup', async () => {
  const { calls, params } = harness({ bytes: Buffer.concat([bytes, Buffer.from(' ')]) });
  await assert.rejects(createPublication(params), /Reviewed bank changed/);
  assert.deepEqual(calls, { batches: 0, creates: [], commits: 0, backups: 0 });
});

it('every target conflict aborts without a batch, backup or commit', async () => {
  for (const patch of [{ track: { exists: true } }, { activation: { exists: true } }, { parent: { exists: true } },
    { bank: { empty: false } }, { global: { empty: false } }, { activations: ['unexpected'] }]) {
    const { calls, params } = harness({ targets: { ...emptyTargets(), ...patch } });
    await assert.rejects(createPublication(params), /Target already exists or conflicts/);
    assert.deepEqual(calls, { batches: 0, creates: [], commits: 0, backups: 0 });
  }
});

it('dry-run validates the actual reviewed bank and produces zero commits or batches', async () => {
  assert.equal(sha(bytes), expectedHash);
  const { calls, params } = harness({ mode: 'dry-run' });
  assert.deepEqual(await createPublication(params), { committed: false });
  assert.deepEqual(calls, { batches: 0, creates: [], commits: 0, backups: 0 });
});

it('apply uses one create-only batch after backup (fake DB only)', async () => {
  const { calls, params } = harness();
  assert.deepEqual(await createPublication(params), { committed: true });
  assert.equal(calls.batches, 1);
  assert.equal(calls.commits, 1);
  assert.equal(calls.backups, 1);
  assert.equal(calls.creates.length, 242);
});

it('protection receipt rejects future, invalid, non-finite and stale ages, accepts only [0,24h)', () => {
  const now = Date.parse('2026-09-13T20:00:00Z');
  for (const verifiedAt of [new Date(now + 1).toISOString(), 'invalid', Infinity,
    new Date(now - 86400000).toISOString(), new Date(now - 86400001).toISOString()]) {
    assert.throws(() => validateReceiptFreshness(verifiedAt, now), /timestamp/);
  }
  assert.doesNotThrow(() => validateReceiptFreshness(new Date(now).toISOString(), now));
  assert.doesNotThrow(() => validateReceiptFreshness(new Date(now - 86399999).toISOString(), now));
});

const categories = ['a', 'b', 'c', 'd', 'e', 'f'];
const oldTrack = { questionCount: 60, timeLimitMinutes: 120, categoryQuotas: { old: 60 } };
const planArgs = { oldTrack, categories, ownerUid: 'owner', sourceHash: expectedHash };
it('private verification uses immutable saved settings despite public timer/quotas drift or deletion', () => {
  const expectedPrivateTrack = privatePlan(planArgs);
  for (const changedOld of [{ questionCount: 5, timeLimitMinutes: 1, categoryQuotas: {} }, null]) {
    assert.deepEqual(privatePlan({ ...planArgs, oldTrack: changedOld, evidence: { expectedPrivateTrack } }), expectedPrivateTrack);
  }
  assert.throws(() => privatePlan({ ...planArgs, evidence: {} }), /immutable private track plan/);
});

it('ordinary old activation usage is recorded separately from old content and activation settings', () => {
  const before = { track: oldTrack, questions: [{ path: 'questions/q', data: { text: 'old' } }],
    activations: [{ path: 'candidates/a/activations/old', data: { status: 'active', attemptCreditsRemaining: 3, inProgressAttemptId: null } }] };
  const after = structuredClone(before);
  after.activations[0].data.attemptCreditsRemaining = 2;
  after.activations[0].data.inProgressAttemptId = 'attempt';
  const compared = compareOldSnapshots(before, after);
  assert.equal(compared.oldBankUnchanged, true);
  assert.equal(compared.oldActivationSettingsUnchanged, true);
  assert.equal(compared.oldActivationOperationalChanges.length, 1);
  assert.deepEqual(compared.oldActivationOperationalChanges[0].changes.attemptCreditsRemaining, { before: 3, after: 2 });
  after.track.timeLimitMinutes = 90;
  assert.equal(compareOldSnapshots(before, after).oldBankUnchanged, false);
  after.activations[0].data.status = 'inactive';
  assert.equal(compareOldSnapshots(before, after).oldActivationSettingsUnchanged, false);
});
