import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { economicFinalArabic } from '../scripts/final-exam-content/economic-final-ar.mjs';

const exam = JSON.parse(readFileSync('scratchpad/cnss-final-exams/cnss-cadre-economique.json', 'utf8'));

test('generated artifact remains identical to the curated source definition', () => {
  assert.deepEqual(exam, { ...economicFinalArabic, questions: economicFinalArabic.questions });
});

const allocation = {
  'الاقتصاد الكلي': 18,
  'المدارس والنظريات الاقتصادية وروادها': 12,
  'الاقتصاد الجزئي': 9,
  'السياسة النقدية والمالية': 8,
  'مبادئ الإحصاء': 5,
  'CNSS والحماية الاجتماعية': 5,
  'الحساب الاقتصادي البسيط': 3,
};

test('economic final matches the approved official-style blueprint', () => {
  assert.equal(exam.questions.length, 60);
  assert.ok(exam.questions.filter((q) => q.isCaseStudy).length >= 15);
  assert.ok(exam.questions.filter((q) => q.isCaseStudy).length <= 18);
  assert.equal(exam.questions.filter((q) => q.cnssContext).length, 5);
  const categories = Object.fromEntries(Object.keys(allocation).map((category) => [
    category, exam.questions.filter((q) => q.category === category).length,
  ]));
  assert.deepEqual(categories, allocation);
  assert.deepEqual(Object.fromEntries([1.2, 1.8, 3].map((weight) => [
    weight, exam.questions.filter((q) => q.weight === weight).length,
  ])), { 1.2: 20, 1.8: 20, 3: 20 });
});

test('theory strand covers the reported schools, economists, and IS-LM model', () => {
  const theory = exam.questions.filter((q) => q.category === 'المدارس والنظريات الاقتصادية وروادها');
  const visible = theory.flatMap((q) => [q.question.ar, q.explanation.ar, ...q.options.map((o) => o.text.ar)]).join('\n');
  for (const term of ['الكلاسيكية', 'كينز', 'آدم سميث', 'اليد الخفية', 'النقدية', 'IS–LM']) {
    assert.match(visible, new RegExp(term, 'u'));
  }
});

test('weight reflects cognitive and case depth rather than serial cycling', () => {
  const direct = exam.questions.filter((q) => !q.isCaseStudy);
  const cases = exam.questions.filter((q) => q.isCaseStudy);
  assert.ok(direct.filter((q) => q.weight === 1.2).length >= 14);
  assert.ok(direct.every((q) => q.question.ar.length <= 300));
  assert.ok(cases.filter((q) => q.weight === 3).length >= 6);
  assert.ok(cases.every((q) => q.question.ar.length >= 105));
  assert.ok(exam.questions.filter((q) => q.weight === 3).every((q) => q.question.ar.length >= 45));
  assert.notDeepEqual(exam.questions.slice(0, 9).map((q) => q.weight), [1.2, 1.8, 3, 1.2, 1.8, 3, 1.2, 1.8, 3]);
});

test('answer keys and source positions resist fixed guessing patterns', () => {
  const nCounts = [0, 0, 0, 0, 0];
  const positions = [0, 0, 0, 0, 0];
  let frontLoaded = 0;
  for (const question of exam.questions) {
    nCounts[question.correctAnswers.length] += 1;
    const correctPositions = question.correctAnswers.map((id) => question.options.findIndex((o) => o.optionId === id)).sort((a, b) => a - b);
    correctPositions.forEach((position) => { positions[position] += 1; });
    if (correctPositions.every((position, index) => position === index)) frontLoaded += 1;
  }
  for (let n = 1; n <= 4; n += 1) assert.ok(nCounts[n] >= 6, `n=${n} underrepresented`);
  const slots = positions.reduce((sum, value) => sum + value, 0);
  positions.forEach((count) => assert.ok(count / slots >= 0.15 && count / slots <= 0.25));
  assert.ok(frontLoaded <= 9);
});

test('questions have individual corrections, option rationales, and low repetition', () => {
  const stems = new Set();
  const options = new Set();
  const explanations = new Set();
  const openings = new Map();
  for (const question of exam.questions) {
    const stem = question.question.ar.trim();
    stems.add(stem);
    explanations.add(question.explanation.ar.trim());
    const opening = stem.replace(/[؟?.،,:;؛«»“”'’()]/g, ' ').split(/\s+/).slice(0, 5).join(' ');
    openings.set(opening, (openings.get(opening) || 0) + 1);
    assert.ok(question.explanation.ar.length >= 150);
    assert.deepEqual(Object.keys(question.optionFeedback).sort(), question.options.map((o) => o.optionId).sort());
    for (const option of question.options) {
      options.add(option.text.ar.trim());
      const feedback = question.optionFeedback[option.optionId]?.ar || '';
      assert.ok(feedback.length >= 35);
      assert.doesNotMatch(feedback, /ينسجم هذا الاختيار مع القاعدة|يخلط هذا الاختيار بين مفاهيم/);
    }
  }
  assert.equal(stems.size, 60);
  assert.ok(options.size >= 285);
  assert.ok(explanations.size >= 58);
  assert.ok(Math.max(...openings.values()) <= 3);
});

test('the rebuilt artifact does not leak other languages or meta-authoring notes', () => {
  const visible = exam.questions.flatMap((question) => [
    question.question.ar,
    question.explanation.ar,
    ...question.options.map((option) => option.text.ar),
    ...Object.values(question.optionFeedback).map((feedback) => feedback.ar),
  ]).join('\n');
  assert.doesNotMatch(visible, /\b(?:Correct|Incorrect|Question|option)\b/i);
  assert.doesNotMatch(visible, /(?:سأغير|لنراجع|تصحيح:|كمساعد|نموذج لغوي|ذكاء اصطناعي قال)/);
  assert.ok(exam.questions.every((q) => q.sources?.length));
});
