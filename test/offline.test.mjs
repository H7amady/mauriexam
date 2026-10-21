import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshotOf, deadlineOf, validateSnapshot, correctForClockSkew } from '../candidate-app/public/attempt-storage.js';
import { createAttemptSync } from '../candidate-app/public/attempt-sync.js';

const data = () => ({ candidateUid: 'owner', trackId: 'track', startedAt: Date.now(), timeLimitMinutes: 120,
  status: 'in_progress', answers: {}, questions: [{ questionId: 'q', options: ['a','b','c','d','e'].map(optionId => ({ optionId })) }] });
function fixture() {
  let saved, remote = data(), online = false;
  const storage = { trust: async () => {}, save: async (value, expected) => {
    if ((saved?.revision ?? null) !== expected) throw new Error('storage-conflict');
    saved = structuredClone({ ...value, revision: (expected || 0) + 1 }); return saved;
  } };
  const controller = createAttemptSync({ snapshot: snapshotOf('owner', 'id', remote), storage, online: () => online,
    commit: async s => { remote = { ...remote, answers: s.data.answers, status: s.pending ? 'completed' : remote.status }; return remote; } });
  return { controller, storage, saved: () => saved, remote: () => remote, connect: () => { online = true; } };
}
test('timestamps serialize to the original deadline; malformed values never restart the timer', () => {
  const original = data(); original.startedAt = { toMillis: () => 1700000000000 };
  const snapshot = snapshotOf('owner', 'id', original);
  assert.equal(deadlineOf(snapshot.data), 1700007200000);
  for (const value of [null, undefined, NaN, 'today']) assert.throws(() => deadlineOf({ ...original, startedAt: value }));
  assert.throws(() => validateSnapshot(snapshot, 'other'));
});
// 2026-09-16 (operator report): some iPhone candidates saw a brand-new exam
// auto-finish before they could answer anything — almost certainly the
// device's own clock disagreeing with the server's, since the whole
// draw-and-load flow takes seconds, nowhere near a real timeLimitMinutes
// (measured in hours). correctForClockSkew is the guard: only ever kicks in
// for a *freshly created* attempt whose computed deadline already looks
// passed, and never touches a genuine resume (where an already-past
// deadline is the real, intended end of a returning Candidate's time).
test('correctForClockSkew rescues a freshly-started attempt from a wrong device clock, but never touches a real resume', () => {
  const now = 1700000000000;
  // Freshly started, deadline already in the "past" by the device's own
  // clock -> corrected to a full fresh duration measured from now.
  assert.equal(correctForClockSkew(now - 60000, 120, true, now), now + 120 * 60000);
  // Freshly started, but the deadline is still genuinely in the future (a
  // normal small processing delay) -> left completely alone.
  assert.equal(correctForClockSkew(now + 1000, 120, true, now), now + 1000);
  // A genuine resume with an already-past deadline is real, not a clock
  // error -> must stay exactly as computed, i.e. still expired.
  assert.equal(correctForClockSkew(now - 60000, 120, false, now), now - 60000);
  // A genuine resume still comfortably within its time budget -> unaffected
  // either way.
  assert.equal(correctForClockSkew(now + 1000, 120, false, now), now + 1000);
  // The exact boundary (deadline == now) counts as "already expired" for a
  // fresh start too, matching startTimer's own `remainingSeconds <= 0` check.
  assert.equal(correctForClockSkew(now, 120, true, now), now + 120 * 60000);
});
test('rapid offline changes are durable before submit, then latest frozen choices complete', async () => {
  const f = fixture(); await f.controller.enableStorage();
  await Promise.all([f.controller.edit('q',['a']), f.controller.edit('q',['a','d']), f.controller.edit('q',['d'])]);
  assert.deepEqual(f.saved().data.answers.q, ['d']);
  await f.controller.submit();
  assert.equal(f.saved().pending, true);
  await assert.rejects(() => f.controller.edit('q', ['b']));
  f.connect(); await f.controller.sync();
  assert.equal(f.remote().status, 'completed');
  assert.deepEqual(f.remote().answers.q, ['d']);
  assert.equal(f.saved().pending, false);
});
test('stale tab fails CAS instead of overwriting new selections', async () => {
  const f = fixture(); await f.controller.enableStorage();
  const second = createAttemptSync({ snapshot: f.saved(), storage: f.storage, trusted: true, online: () => false, commit: async () => {} });
  await f.controller.edit('q', ['b']);
  await assert.rejects(() => second.edit('q', ['c']), /storage-conflict/);
  assert.deepEqual(f.saved().data.answers.q, ['b']);
});
test('storage denial keeps edits in memory and does not claim durable success', async () => {
  let observed;
  const c = createAttemptSync({ snapshot: snapshotOf('owner','id',data()), trusted: true,
    storage: { save: async () => { throw new Error('quota'); } }, online: () => false, commit: async () => {}, onState: s => { observed = s; } });
  await c.edit('q', ['e']);
  assert.equal(c.trusted, false); assert.deepEqual(c.snapshot.data.answers.q, ['e']); assert.equal(observed.trusted, false);
});
test('remote completion wins over unsynchronized local answers', async () => {
  const original = data(), completed = { ...original, status: 'completed', answers: { q: ['c'] } };
  let online = false;
  const c = createAttemptSync({ snapshot: snapshotOf('owner','id', original), online: () => online, commit: async () => completed });
  await c.edit('q', ['a']); online = true; await c.sync();
  assert.deepEqual(c.snapshot.data.answers.q, ['c']); assert.equal(c.snapshot.dirty, false);
});

test('an expired restored attempt cannot change choices and can persist pending submission', async () => {
  const original = { ...data(), startedAt: 1700000000000, timeLimitMinutes: 1 };
  const c = createAttemptSync({ snapshot: snapshotOf('owner','expired',original), online: () => false });
  await assert.rejects(() => c.edit('q',['a']), /attempt-locked/);
  await c.submit(); assert.equal(c.snapshot.pending, true);
  assert.equal(c.snapshot.deadline, 1700000060000);
});

test('clean reconciliation acknowledges without changing persistent revision', async () => {
  const f = fixture(); await f.controller.enableStorage(); const revision = f.saved().revision;
  assert.equal(f.controller.acknowledged, false);
  f.connect(); await f.controller.sync(); await f.controller.sync();
  assert.equal(f.controller.acknowledged, true); assert.equal(f.saved().revision, revision);
});

test('remote conflict retains local answers until explicit server-version recovery', async () => {
  const original = data(); let online = false;
  const remote = { ...original, answers: { q: ['e'] } };
  const c = createAttemptSync({ snapshot: snapshotOf('owner', 'id', original), online: () => online,
    commit: async s => { if (s.dirty) throw new Error('remote-conflict'); return remote; } });
  await c.edit('q', ['a']); online = true;
  await assert.rejects(() => c.sync(), /remote-conflict/);
  assert.deepEqual(c.snapshot.data.answers.q, ['a']);
  await c.useServerVersion(); assert.deepEqual(c.snapshot.data.answers.q, ['e']);
  await c.edit('q', ['b']); c.stop();
});

// 2026-09-16 (operator report + WhatsApp screenshot): a 'remote' conflict
// used to make every later sync()/submit() call reject outright — but the
// only advice the UI ever gave for it ("reload the page") never actually
// resolved anything, since reloading just replays the identical commit
// against the identical remote state. Pressing "finish" must still work —
// matching exam-core.js's own commitAttemptSnapshot, which now always lets
// a pending (finishing) commit through regardless of any prior divergence.
test('a remote conflict no longer blocks a later submit — only a local (same-device) conflict does', async () => {
  const original = data();
  const remote = { ...original, answers: { q: ['e'] } };
  const c = createAttemptSync({ snapshot: snapshotOf('owner', 'id', original), online: () => true,
    commit: async s => {
      if (s.pending) return { ...remote, status: 'completed', answers: s.data.answers };
      if (s.dirty) throw new Error('remote-conflict');
      return remote;
    } });
  await c.edit('q', ['a']);
  await assert.rejects(() => c.sync(), /remote-conflict/); // sets the controller's own conflict to 'remote'
  await c.submit();
  assert.equal(c.snapshot.data.status, 'completed');
  assert.deepEqual(c.snapshot.data.answers.q, ['a']);
});

test('a local (same-device, another tab already owns it) conflict still blocks submit outright', async () => {
  const original = data();
  const storage = { trust: async () => {}, save: async () => { throw new Error('storage-conflict'); } };
  const c = createAttemptSync({ snapshot: snapshotOf('owner', 'id', original), storage, trusted: true, online: () => false, commit: async () => {} });
  await assert.rejects(() => c.edit('q', ['a']), /storage-conflict/); // sets the controller's own conflict to 'local'
  await assert.rejects(() => c.submit(), /attempt-locked/);
});

test('transient pending completion retries are bounded and disposal cancels them', async () => {
  const original = data(); let calls = 0;
  const c = createAttemptSync({ snapshot: snapshotOf('owner','id',original), online: () => true,
    retryDelays: [5,5], commit: async () => { calls++; throw Object.assign(new Error('retry'), { code:'unavailable' }); } });
  await assert.rejects(() => c.submit());
  await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(calls, 3);
  await assert.rejects(() => c.sync()); c.stop();
  await new Promise(resolve => setTimeout(resolve, 25)); assert.equal(calls, 4);
});

test('confirmed device displacement preserves local work and permanently stops remote activity', async () => {
  const original = data(); let commits = 0;
  const saved = [];
  const storage = {
    save: async snapshot => { const next = { ...structuredClone(snapshot), revision: `r${saved.length + 1}` }; saved.push(next); return next; },
  };
  const c = createAttemptSync({
    snapshot: snapshotOf('owner', 'id', original), storage, trusted: true, online: () => false,
    commit: async () => { commits += 1; return original; },
  });
  await c.edit('q', ['d']);
  await c.stopForDisplacement();
  assert.deepEqual(c.snapshot.data.answers.q, ['d']);
  assert.deepEqual(saved.at(-1).data.answers.q, ['d']);
  await assert.rejects(() => c.edit('q', ['a']), /attempt-locked/);
  await assert.rejects(() => c.submit(), /attempt-locked/);
  await c.sync();
  assert.equal(commits, 0);
});
