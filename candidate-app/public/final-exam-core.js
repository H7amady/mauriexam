import { shuffle } from './exam-draw.js';
import {
  collection,
  doc,
  getDoc,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { assertActivationCanStartAttempt, StartAttemptError } from './exam-core.js';
import { retryTransientRead } from './review-access.js';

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

async function loadOwnedAttempt(db, uid, attemptId) {
  const snapshot = await getDoc(doc(db, 'attempts', attemptId));
  if (!snapshot.exists() || snapshot.data().candidateUid !== uid) return null;
  return { attemptId, resumed: true, data: snapshot.data() };
}

/**
 * Starts (or resumes) the single fixed final exam attached to a Track.
 * This path deliberately ignores attemptCreditsRemaining: final-exam access
 * follows only the paid activation's active/non-expired window and can be
 * repeated without limit. Its independent lock allows an ordinary exam and
 * a final exam to coexist without either mode blocking the other.
 */
export async function startOrResumeFinalExam({ user, db, trackId, rng = Math.random }) {
  if (!user?.uid) throw new StartAttemptError('not-authenticated', 'سجل الدخول لبدء الامتحان النهائي.');
  if (user.isAnonymous) throw new StartAttemptError('not-active', 'الامتحان النهائي متاح للمشتركين فقط.');
  if (globalThis.navigator?.onLine === false) throw new StartAttemptError('offline', 'اتصل بالإنترنت لبدء الامتحان النهائي.');

  const uid = user.uid;
  const activationRef = doc(db, 'candidates', uid, 'activations', trackId);
  const activationSnapshot = await getDoc(activationRef);
  const activation = activationSnapshot.exists() ? activationSnapshot.data() : null;
  assertActivationCanStartAttempt(activation, new Date(), false);

  if (activation.inProgressFinalAttemptId) {
    const resumed = await loadOwnedAttempt(db, uid, activation.inProgressFinalAttemptId);
    if (resumed?.data?.status === 'in_progress') return resumed;

    // Releases locks left by the older browser submission path, which
    // completed the Attempt but only cleared the ordinary-exam lock. A
    // candidate affected by that bug otherwise reopens the same correction
    // forever. The compare inside the transaction prevents this recovery
    // from clearing a newer final attempt started concurrently elsewhere.
    const staleAttemptId = activation.inProgressFinalAttemptId;
    await runTransaction(db, async (transaction) => {
      const currentSnapshot = await transaction.get(activationRef);
      if (currentSnapshot.exists() && currentSnapshot.data().inProgressFinalAttemptId === staleAttemptId) {
        transaction.update(activationRef, { inProgressFinalAttemptId: null });
      }
    });
  }

  const definitionSnapshot = await getDoc(doc(db, 'finalExams', trackId));
  if (!definitionSnapshot.exists()) {
    throw new StartAttemptError('final-exam-not-found', 'لا يوجد امتحان نهائي منشور لهذا المسار.');
  }
  const metadata = { finalExamId: definitionSnapshot.id, ...definitionSnapshot.data() };
  let questionSnapshot;
  try {
    questionSnapshot = await retryTransientRead(() => getDocsFromServer(query(
      collection(db, 'finalExamQuestions'),
      where('finalExamId', '==', metadata.finalExamId),
      where('trackId', '==', trackId),
      where('status', '==', 'approved')
    )));
  } catch (error) {
    throw Object.assign(new StartAttemptError('final-exam-load-failed', 'تعذر تحميل الامتحان النهائي. تحقق من الاتصال وأعد المحاولة.'), { cause: error });
  }
  const questions = questionSnapshot.docs.map((item) => ({ questionId: item.id, ...item.data() }));
  try {
    validateFinalExamDefinition({ ...metadata, questions });
  } catch (error) {
    throw Object.assign(new StartAttemptError(error.code || 'invalid-final-exam', error.message), { cause: error });
  }

  const attemptRef = doc(collection(db, 'attempts'));
  const preparedQuestions = prepareFixedFinalQuestions(questions, rng);
  let outcome;
  for (let retry = 0; ; retry += 1) {
    try {
      outcome = await runTransaction(db, async (transaction) => {
        const currentSnapshot = await transaction.get(activationRef);
        const current = currentSnapshot.exists() ? currentSnapshot.data() : null;
        if (current?.inProgressFinalAttemptId) {
          return { attemptId: current.inProgressFinalAttemptId, resumed: true };
        }
        assertActivationCanStartAttempt(current, new Date(), false);
        transaction.set(attemptRef, {
          candidateUid: uid,
          trackId,
          finalExamId: metadata.finalExamId,
          attemptKind: FINAL_EXAM_KIND,
          status: 'in_progress',
          startedAt: serverTimestamp(),
          timeLimitMinutes: 120,
          questions: preparedQuestions,
          answers: {},
        });
        transaction.update(activationRef, { inProgressFinalAttemptId: attemptRef.id });
        return { attemptId: attemptRef.id, resumed: false };
      });
      break;
    } catch (error) {
      const currentSnapshot = await getDoc(activationRef);
      const current = currentSnapshot.exists() ? currentSnapshot.data() : null;
      if (current?.inProgressFinalAttemptId) {
        const resumed = await loadOwnedAttempt(db, uid, current.inProgressFinalAttemptId);
        if (resumed) return resumed;
      }
      if (error.code === 'permission-denied' && retry < 2) continue;
      throw error;
    }
  }
  const loaded = await loadOwnedAttempt(db, uid, outcome.attemptId);
  if (!loaded) throw new StartAttemptError('attempt-not-found', 'تعذر تحميل محاولة الامتحان النهائي.');
  return { ...loaded, resumed: outcome.resumed };
}
