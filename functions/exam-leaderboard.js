export const LEADERBOARD_TIME_ZONE = 'Africa/Nouakchott';

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

function invalidPeriod(periodType, period) {
  if (periodType === 'day') {
    const match = DAY_PATTERN.exec(period);
    if (!match) return true;
    const [, yearText, monthText, dayText] = match;
    const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText)));
    return date.getUTCFullYear() !== Number(yearText)
      || date.getUTCMonth() !== Number(monthText) - 1
      || date.getUTCDate() !== Number(dayText);
  }
  if (periodType === 'month') {
    const match = MONTH_PATTERN.exec(period);
    return !match || Number(match[2]) < 1 || Number(match[2]) > 12;
  }
  return true;
}

export function parseLeaderboardRequest(data) {
  const trackId = typeof data?.trackId === 'string' ? data.trackId.trim() : '';
  const periodType = data?.periodType;
  const period = typeof data?.period === 'string' ? data.period : '';
  const limit = data?.limit;
  if (!trackId || trackId.length > 128 || !['day', 'month'].includes(periodType)
    || invalidPeriod(periodType, period) || ![3, 5].includes(limit)) {
    throw new TypeError('invalid-leaderboard-request');
  }
  return { trackId, periodType, period, limit };
}

export function mauritaniaPeriodRange(periodType, period) {
  if (invalidPeriod(periodType, period)) throw new TypeError('invalid-leaderboard-period');
  if (periodType === 'day') {
    const [, year, month, day] = DAY_PATTERN.exec(period).map(Number);
    const startMillis = Date.UTC(year, month - 1, day);
    return { startMillis, endMillis: Date.UTC(year, month - 1, day + 1) };
  }
  const [, year, month] = MONTH_PATTERN.exec(period).map(Number);
  return {
    startMillis: Date.UTC(year, month - 1, 1),
    endMillis: Date.UTC(year, month, 1),
  };
}

function isEligible(attempt) {
  return attempt?.status === 'completed'
    && attempt.isTrial !== true
    && attempt.isChapterReview !== true
    && attempt.attemptKind !== 'final_exam'
    && Array.isArray(attempt.questions)
    && attempt.questions.length === 60
    && attempt.timeLimitMinutes === 120
    && typeof attempt.candidateUid === 'string'
    && attempt.candidateUid.length > 0
    && Number.isFinite(attempt.score?.scaledOutOf20)
    && Number.isFinite(attempt.submittedAtMillis);
}

export function rankEligibleAttempts({ attempts, phonesByUid, limit }) {
  const candidates = new Map();
  for (const attempt of attempts) {
    if (!isEligible(attempt)) continue;
    const current = candidates.get(attempt.candidateUid);
    const score = attempt.score.scaledOutOf20;
    const better = !current || score > current.scoreOutOf20
      || (score === current.scoreOutOf20 && attempt.submittedAtMillis < current.submittedAtMillis);
    const next = better ? {
      candidateUid: attempt.candidateUid,
      scoreOutOf20: score,
      submittedAtMillis: attempt.submittedAtMillis,
      qualifyingAttempts: (current?.qualifyingAttempts ?? 0) + 1,
    } : { ...current, qualifyingAttempts: current.qualifyingAttempts + 1 };
    candidates.set(attempt.candidateUid, next);
  }

  return [...candidates.values()]
    .map((entry) => ({ ...entry, phone: String(phonesByUid.get(entry.candidateUid) ?? '').trim() }))
    .filter((entry) => entry.phone)
    .sort((left, right) => right.scoreOutOf20 - left.scoreOutOf20
      || left.submittedAtMillis - right.submittedAtMillis
      || left.phone.localeCompare(right.phone))
    .slice(0, limit)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}

function trackDisplayName(track, trackId) {
  if (typeof track?.name === 'string' && track.name.trim()) return track.name.trim();
  return track?.name?.ar?.trim() || track?.name?.fr?.trim() || trackId;
}

function trackLanguage(track) {
  const languages = Array.isArray(track?.requiredLanguages) ? track.requiredLanguages : [];
  return languages.length === 1 && languages[0] === 'fr' ? 'fr' : 'ar';
}

export function createExamLeaderboardService(deps) {
  return async function getExamLeaderboard(request) {
    if (request?.auth?.token?.admin !== true) {
      throw deps.makeError('permission-denied', 'هذه العملية متاحة للإدارة فقط.');
    }
    let input;
    try {
      input = parseLeaderboardRequest(request.data);
    } catch {
      throw deps.makeError('invalid-argument', 'بيانات الترتيب غير صالحة.');
    }
    const range = mauritaniaPeriodRange(input.periodType, input.period);
    const track = await deps.loadTrack(input.trackId);
    if (!track) throw deps.makeError('not-found', 'المسار غير موجود.');
    const attempts = await deps.loadAttempts({ trackId: input.trackId, ...range });
    const candidateUids = [...new Set(attempts.filter(isEligible).map((attempt) => attempt.candidateUid))];
    const phonesByUid = await deps.loadCandidatePhones(candidateUids);
    return {
      trackId: input.trackId,
      trackName: trackDisplayName(track, input.trackId),
      language: trackLanguage(track),
      periodType: input.periodType,
      period: input.period,
      generatedAt: deps.nowMillis(),
      entries: rankEligibleAttempts({ attempts, phonesByUid, limit: input.limit })
        .map(({ candidateUid: _internalUid, ...publicEntry }) => publicEntry),
    };
  };
}
