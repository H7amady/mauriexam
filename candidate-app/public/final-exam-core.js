import { shuffle } from './exam-draw.js';

export const FINAL_EXAM_KIND = 'final_exam';

export class FinalExamDefinitionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FinalExamDefinitionError';
    this.code = code;
  }
}

function reject(code, message) {
  throw new FinalExamDefinitionError(code, message);
}

export function validateFinalExamDefinition(definition) {
  if (!definition || typeof definition !== 'object') reject('invalid-definition', 'تعريف الامتحان النهائي غير صالح.');
  if (definition.status !== 'live') reject('final-exam-not-live', 'الامتحان النهائي غير متاح حاليًا.');
  for (const key of ['finalExamId', 'trackId', 'language']) {
    if (typeof definition[key] !== 'string' || !definition[key].trim()) reject('invalid-definition', `Missing ${key}`);
  }
  if (definition.questionCount !== 60 || definition.timeLimitMinutes !== 120 || !Array.isArray(definition.questions) || definition.questions.length !== 60) {
    reject('invalid-final-exam-size', 'يجب أن يحتوي الامتحان النهائي على 60 سؤالًا ومدته 120 دقيقة.');
  }

  const questionIds = new Set();
  const weightCounts = new Map([[1.2, 0], [1.8, 0], [3, 0]]);
  for (const question of definition.questions) {
    if (!question || typeof question.questionId !== 'string' || !question.questionId || questionIds.has(question.questionId)) {
      reject('invalid-question-id', 'معرفات أسئلة الامتحان النهائي غير صالحة أو مكررة.');
    }
    questionIds.add(question.questionId);
    if (!weightCounts.has(Number(question.weight))) reject('invalid-weight', 'وزن سؤال الامتحان النهائي غير صالح.');
    weightCounts.set(Number(question.weight), weightCounts.get(Number(question.weight)) + 1);
    if (!Array.isArray(question.options) || question.options.length !== 5) reject('invalid-options', 'يجب أن يملك كل سؤال خمسة خيارات.');
    const optionIds = new Set(question.options.map((option) => option?.optionId));
    if (optionIds.size !== 5 || optionIds.has(undefined) || optionIds.has('')) reject('invalid-options', 'معرفات الخيارات غير صالحة أو مكررة.');
    if (!Array.isArray(question.correctAnswers) || question.correctAnswers.length < 1 || question.correctAnswers.length > 4 ||
        new Set(question.correctAnswers).size !== question.correctAnswers.length ||
        question.correctAnswers.some((optionId) => !optionIds.has(optionId))) {
      reject('invalid-correct-answers', 'مفتاح إجابة سؤال الامتحان النهائي غير صالح.');
    }
  }
  for (const [weight, count] of weightCounts) {
    if (count !== 20) reject('invalid-weight-distribution', `Expected 20 questions at weight ${weight}.`);
  }
  return definition;
}

export function prepareFixedFinalQuestions(questions, rng = Math.random) {
  return shuffle(questions.map((question) => ({
    ...question,
    options: shuffle(question.options, rng),
  })), rng);
}
