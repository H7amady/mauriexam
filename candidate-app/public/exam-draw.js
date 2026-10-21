// Pure algorithmic core for Story 3.1/3.2 (spec-3-1-3-2-client-side-start-attempt.md):
// Fisher-Yates shuffle + Category-quota-balanced draw with shortfall-fill.
//
// No Firebase imports, no server-only dependency, no DOM dependency — this
// is deliberately the exact shape ARCHITECTURE-SPINE.md's AD-16 calls for:
// "the pure algorithmic core ... should be written once as plain functions
// with no server-only dependency, so this hardening later is a relocation
// of existing logic, not a rewrite." The Cloud-Function-based predecessor
// this was meant to port from (functions/startAttempt.js) never survived to
// completion — session-interrupted, then deleted along with functions/ when
// the operator pivoted to the client-side v1 (see
// spec-3-1-3-2-start-attempt.md's Spec Change Log) — so this is a fresh
// implementation of the same algorithm described in that spec's Design
// Notes, not a literal copy-paste, but the logic (Fisher-Yates,
// per-Category-quota-with-shortfall-fill) is unchanged from what was
// designed and reasoned about there.
//
// AD-14: shuffling only ever reorders array position — it never touches a
// question's or option's identity (`questionId`/`optionId`), which stays
// stable and is assigned once at authoring time (scripts/seed-questions.mjs).

/**
 * Thrown by `drawQuestions` when the Track's configuration or the approved
 * question bank isn't actually sufficient to run a real draw (review-gate
 * finding: previously this silently created a short or even empty Attempt
 * instead of surfacing a clear error). `code` is stable/switchable, same
 * pattern as exam-core.js's `StartAttemptError` — exam-core.js re-wraps this
 * into a `StartAttemptError` so the UI layer only ever has one error-code
 * vocabulary to render from.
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
 * Draws up to `quota` questions from one Category's pool, spread round-robin
 * across that pool's distinct `topic` values instead of one flat random
 * slice — see the "topic" bullet in `drawQuestions`'s Design Notes below.
 * Topic order and each topic's internal order are freshly shuffled on every
 * call, so which topics get skipped when `quota` is smaller than the topic
 * count rotates draw-to-draw rather than permanently favoring the same few.
 * Falls back to a single bucket (keyed by `category`) when no question in
 * the pool has a `topic` field, which reduces to the old flat-slice
 * behavior byte-for-byte.
 *
 * @param {Array<{questionId: string, category: string, topic?: string}>} categoryPool
 * @param {number} quota already-normalized (non-negative integer)
 * @param {() => number} rng
 */
function drawBalancedByTopic(categoryPool, quota, rng) {
  if (quota <= 0) return [];

  const byTopic = new Map();
  for (const question of categoryPool) {
    const topic = question.topic ?? question.category;
    const bucket = byTopic.get(topic);
    if (bucket) {
      bucket.push(question);
    } else {
      byTopic.set(topic, [question]);
    }
  }
  const topicPools = shuffle([...byTopic.values()], rng).map((pool) => shuffle(pool, rng));

  const result = [];
  let anyTakenThisRound = true;
  while (result.length < quota && anyTakenThisRound) {
    anyTakenThisRound = false;
    for (const pool of topicPools) {
      if (result.length >= quota) break;
      if (pool.length > 0) {
        result.push(pool.shift());
        anyTakenThisRound = true;
      }
    }
  }
  return result;
}

/**
 * Draws up to `quota` questions from `pool`, tier-by-tier when `priority` is
 * supplied — extracted from `drawQuestions`'s own `select` closure so
 * `drawFromCategory` (مراجعة خاصة / chapter-focused review) can reuse the
 * exact same "unseen first, then wrong, then partial, then already-correct"
 * behavior without duplicating it. Tier 0 (unseen, absent from `priority`)
 * is drawn first, then 1 (wrong/unanswered), 2 (partial), 3 (correct) —
 * see `drawQuestions`'s own `priority` param doc for the tier meanings.
 *
 * @param {Array<object>} pool
 * @param {number} quota already-normalized (non-negative integer)
 * @param {() => number} rng
 * @param {Map<string, number>|null} priority
 */
function selectByPriority(pool, quota, rng, priority) {
  if (!priority) return drawBalancedByTopic(pool, quota, rng);
  const selected = [];
  for (let tier = 0; tier <= 3 && selected.length < quota; tier += 1) {
    selected.push(...drawBalancedByTopic(pool.filter(q => (priority.get(q.questionId) ?? 0) === tier), quota - selected.length, rng));
  }
  return selected;
}

/**
 * Splits `totalQuota` as evenly as possible across `weights` (a sorted
 * ascending array of distinct point-values) — largest-remainder method:
 * every tier gets `floor(totalQuota / weights.length)`, then the leftover
 * remainder (always < weights.length) is handed one-by-one to the first
 * tiers in sorted order. For every real bank seen so far (60 questions,
 * weights {1.2, 1.8, 3}) this divides evenly (20/20/20, no remainder) — the
 * remainder handling only exists so a track whose quota total isn't a
 * multiple of the tier count degrades to "as even as integers allow"
 * instead of miscounting.
 *
 * @param {number[]} weights sorted ascending, distinct, non-empty.
 * @param {number} totalQuota
 * @returns {Map<number, number>} weight -> target count, summing to totalQuota.
 */
function splitEvenly(weights, totalQuota) {
  const base = Math.floor(totalQuota / weights.length);
  let remainder = totalQuota - base * weights.length;
  const quotas = new Map();
  for (const weight of weights) {
    quotas.set(weight, base + (remainder > 0 ? 1 : 0));
    if (remainder > 0) remainder -= 1;
  }
  return quotas;
}

/**
 * Minimum-cost maximum flow on the small category/weight graph.
 * Bellman-Ford is intentional: reverse residual edges have negative costs
 * and allow earlier allocations to be rerouted without losing optimality.
 */
function minCostFlow(graph, source, sink) {
  let total = 0;
  for (;;) {
    const distance = new Map([...graph.keys()].map(node => [node, Infinity]));
    const parent = new Map();
    distance.set(source, 0);
    for (let pass = 1; pass < graph.size; pass += 1) {
      let changed = false;
      for (const [node, edges] of graph) {
        for (const edge of edges) {
          const candidate = distance.get(node) + edge.cost;
          if (edge.remaining > 0 && candidate < distance.get(edge.to)) {
            distance.set(edge.to, candidate);
            parent.set(edge.to, edge);
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
    if (!parent.has(sink)) return total;
    let bottleneck = Infinity;
    for (let node = sink; node !== source; node = parent.get(node).from) {
      bottleneck = Math.min(bottleneck, parent.get(node).remaining);
    }
    for (let node = sink; node !== source; node = parent.get(node).from) {
      const edge = parent.get(node);
      edge.remaining -= bottleneck;
      edge.reverse.remaining += bottleneck;
    }
    total += bottleneck;
  }
}

/**
 * Allocate category/weight/priority groups with exact category and evenly
 * split weight margins. Costs encode lexicographic tier counts (0,1,2,3).
 * Seeded shuffled category and weight traversal breaks equal-cost ties;
 * this is randomized feasible allocation, not uniform sampling of all draws.
 * Returns null for the existing category-only unweighted fallback.
 */
function allocateByCategoryAndWeight(questions, normalizedQuotas, totalQuota, rng, priority, margins = null) {
  const weights = [...new Set(
    questions.map(question => Number(question.weight)).filter(Number.isFinite)
  )].sort((a, b) => a - b);
  if (weights.length === 0) return null;
  const weightQuotas = margins || splitEvenly(weights, totalQuota);
  const categories = Object.keys(normalizedQuotas);
  const cells = new Map(categories.map(category => [category, new Map(weights.map(weight => [weight, []]))]));
  for (const question of questions) {
    cells.get(question.category)?.get(Number(question.weight))?.push(question);
  }

  const graph = new Map();
  const addEdge = (from, to, capacity, cost = 0) => {
    if (!graph.has(from)) graph.set(from, []);
    if (!graph.has(to)) graph.set(to, []);
    const forward = { from, to, remaining: capacity, cost };
    const reverse = { from: to, to: from, remaining: 0, cost: -cost, reverse: forward };
    forward.reverse = reverse;
    graph.get(from).push(forward);
    graph.get(to).push(reverse);
    return forward;
  };
  const source = 'source', sink = 'sink';
  // A lost unseen slot outweighs all possible lower-tier improvements;
  // a lost wrong slot similarly outweighs all partial/correct improvements.
  const base = totalQuota + 1;
  const costs = [0, base ** 2, base ** 2 + base, base ** 2 + base + 1];
  const groups = [];
  for (const category of shuffle(categories, rng)) {
    const categoryNode = `c:${category}`;
    addEdge(source, categoryNode, normalizedQuotas[category]);
    for (const weight of shuffle(weights, rng)) {
      const pool = cells.get(category).get(weight);
      for (let tier = 0; tier <= 3; tier += 1) {
        const eligible = pool.filter(q => (priority?.get(q.questionId) ?? 0) === tier);
        if (!eligible.length) continue;
        groups.push({ pool: eligible, tier, edge: addEdge(categoryNode, `w:${weight}`, eligible.length, costs[tier]) });
      }
    }
  }
  for (const weight of weights) addEdge(`w:${weight}`, sink, weightQuotas.get(weight));
  const achieved = minCostFlow(graph, source, sink);
  return { groups: groups.map(({ pool, tier, edge }) => ({ pool, tier, quota: pool.length - edge.remaining })), achieved };
}

// Opt-in only. Enumerate every floor/ceiling margin, retaining the best
// lexicographic unseen/wrong/partial/correct allocation across feasible flows.
// This is a compatibility policy for existing bank points, not an exam rule.
function allocateProportionally(questions, quotas, total, rng, priority, policy) {
  const invalid = (detail) => { throw new DrawError('invalid-draw-policy', `Invalid bank-proportional draw policy: ${detail}`); };
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)
    || policy.mode !== 'bank-proportional' || Object.keys(policy).some(key => key !== 'mode')) invalid('unsupported configuration');
  if (!questions.length || questions.some(q => typeof q.weight !== 'number' || !Number.isFinite(q.weight) || q.weight <= 0)) invalid('positive numeric weights required');
  if (questions.some(q => !Object.hasOwn(quotas, q.category))) invalid('question category missing from quotas');
  if (priority !== null && (!(priority instanceof Map) || [...priority.values()].some(tier => !Number.isInteger(tier) || tier < 0 || tier > 3))) invalid('priority tiers must be integers 0–3');
  const weights = [...new Set(questions.map(q => q.weight))].sort((a,b) => a-b);
  // Bound the opt-in enumeration rather than freezing the browser on malformed
  // banks with a separate point value for every question (supported: <=12 tiers).
  if (weights.length > 12) invalid('at most 12 weight tiers supported');
  const bounds = weights.map(weight => {
    const numerator = total * questions.filter(q => q.weight === weight).length;
    return [Math.floor(numerator / questions.length), Math.ceil(numerator / questions.length)];
  });
  let best = null, bestCounts = null, ties = 0;
  const margins = new Map();
  const visit = (index, remaining) => {
    if (index === weights.length) {
      if (remaining !== 0) return;
      const allocation = allocateByCategoryAndWeight(questions, quotas, total, rng, priority, margins);
      if (allocation.achieved !== total) return;
      const counts = [0,0,0,0];
      for (const group of allocation.groups) counts[group.tier] += group.quota;
      const difference = bestCounts ? counts.findIndex((count, i) => count !== bestCounts[i]) : -1;
      if (!best || (difference !== -1 && counts[difference] > bestCounts[difference])) {
        best = allocation; bestCounts = counts; ties = 1;
      } else if (difference === -1 && rng() < 1 / ++ties) best = allocation;
      return;
    }
    const [floor, ceiling] = bounds[index];
    for (const value of new Set([floor, ceiling])) {
      if (value > remaining) continue;
      margins.set(weights[index], value);
      visit(index + 1, remaining - value);
    }
  };
  visit(0, total);
  return best || { groups: [], achieved: 0 };
}

/**
 * Category-quota-balanced draw with shortfall-fill (Design Notes, carried
 * forward from spec-3-1-3-2-start-attempt.md):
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
 *    Attempt — a Candidate should never end up "taking an exam" with fewer
 *    questions than the Track promises, with no indication anything was
 *    wrong.
 *  - Within one Category's quota, the draw is spread round-robin across
 *    that Category's distinct `topic` values (shuffled order each draw)
 *    rather than taken as one flat random slice of the Category's pool —
 *    see `drawBalancedByTopic`. This matters for a Category that is itself
 *    a consolidated "chapter" bundling several narrower source-topics: a
 *    flat slice could, by chance, land entirely on 1-2 topics and starve
 *    the rest for that whole Attempt. A question with no `topic` field
 *    falls back to its own `category` as its topic key, which collapses
 *    this to a single bucket — i.e. exactly the old flat-shuffle-and-take
 *    behavior — for every Track that doesn't use the topic sub-grouping.
 *  - The final question order is shuffled (not grouped by Category), and
 *    each drawn question's own `options` array is independently shuffled
 *    too (AD-14: option identity travels via `optionId`, never position). A
 *    question with a missing/non-array `options` field is treated as having
 *    zero options rather than throwing — malformed content shouldn't crash
 *    the whole draw for every other question.
 *
 * This is the fallback path only, used when the pool has no usable `weight`
 * data (see `drawQuestions`'s own doc) — the weight-blind cross-category
 * shortfall-fill described above is exactly what the weight-aware path
 * deliberately does *not* do, since filling one Category's shortfall from
 * another would silently throw off the weight-tier balance instead.
 *
 * Does not mutate its inputs; returns new question objects with a new,
 * shuffled `options` array.
 */
function drawByCategoryOnly(questions, normalizedQuotas, totalQuota, rng, priority, select) {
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
    const categoryPool = byCategory.get(category) || [];
    for (const question of select(categoryPool, quota)) {
      drawnIds.add(question.questionId);
      drawn.push(question);
    }
  }

  const shortfall = totalQuota - drawn.length;

  if (shortfall > 0) {
    const remaining = questions.filter((question) => !drawnIds.has(question.questionId));
    const remainingPool = priority ? select(remaining, shortfall) : shuffle(remaining, rng);
    for (const question of remainingPool.slice(0, shortfall)) {
      drawnIds.add(question.questionId);
      drawn.push(question);
    }
  }

  return drawn;
}

/**
 * Draws a full mixed exam: `normalizedQuotas` Category totals AND an even
 * split of `totalQuota` across every distinct `weight` tier present in the
 * pool must *both* land exactly (spec, 2026-09-15, after reverse-engineering
 * three independent real ministry exams that all showed the identical
 * 20/20/20-at-1.2/1.8/3-points shape) — see `allocateByCategoryAndWeight`
 * for how that two-margin allocation is solved, and `drawByCategoryOnly` for
 * the Category-only fallback used when the pool carries no `weight` data at
 * all. Allocation maximizes unseen slots, then wrong, partial and correct
 * slots across feasible cells. Topic round-robin applies within each
 * allocated (Category, weight, priority) group.
 *
 * Throws `DrawError('insufficient-question-bank')` — rather than silently
 * satisfying one margin at the other's expense, or handing back a short
 * Attempt — whenever the bank can't support the full Category-and-weight
 * combination, even if enough questions exist somewhere in total; that
 * distinction is exactly the point of this function over the plain
 * Category-only fallback.
 *
 * Does not mutate its inputs; returns new question objects with a new,
 * shuffled `options` array.
 *
 * @param {Array<{questionId: string, category: string, topic?: string, weight?: number, options: Array<{optionId: string, [key: string]: unknown}>, [key: string]: unknown}>} questions
 *   Approved questions available to draw from (already scoped to one Track).
 *   `topic`, if present, is a finer-grained sub-Category used only to
 *   balance the draw within each `category` bucket — see `drawBalancedByTopic`.
 * @param {Record<string, number>} categoryQuotas Track's configured per-Category quotas.
 * @param {() => number} [rng] injectable RNG, see `shuffle`.
 * @param {Map<string, number>|null} [priority] covered IDs mapped to revision
 *   tiers 1 (wrong/unanswered), 2 (partial), 3 (correct); absent IDs are unseen.
 * @param {{mode: 'bank-proportional'}|undefined} [weightDrawPolicy]
 *   Optional per-track policy: floor/ceiling of bank-proportional tier targets,
 *   optimized across feasible margins. Omission preserves legacy seeded draws.
 * @returns {Array<{questionId: string, category: string, options: Array<{optionId: string, [key: string]: unknown}>, [key: string]: unknown}>}
 */
export function drawQuestions(questions, categoryQuotas, rng = Math.random, priority = null, weightDrawPolicy = undefined) {
  if (weightDrawPolicy !== undefined && (!categoryQuotas || Array.isArray(categoryQuotas)
    || typeof categoryQuotas !== 'object'
    || Object.values(categoryQuotas).some(quota => !Number.isSafeInteger(quota) || quota < 0))) {
    throw new DrawError('invalid-draw-policy', 'Bank-proportional draws require non-negative integer category quotas.');
  }
  questions = [...new Map(questions.map(question => [question.questionId, question])).values()];
  const select = (pool, quota) => selectByPriority(pool, quota, rng, priority);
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

  const allocation = weightDrawPolicy === undefined
    ? allocateByCategoryAndWeight(questions, normalizedQuotas, totalQuota, rng, priority)
    : allocateProportionally(questions, normalizedQuotas, totalQuota, rng, priority, weightDrawPolicy);
  let drawn;

  if (allocation === null) {
    drawn = drawByCategoryOnly(questions, normalizedQuotas, totalQuota, rng, priority, select);
  } else if (allocation.achieved < totalQuota) {
    throw new DrawError(
      'insufficient-question-bank',
      `لا توجد أسئلة معتمدة كافية لتلبية حصص الفئات وحصص مستويات الأوزان معًا (${allocation.achieved}/${totalQuota}) لهذا المسار.`
    );
  } else {
    drawn = [];
    for (const { pool, quota } of allocation.groups) {
      drawn.push(...drawBalancedByTopic(pool, quota, rng));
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

/**
 * مراجعة خاصة (chapter-focused free practice, 2026-09-14): draws exactly
 * `count` questions from ONE Category only — deliberately no shortfall-fill
 * from other Categories the way `drawQuestions` does for a full mixed exam,
 * since the whole point of this mode is staying inside the chapter the
 * Candidate picked. If that Category's own approved pool has fewer than
 * `count` questions, this throws rather than silently drawing fewer or
 * spilling into other Categories — the caller (review.js) is expected to
 * have already shown the Candidate the real available count before letting
 * them pick `count`, so this should only ever fail on a stale/racing bank.
 *
 * @param {Array<{questionId: string, category: string, topic?: string, options: Array<{optionId: string, [key: string]: unknown}>, [key: string]: unknown}>} questions
 *   Approved questions available to draw from (already scoped to one Track).
 * @param {string} category
 * @param {number} count
 * @param {() => number} [rng] injectable RNG, see `shuffle`.
 * @param {Map<string, number>|null} [priority] see `drawQuestions`'s own doc.
 * @returns {Array<{questionId: string, category: string, options: Array<{optionId: string, [key: string]: unknown}>, [key: string]: unknown}>}
 */
export function drawFromCategory(questions, category, count, rng = Math.random, priority = null) {
  const quota = normalizeQuota(count);
  if (quota <= 0) {
    throw new DrawError('no-quota-configured', 'الرجاء اختيار عدد أسئلة أكبر من صفر.');
  }

  const deduped = [...new Map(questions.map((question) => [question.questionId, question])).values()];
  const pool = deduped.filter((question) => question.category === category);
  const drawn = selectByPriority(pool, quota, rng, priority);

  if (drawn.length < quota) {
    throw new DrawError(
      'insufficient-question-bank',
      `لا توجد أسئلة معتمدة كافية (${drawn.length}/${quota}) في هذا المحور.`
    );
  }

  return shuffle(drawn, rng).map((question) => ({
    ...question,
    options: shuffle(Array.isArray(question.options) ? question.options : [], rng),
  }));
}
