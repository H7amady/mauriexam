import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCandidateTrackRows } from '../admin-app/public/admin-core.js';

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
