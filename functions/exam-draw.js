import { drawQuestions as drawWithPolicy, DrawError as PolicyDrawError } from './exam-draw-policy.js';

// Legacy trial draw preserved for tracks without weightDrawPolicy.
// The opt-in implementation in exam-draw-policy.js is a byte-for-byte copy
// of candidate-app/public/exam-draw.js; parity is guarded by policy tests.
// Cloud Functions uploads only this directory, so the shared policy engine
// needs a deployable copy here (AD-7's separate deployable units).

/**
 * Thrown by `drawQuestions` when the Track's configuration or the approved
 * question bank isn't actually sufficient to run a real draw.
 */
export class DrawError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DrawError';
    this.code = code;
  }
}

/**
 * Fisher-Yates (Durstenfeld) shuffle. Returns a new array in shuffled
 * order; never mutates the input array. `rng` is injectable (must return a
 * float in [0, 1)) so tests can supply a deterministic sequence instead of
 * `Math.random`.
 *
 * @template T
 * @param {T[]} items
 * @param {() => number} [rng]
 * @returns {T[]}
 */
export function shuffle(items, rng = Math.random) {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Coerces a raw `categoryQuotas` value into a safe, non-negative integer —
 * a Track document is admin-authored data, not something this module should
 * ever trust blindly: a negative, fractional, or non-numeric quota must not
 * reach `pool.slice(0, quota)` unclamped (a negative `quota` would make
 * `.slice` count from the end of the array, silently drawing the *wrong*
 * questions instead of erroring or drawing none).
 */
function normalizeQuota(rawQuota) {
  const numeric = Number(rawQuota);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.floor(numeric));
}

/**
 * Category-quota-balanced draw with shortfall-fill:
 *
 *  - For each Category in `categoryQuotas`, draw up to that Category's
 *    quota, chosen at random from that Category's approved questions.
 *  - If a Category has fewer approved questions than its quota (shortfall),
 *    the gap is filled from the remaining pool (any other Category, not
 *    already drawn) rather than erroring out to the Candidate — the total
 *    drawn count still targets the sum of the quotas whenever enough
 *    questions exist anywhere in the bank, even if not enough exist in one
 *    specific Category.
 *  - If, even after shortfall-fill, the bank genuinely doesn't have enough
 *    approved questions overall (or `categoryQuotas` is empty/missing), this
 *    throws `DrawError` rather than silently handing back a short or empty
 *    Attempt.
 *  - The final question order is shuffled (not grouped by Category), and
 *    each drawn question's own `options` array is independently shuffled
 *    too (AD-14: option identity travels via `optionId`, never position). A
 *    question with a missing/non-array `options` field is treated as having
 *    zero options rather than throwing — malformed content shouldn't crash
 *    the whole draw for every other question.
 *
 * Does not mutate its inputs; returns new question objects with a new,
 * shuffled `options` array.
 *
 * @param {Array<{questionId: string, category: string, options: Array<{optionId: string, [key: string]: unknown}>, [key: string]: unknown}>} questions
 *   Approved questions available to draw from (already scoped to one Track).
 * @param {Record<string, number>} categoryQuotas Track's configured per-Category quotas.
 * @param {() => number} [rng] injectable RNG, see `shuffle`.
 * @returns {Array<{questionId: string, category: string, options: Array<{optionId: string, [key: string]: unknown}>, [key: string]: unknown}>}
 */
export function drawQuestions(questions, categoryQuotas, rng = Math.random, priority = null, weightDrawPolicy = undefined) {
  if (weightDrawPolicy !== undefined) {
    try {
      return drawWithPolicy(questions, categoryQuotas, rng, priority, weightDrawPolicy);
    } catch (error) {
      if (error instanceof PolicyDrawError) throw new DrawError(error.code, error.message);
      throw error;
    }
  }
  const normalizedQuotas = Object.fromEntries(
    Object.entries(categoryQuotas || {}).map(([category, rawQuota]) => [
      category,
      normalizeQuota(rawQuota),
    ])
  );
  const totalQuota = Object.values(normalizedQuotas).reduce((sum, quota) => sum + quota, 0);

  if (totalQuota <= 0) {
    throw new DrawError(
      'no-quota-configured',
      'لا يوجد أي حصص فئات مُهيأة لهذا المسار لسحب الأسئلة منها.'
    );
  }

  const byCategory = new Map();
  for (const question of questions) {
    const bucket = byCategory.get(question.category);
    if (bucket) {
      bucket.push(question);
    } else {
      byCategory.set(question.category, [question]);
    }
  }

  const drawnIds = new Set();
  const drawn = [];

  for (const [category, quota] of Object.entries(normalizedQuotas)) {
    const pool = shuffle(byCategory.get(category) || [], rng);
    for (const question of pool.slice(0, quota)) {
      drawnIds.add(question.questionId);
      drawn.push(question);
    }
  }

  const shortfall = totalQuota - drawn.length;

  if (shortfall > 0) {
    const remainingPool = shuffle(
      questions.filter((question) => !drawnIds.has(question.questionId)),
      rng
    );
    for (const question of remainingPool.slice(0, shortfall)) {
      drawnIds.add(question.questionId);
      drawn.push(question);
    }
  }

  if (drawn.length < totalQuota) {
    throw new DrawError(
      'insufficient-question-bank',
      `لا توجد أسئلة معتمدة كافية (${drawn.length}/${totalQuota}) لهذا المسار.`
    );
  }

  return shuffle(drawn, rng).map((question) => ({
    ...question,
    options: shuffle(Array.isArray(question.options) ? question.options : [], rng),
  }));
}
