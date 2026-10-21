// Pure scoring core (Story 3.3). No DOM, no Firebase — same split as
// exam-draw.js, testable directly from test/exam.test.mjs.
//
// Formula per CLAUDE.md's "Verified Exam Engine Rules" (cross-checked
// against the ministry's own 4 worked scoring examples, all matched to the
// hundredth): for each question with n correct options (out of the
// question's total option count) and m = total - n wrong options,
//   fraction = clamp(correctChecked/n - wrongChecked/m, 0, 1)
//   pointsEarned = fraction * question.weight
// Per-question score floors at 0 rather than going negative and dragging
// the attempt's total down — this repo's settled resolution of the
// CLAUDE.md-flagged open question (ARCHITECTURE-SPINE.md AD, prd.md FR-14).
// Weights sum across all questions, then the total is rescaled to a final
// grade out of 20 ("note sur 20").

/**
 * Scores one already-answered question. Never mutates its inputs.
 *
 * @param {{questionId: string, weight: number, correctAnswers: string[], options: Array<{optionId: string}>}} question
 * @param {string[]} selectedOptionIds
 */
export function scoreQuestion(question, selectedOptionIds) {
  const correctSet = new Set(question.correctAnswers || []);
  const totalOptions = Array.isArray(question.options) ? question.options.length : 0;
  const n = correctSet.size;
  const m = Math.max(0, totalOptions - n);

  let correctChecked = 0;
  let wrongChecked = 0;
  for (const optionId of selectedOptionIds || []) {
    if (correctSet.has(optionId)) correctChecked += 1;
    else wrongChecked += 1;
  }

  const positive = n > 0 ? correctChecked / n : 0;
  const negative = m > 0 ? wrongChecked / m : 0;
  const fraction = Math.max(0, Math.min(1, positive - negative));
  const weight = Number(question.weight) || 0;

  return {
    questionId: question.questionId,
    n,
    m,
    correctChecked,
    wrongChecked,
    fraction,
    weight,
    pointsEarned: fraction * weight,
    // results.js reads this to know which boxes to render as checked (bug
    // found 2026-09-13: it was never here, so every option on the results
    // page rendered as unselected regardless of what the candidate actually
    // picked — a partially-correct answer showed no way to tell *why* it
    // lost points, since the wrongly-checked option never appeared marked).
    selected: [...(selectedOptionIds || [])],
  };
}

/**
 * Scores a full Attempt's `questions` array against its `answers` map.
 * Returns per-question breakdowns plus the aggregate total, out of both the
 * raw weight sum and rescaled to /20.
 *
 * @param {Array<object>} questions
 * @param {Record<string, string[]>} answers
 */
export function scoreAttempt(questions, answers) {
  const perQuestion = (questions || []).map((question) =>
    scoreQuestion(question, answers?.[question.questionId] || [])
  );
  const totalPoints = perQuestion.reduce((sum, q) => sum + q.pointsEarned, 0);
  const maxPoints = perQuestion.reduce((sum, q) => sum + q.weight, 0);
  const scaledOutOf20 = maxPoints > 0 ? (totalPoints / maxPoints) * 20 : 0;
  return { perQuestion, totalPoints, maxPoints, scaledOutOf20 };
}

/**
 * Labels a scored question's state the same way the ministry's own Moodle
 * review screen does ("الحالة"): fully correct, partially correct, or
 * wrong — an unanswered question (fraction 0 from no selections at all)
 * reads the same as a wrong one, matching the reference's own behavior.
 */
export function describeQuestionState(fraction) {
  if (fraction >= 1) return 'صحيحة';
  if (fraction > 0) return 'صحيحة جزئياً';
  return 'خطأ';
}

/** Trims trailing zeros from a fixed-precision number for compact display (e.g. 1.20 -> 1.2, 3.00 -> 3). */
export function formatPoints(value) {
  return Number(value.toFixed(2)).toString();
}
