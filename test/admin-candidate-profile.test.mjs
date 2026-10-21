import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCandidateTrackRows, candidateSessionSummary, forceCandidateSessionReset } from '../admin-app/public/admin-core.js';

test('candidate profile includes recent tracks that have never been activated', () => {
  const tracks = [
    { id: 'old', name: { ar: 'قديم' } },
    { id: 'recent', name: { ar: 'حديث' } },
  ];
  const activations = new Map([
    ['old', { trackId: 'old', status: 'active', attemptCreditsRemaining: 2 }],
  ]);

  assert.deepEqual(buildCandidateTrackRows(tracks, activations), [
    { trackId: 'old', track: tracks[0], activation: activations.get('old') },
    { trackId: 'recent', track: tracks[1], activation: null },
  ]);
});

test('force reset calls only the trusted session callable with the selected uid', async () => {
  const calls = [];
  const result = await forceCandidateSessionReset({}, ' candidate-7 ', (_functions, name) => {
    assert.equal(name, 'resetCandidateSession');
    return async data => { calls.push(data); return { data: { generation: 8 } }; };
  });
  assert.deepEqual(calls, [{ candidateUid: 'candidate-7' }]);
  assert.deepEqual(result, { generation: 8 });
});

test('candidate session summary exposes only broad device information', () => {
  assert.deepEqual(candidateSessionSummary({
    activeSessionDeviceId: 'secret-installation-id',
    activeSessionDeviceLabel: 'Android · Chrome',
    activeSessionClaimedAt: { toDate: () => new Date('2026-10-21T10:00:00Z') },
  }), {
    active: true,
    label: 'Android · Chrome',
    claimedAt: new Date('2026-10-21T10:00:00Z'),
  });
  assert.deepEqual(candidateSessionSummary({}), { active: false, label: '', claimedAt: null });
});
