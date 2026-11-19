import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  buildLeaderboardRequest,
  currentMonthInMauritania,
  formatLeaderboardMessage,
  todayInMauritania,
} from '../admin-app/public/exam-leaderboard-core.js';
import { loadExamLeaderboard } from '../admin-app/public/admin-core.js';

test('derives Mauritania day and month independently of the runtime timezone', () => {
  const nearMidnight = new Date('2026-11-18T23:30:00-02:00');
  assert.equal(todayInMauritania(nearMidnight), '2026-11-19');
  assert.equal(currentMonthInMauritania(nearMidnight), '2026-11');
});

test('formats an Arabic daily top-three message with full phones and compact scores', () => {
  const message = formatLeaderboardMessage({
    trackName: 'إطار اقتصادي — CNSS', periodType: 'day', period: '2026-11-18',
    entries: [
      { rank: 1, phone: '31794724', scoreOutOf20: 16.75 },
      { rank: 2, phone: '43043191', scoreOutOf20: 15.8 },
      { rank: 3, phone: '49020690', scoreOutOf20: 15 },
    ],
  });
  assert.match(message, /أفضل نتائج اليوم/);
  assert.match(message, /إطار اقتصادي — CNSS/);
  assert.match(message, /18\/11\/2026/);
  assert.match(message, /1\. 31794724 — 16\.75\/20/);
  assert.match(message, /2\. 43043191 — 15\.8\/20/);
  assert.match(message, /3\. 49020690 — 15\/20/);
  assert.equal(message.split('\n').filter((line) => /^\d+\./.test(line)).length, 3);
});

test('formats a monthly message and an explicit empty result', () => {
  const populated = formatLeaderboardMessage({
    trackName: 'إطار قانوني — CNSS', periodType: 'month', period: '2026-11',
    entries: [{ rank: 1, phone: '22000000', scoreOutOf20: 14.333 }],
  });
  assert.match(populated, /أفضل نتائج شهر نوفمبر 2026/);
  assert.match(populated, /14\.33\/20/);

  const empty = formatLeaderboardMessage({
    trackName: 'إطار قانوني — CNSS', periodType: 'month', period: '2026-11', entries: [],
  });
  assert.match(empty, /لا توجد نتائج مؤهلة/);
});

test('formats the WhatsApp message entirely in French for a French Track', () => {
  const message = formatLeaderboardMessage({
    trackName: 'Cadre économiste — CNSS', language: 'fr',
    periodType: 'month', period: '2026-11',
    entries: [{ rank: 1, phone: '31794724', scoreOutOf20: 16.5 }],
  });
  assert.match(message, /Meilleurs résultats de novembre 2026/);
  assert.match(message, /Période : novembre 2026/);
  assert.match(message, /Félicitations aux lauréats/);
  assert.doesNotMatch(message, /أفضل|الفترة|مبروك/);
});

test('builds a request using only the active daily or monthly period', () => {
  const common = { trackId: 'economic-cnss', day: '2026-11-18', month: '2026-10', limit: '5' };
  assert.deepEqual(buildLeaderboardRequest({ ...common, periodType: 'day' }), {
    trackId: 'economic-cnss', periodType: 'day', period: '2026-11-18', limit: 5,
  });
  assert.deepEqual(buildLeaderboardRequest({ ...common, periodType: 'month' }), {
    trackId: 'economic-cnss', periodType: 'month', period: '2026-10', limit: 5,
  });
});

test('admin callable wrapper invokes getExamLeaderboard and returns its data', async () => {
  const calls = [];
  const callFunction = (_functions, name) => async (params) => {
    calls.push({ name, params });
    return { data: { entries: [] } };
  };
  const params = { trackId: 'economic-cnss', periodType: 'day', period: '2026-11-18', limit: 3 };
  assert.deepEqual(await loadExamLeaderboard({}, params, callFunction), { entries: [] });
  assert.deepEqual(calls, [{ name: 'getExamLeaderboard', params }]);
});

test('admin HTML exposes the complete leaderboard control and result contract', async () => {
  const html = await readFile(new URL('../admin-app/public/index.html', import.meta.url), 'utf8');
  for (const id of [
    'leaderboard-track', 'leaderboard-period-type', 'leaderboard-day', 'leaderboard-month',
    'leaderboard-limit', 'leaderboard-load', 'leaderboard-error', 'leaderboard-empty',
    'leaderboard-table-body', 'leaderboard-copy', 'leaderboard-copy-status',
  ]) {
    assert.match(html, new RegExp(`id=["']${id}["']`));
  }
});
