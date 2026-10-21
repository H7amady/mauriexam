import { scoreQuestion } from './exam-score.js';

function time(value) {
  try {
    const result = value?.toMillis ? value.toMillis() : value instanceof Date ? value.getTime() : typeof value === 'number' ? value : NaN;
    return Number.isFinite(result) ? result : -Infinity;
  } catch { return -Infinity; }
}

// Positive means a is newer. Missing submission dates fall back to start dates.
export function compareCompletedAttempts(a, b) {
  const effective = attempt => {
    const submitted = time(attempt.submittedAt);
    return Number.isFinite(submitted) ? submitted : time(attempt.startedAt);
  };
  const leftTime = effective(a), rightTime = effective(b);
  if (leftTime !== rightTime) return leftTime > rightTime ? 1 : -1;
  for (const key of ['submittedAt', 'startedAt']) {
    const left = time(a[key]), right = time(b[key]);
    if (left !== right) return left > right ? 1 : -1;
  }
  return String(a.attemptId || '').localeCompare(String(b.attemptId || ''));
}

function outcome(question, answers) {
  const options = question.options;
  const correct = question.correctAnswers;
  if (!Array.isArray(options) || !Array.isArray(correct)) return 1;
  const ids = options.map(option => option?.optionId);
  const validId = id => typeof id === 'string' && id.length > 0;
  if (!ids.every(validId) || new Set(ids).size !== ids.length ||
      !correct.length || correct.length >= ids.length ||
      new Set(correct).size !== correct.length || !correct.every(id => ids.includes(id))) return 1;
  const selected = answers?.[question.questionId] ?? [];
  if (!Array.isArray(selected) || !selected.every(id => ids.includes(id))) return 1;
  const { fraction } = scoreQuestion(question, [...new Set(selected)]);
  return fraction >= 1 ? 3 : fraction > 0 ? 2 : 1;
}

// Absent IDs are unseen (tier 0); snapshots, not edited bank keys, grade history.
export function buildBankCoverage(questions, attempts, uid, trackId) {
  const currentIds = new Set(questions.filter(q => q.status == null || q.status === 'approved').map(q => q.questionId));
  const latest = new Map();
  for (const attempt of attempts) {
    if (attempt.status !== 'completed' || attempt.candidateUid !== uid || attempt.trackId !== trackId || attempt.pending) continue;
    for (const question of Array.isArray(attempt.questions) ? attempt.questions : []) {
      if (!question || !currentIds.has(question.questionId)) continue;
      const prior = latest.get(question.questionId);
      if (!prior || compareCompletedAttempts(attempt, prior.attempt) > 0) {
        latest.set(question.questionId, { attempt, tier: outcome(question, attempt.answers) });
      }
    }
  }
  return new Map([...latest].map(([id, value]) => [id, value.tier]));
}
