import assert from 'node:assert/strict';
import test from 'node:test';
import {
  currentMonthInMauritania,
  formatLeaderboardMessage,
  todayInMauritania,
} from '../admin-app/public/exam-leaderboard-core.js';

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
