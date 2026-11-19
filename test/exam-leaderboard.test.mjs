import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createExamLeaderboardService,
  mauritaniaPeriodRange,
  parseLeaderboardRequest,
  rankEligibleAttempts,
} from '../functions/exam-leaderboard.js';

function error(code, message) {
  return Object.assign(new Error(message), { code });
}

const validData = { trackId: 'economic-cnss', periodType: 'day', period: '2026-11-18', limit: 3 };

test('rejects non-admin callers and malformed periods before loading data', async () => {
  let reads = 0;
  const service = createExamLeaderboardService({
    makeError: error,
    loadTrack: async () => { reads += 1; return { name: { ar: 'إطار اقتصادي' } }; },
    loadAttempts: async () => [],
    loadCandidatePhones: async () => new Map(),
    nowMillis: () => 1,
  });

  await assert.rejects(() => service({ auth: null, data: validData }), { code: 'permission-denied' });
  await assert.rejects(() => service({ auth: { token: {} }, data: validData }), { code: 'permission-denied' });
  for (const data of [
    { ...validData, limit: 4 },
    { ...validData, trackId: '' },
    { ...validData, trackId: 'x'.repeat(129) },
    { ...validData, periodType: 'week' },
    { ...validData, period: '2026-02-30' },
    { ...validData, periodType: 'month', period: '2026-13' },
  ]) {
    await assert.rejects(() => service({ auth: { token: { admin: true } }, data }), { code: 'invalid-argument' });
  }
  assert.equal(reads, 0);
});

test('computes exact Mauritania day and month half-open ranges', () => {
  assert.deepEqual(mauritaniaPeriodRange('day', '2026-11-18'), {
    startMillis: Date.parse('2026-11-18T00:00:00.000Z'),
    endMillis: Date.parse('2026-11-19T00:00:00.000Z'),
  });
  assert.deepEqual(mauritaniaPeriodRange('month', '2024-02'), {
    startMillis: Date.parse('2024-02-01T00:00:00.000Z'),
    endMillis: Date.parse('2024-03-01T00:00:00.000Z'),
  });
  assert.deepEqual(mauritaniaPeriodRange('month', '2026-12'), {
    startMillis: Date.parse('2026-12-01T00:00:00.000Z'),
    endMillis: Date.parse('2027-01-01T00:00:00.000Z'),
  });
});

test('keeps one best eligible official attempt per candidate with deterministic ties', () => {
  const eligible = (overrides = {}) => ({
    candidateUid: 'u1', status: 'completed', trackId: 'economic-cnss',
    submittedAtMillis: Date.parse('2026-11-18T10:00:00Z'),
    timeLimitMinutes: 120, questions: Array(60).fill({}),
    score: { scaledOutOf20: 12 }, ...overrides,
  });
  const attempts = [
    eligible({ score: { scaledOutOf20: 11 }, submittedAtMillis: Date.parse('2026-11-18T09:00:00Z') }),
    eligible({ score: { scaledOutOf20: 16 } }),
    eligible({ candidateUid: 'u2', score: { scaledOutOf20: 16 }, submittedAtMillis: Date.parse('2026-11-18T08:00:00Z') }),
    eligible({ candidateUid: 'u3', score: { scaledOutOf20: 16 }, submittedAtMillis: Date.parse('2026-11-18T08:00:00Z') }),
    eligible({ candidateUid: 'u4', score: { scaledOutOf20: 19 } }),
    eligible({ candidateUid: 'trial', isTrial: true }),
    eligible({ candidateUid: 'review', isChapterReview: true }),
    eligible({ candidateUid: 'short', questions: Array(59).fill({}) }),
    eligible({ candidateUid: 'long', questions: Array(61).fill({}) }),
    eligible({ candidateUid: 'wrong-time', timeLimitMinutes: 90 }),
    eligible({ candidateUid: 'unfinished', status: 'in_progress' }),
    eligible({ candidateUid: 'bad-score', score: { scaledOutOf20: Number.NaN } }),
  ];
  const phonesByUid = new Map([
    ['u1', '40000001'], ['u2', '40000002'], ['u3', '30000003'],
    // u4 deliberately lacks a phone and must be omitted.
  ]);

  assert.deepEqual(rankEligibleAttempts({ attempts, phonesByUid, limit: 3 }), [
    { rank: 1, candidateUid: 'u3', phone: '30000003', scoreOutOf20: 16, submittedAtMillis: Date.parse('2026-11-18T08:00:00Z'), qualifyingAttempts: 1 },
    { rank: 2, candidateUid: 'u2', phone: '40000002', scoreOutOf20: 16, submittedAtMillis: Date.parse('2026-11-18T08:00:00Z'), qualifyingAttempts: 1 },
    { rank: 3, candidateUid: 'u1', phone: '40000001', scoreOutOf20: 16, submittedAtMillis: Date.parse('2026-11-18T10:00:00Z'), qualifyingAttempts: 2 },
  ]);
});

test('service queries the selected range and returns a minimal ranked response', async () => {
  const calls = [];
  const service = createExamLeaderboardService({
    makeError: error,
    loadTrack: async (trackId) => trackId === 'economic-cnss' ? { name: { ar: 'إطار اقتصادي — CNSS' }, requiredLanguages: ['ar'] } : null,
    loadAttempts: async (params) => { calls.push(params); return []; },
    loadCandidatePhones: async () => new Map(),
    nowMillis: () => 1770000000000,
  });
  const result = await service({ auth: { token: { admin: true } }, data: { ...validData, periodType: 'month', period: '2026-11', limit: 5 } });
  assert.deepEqual(calls, [{
    trackId: 'economic-cnss',
    startMillis: Date.parse('2026-11-01T00:00:00.000Z'),
    endMillis: Date.parse('2026-12-01T00:00:00.000Z'),
  }]);
  assert.deepEqual(result, {
    trackId: 'economic-cnss', trackName: 'إطار اقتصادي — CNSS', language: 'ar',
    periodType: 'month', period: '2026-11', generatedAt: 1770000000000, entries: [],
  });
});

test('service exposes the French Track language to message formatting', async () => {
  const service = createExamLeaderboardService({
    makeError: error,
    loadTrack: async () => ({ name: { fr: 'Cadre économiste — CNSS' }, requiredLanguages: ['fr'] }),
    loadAttempts: async () => [],
    loadCandidatePhones: async () => new Map(),
    nowMillis: () => 1,
  });
  const result = await service({ auth: { token: { admin: true } }, data: validData });
  assert.equal(result.language, 'fr');
});

test('service response never exposes internal candidate identifiers', async () => {
  const service = createExamLeaderboardService({
    makeError: error,
    loadTrack: async () => ({ name: { ar: 'مسار' } }),
    loadAttempts: async () => [{
      candidateUid: 'secret-uid', status: 'completed', trackId: 'economic-cnss',
      submittedAtMillis: Date.parse('2026-11-18T08:00:00Z'), timeLimitMinutes: 120,
      questions: Array(60).fill({}), score: { scaledOutOf20: 17 },
    }],
    loadCandidatePhones: async () => new Map([['secret-uid', '31794724']]),
    nowMillis: () => 1,
  });
  const result = await service({ auth: { token: { admin: true } }, data: validData });
  assert.deepEqual(result.entries, [{
    rank: 1, phone: '31794724', scoreOutOf20: 17,
    submittedAtMillis: Date.parse('2026-11-18T08:00:00Z'), qualifyingAttempts: 1,
  }]);
  assert.equal(JSON.stringify(result).includes('secret-uid'), false);
});

test('parseLeaderboardRequest accepts only the two documented request shapes', () => {
  assert.deepEqual(parseLeaderboardRequest(validData), validData);
  assert.deepEqual(parseLeaderboardRequest({ ...validData, periodType: 'month', period: '2026-11', limit: 5 }), {
    trackId: 'economic-cnss', periodType: 'month', period: '2026-11', limit: 5,
  });
});
