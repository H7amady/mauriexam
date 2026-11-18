// The only server-side component in this project (every other feature is
// static hosting + direct client-Firestore writes gated by firestore.rules,
// per ARCHITECTURE-SPINE.md AD-16's client-authoritative v1 model). This
// exists specifically because the free-trial feature has a requirement the
// client-only model genuinely can't satisfy: an anonymous visitor must be
// able to draw a real question sample from any published Track's bank
// without ever gaining read access to the rest of that bank (hundreds of
// other questions and their answers). A client-side draw needs to read the
// whole pool first to sample from it — there is no security-rules shape
// that lets a client draw from a pool without first reading the pool. Doing
// the draw here instead (Admin SDK, bypasses firestore.rules entirely)
// means the anonymous browser only ever receives the questions actually
// embedded in its own trial attempt document; firestore.rules separately
// denies anonymous sessions any direct read of the `questions` collection
// at all, so this is the only path they have to see exam content.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { randomInt } from 'node:crypto';
import { drawQuestions, DrawError } from './exam-draw.js';
import { provisionCandidateAccount } from './candidate-provisioning.js';
import {
  createCheckCandidateSession,
  createClaimCandidateSession,
  createResetCandidateSession,
} from './candidate-session.js';
import { createRevisionPdfService } from './revision-pdf-service.js';
import { buildRevisionPdfHtml } from './revision-pdf-template.js';
import { renderRevisionPdf } from './revision-pdf-renderer.js';
import { createExamLeaderboardService } from './exam-leaderboard.js';

const STORAGE_BUCKET = process.env.STORAGE_BUCKET || 'mauriexam.firebasestorage.app';
initializeApp({
  projectId: process.env.GCLOUD_PROJECT || 'mauriexam',
  storageBucket: STORAGE_BUCKET,
});

function examLeaderboardDependencies() {
  const db = getFirestore();
  return {
    makeError: (code, message) => new HttpsError(code, message),
    nowMillis: Date.now,
    loadTrack: async (trackId) => {
      const snapshot = await db.collection('tracks').doc(trackId).get();
      return snapshot.exists ? snapshot.data() : null;
    },
    loadAttempts: async ({ trackId, startMillis, endMillis }) => {
      const snapshot = await db.collection('attempts')
        .where('trackId', '==', trackId)
        .where('status', '==', 'completed')
        .where('submittedAt', '>=', new Date(startMillis))
        .where('submittedAt', '<', new Date(endMillis))
        .get();
      return snapshot.docs.map((attemptDoc) => {
        const data = attemptDoc.data();
        const submittedAtMillis = data.submittedAt?.toMillis?.()
          ?? new Date(data.submittedAt).getTime();
        return { ...data, submittedAtMillis };
      });
    },
    loadCandidatePhones: async (candidateUids) => {
      if (candidateUids.length === 0) return new Map();
      const references = candidateUids.map((uid) => db.collection('candidates').doc(uid));
      const snapshots = await db.getAll(...references);
      return new Map(snapshots
        .filter((snapshot) => snapshot.exists && String(snapshot.data()?.phone ?? '').trim())
        .map((snapshot) => [snapshot.id, String(snapshot.data().phone).trim()]));
    },
  };
}

export const getExamLeaderboard = onCall({ region: 'us-central1' }, (request) => (
  createExamLeaderboardService(examLeaderboardDependencies())(request)
));

// Fixed on purpose, not a parameter the caller supplies: this function runs
// with Admin SDK privileges (no firestore.rules check on its own reads), so
// how long a trial attempt lasts must be decided here, not trusted from
// client input. Which *Track* to draw from IS a caller-supplied parameter
// (the visitor picks from the sign-in screen's per-Track buttons) — safe
// specifically because it's re-validated below against the Track's own
// `published` flag rather than trusted outright, the same gate a real
// Attempt's Track already has to clear.
const TRIAL_TIME_LIMIT_MINUTES = 1;

// Trial-eligible means a real, full-size bank (every real filière so far
// draws 60) — not a smaller reference/test seed like water-engineer's
// 16-question fixture (see CLAUDE.md). This is the actual enforcement
// point; the sign-in screen's own track-button list applies the same
// filter, but that's only which buttons it shows, not a trust boundary —
// a visitor could still hit trial.html?track=water-engineer directly, and
// this check is what actually blocks that.
const MIN_TRIAL_QUESTION_COUNT = 60;

const ALIAS_DOMAIN = 'candidates.mauriexam.internal';

function candidateSessionDependencies() {
  const db = getFirestore();
  const auth = getAuth();
  return {
    makeError: (code, message) => new HttpsError(code, message),
    serverTimestamp: () => FieldValue.serverTimestamp(),
    setCandidateSessionClaims: async (uid, claims) => {
      const user = await auth.getUser(uid);
      await auth.setCustomUserClaims(uid, { ...(user.customClaims ?? {}), ...claims });
    },
    loadProfile: async (uid) => {
      const snapshot = await db.collection('candidates').doc(uid).get();
      return snapshot.exists ? snapshot.data() : null;
    },
    transactProfile: async (uid, mutate) => db.runTransaction(async (transaction) => {
      const reference = db.collection('candidates').doc(uid);
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw new HttpsError('not-found', 'candidate-profile-not-found');
      const result = mutate(snapshot.data());
      transaction.update(reference, result.patch);
      return result.value;
    }),
  };
}

export const claimCandidateSession = onCall((request) => (
  createClaimCandidateSession(candidateSessionDependencies())(request)
));

export const checkCandidateSession = onCall((request) => (
  createCheckCandidateSession(candidateSessionDependencies())(request)
));

export const resetCandidateSession = onCall((request) => (
  createResetCandidateSession(candidateSessionDependencies())(request)
));

function revisionPdfDependencies() {
  const db = getFirestore();
  const bucket = getStorage().bucket();
  const artifacts = db.collection('revisionPdfArtifacts');
  const loadDocument = async (reference) => {
    const snapshot = await reference.get();
    return snapshot.exists ? snapshot.data() : null;
  };
  return {
    makeError: (code, message) => new HttpsError(code, message),
    nowMillis: Date.now,
    loadProfile: (uid) => loadDocument(db.collection('candidates').doc(uid)),
    loadActivation: (uid, trackId) => loadDocument(
      db.collection('candidates').doc(uid).collection('activations').doc(trackId)
    ),
    loadTrack: (trackId) => loadDocument(db.collection('tracks').doc(trackId)),
    loadRevisionSheet: (trackId) => loadDocument(db.collection('trackRevisionSheets').doc(trackId)),
    reserveArtifact: async (payload) => db.runTransaction(async (transaction) => {
      const reference = artifacts.doc(payload.artifactId);
      const snapshot = await transaction.get(reference);
      const current = snapshot.exists ? snapshot.data() : null;
      if (current?.status === 'ready') return { state: 'ready' };
      if (current?.status === 'generating'
        && Number.isFinite(current.leaseStartedAtMillis)
        && payload.nowMillis - current.leaseStartedAtMillis < 2 * 60 * 1000) {
        return { state: 'generating' };
      }
      transaction.set(reference, {
        uid: payload.uid,
        trackId: payload.trackId,
        language: payload.language,
        contentVersion: payload.contentVersion,
        rendererVersion: payload.rendererVersion,
        storagePath: payload.storagePath,
        status: 'generating',
        leaseStartedAtMillis: payload.nowMillis,
        createdAt: current?.createdAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: false });
      return { state: 'reserved' };
    }),
    renderPdf: async ({ sheet, trackName, language, phone }) => {
      const generatedLabel = new Intl.DateTimeFormat(language === 'ar' ? 'ar-MR' : 'fr-FR', {
        dateStyle: 'long', timeZone: 'UTC',
      }).format(new Date());
      return renderRevisionPdf({
        html: buildRevisionPdfHtml({ sheet, trackName, language, phone, generatedLabel }),
      });
    },
    uploadPdf: async (storagePath, buffer, filename, deleteAtMillis) => bucket.file(storagePath).save(buffer, {
      resumable: false,
      metadata: {
        contentType: 'application/pdf',
        cacheControl: 'private, max-age=0, no-store',
        contentDisposition: `attachment; filename="MauriExam-revision.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        customTime: new Date(deleteAtMillis).toISOString(),
      },
    }),
    deleteObsoleteArtifacts: async ({ uid, trackId, keepStoragePath }) => {
      const [files] = await bucket.getFiles({ prefix: `revision-pdfs/${uid}/${trackId}/` });
      await Promise.all(files
        .filter((file) => file.name !== keepStoragePath)
        .map((file) => file.delete({ ignoreNotFound: true }).catch(() => undefined)));
    },
    artifactExists: async (storagePath) => (await bucket.file(storagePath).exists())[0],
    createSignedUrl: async (storagePath, expiresAtMillis) => (await bucket.file(storagePath).getSignedUrl({
      version: 'v4', action: 'read', expires: expiresAtMillis,
    }))[0],
    markArtifactReady: ({ artifactId, ...metadata }) => artifacts.doc(artifactId).set({
      ...metadata, status: 'ready', failureCode: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }),
    markArtifactFailed: ({ artifactId, failureCode }) => artifacts.doc(artifactId).set({
      status: 'failed', failureCode, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }),
  };
}

export const createRevisionPdf = onCall({
  region: 'us-central1',
  timeoutSeconds: 120,
  memory: '1GiB',
  maxInstances: 5,
}, (request) => createRevisionPdfService(revisionPdfDependencies())(request));

export const createCandidate = onCall(async (request) => {
  if (!request.auth?.token?.admin) throw new HttpsError('permission-denied', 'هذه العملية متاحة للإدارة فقط.');
  const phone = String(request.data?.phone ?? '').replace(/[^0-9]/g, '');
  const trackId = request.data?.trackId;
  const credits = request.data?.attemptCreditsRemaining;
  const endMillis = request.data?.accessWindowEndMillis;
  if (phone.length < 8 || typeof trackId !== 'string' || !trackId) throw new HttpsError('invalid-argument', 'رقم الهاتف أو المسار غير صالح.');
  if (credits != null && (!Number.isInteger(credits) || credits < 0)) throw new HttpsError('invalid-argument', 'عدد المحاولات غير صالح.');
  if (endMillis != null && !Number.isFinite(endMillis)) throw new HttpsError('invalid-argument', 'تاريخ نهاية الصلاحية غير صالح.');

  const email = `${phone}@${ALIAS_DOMAIN}`;
  const password = Array.from({ length: 8 }, () => randomInt(0, 10)).join('');
  const auth = getAuth();
  const db = getFirestore();
  try {
    const result = await provisionCandidateAccount({
      findUserByEmail: (value) => auth.getUserByEmail(value),
      createUser: (data) => auth.createUser(data),
      updateUser: (uid, data) => auth.updateUser(uid, data),
      profileExists: async (uid) => (await db.collection('candidates').doc(uid).get()).exists,
      writeCandidateAndActivation: async (payload) => {
        const batch = db.batch();
        batch.set(db.collection('candidates').doc(payload.uid), { phone: payload.phone, createdAt: FieldValue.serverTimestamp(), sessionGeneration: 0 });
        const activation = { trackId: payload.trackId, status: 'active', createdAt: FieldValue.serverTimestamp() };
        if (payload.attemptCreditsRemaining != null) activation.attemptCreditsRemaining = payload.attemptCreditsRemaining;
        if (payload.accessWindowEndMillis != null) activation.accessWindowEnd = new Date(payload.accessWindowEndMillis);
        batch.set(db.collection('candidates').doc(payload.uid).collection('activations').doc(payload.trackId), activation);
        await batch.commit();
      },
    }, { email, phone, password, trackId, attemptCreditsRemaining: credits, accessWindowEndMillis: endMillis });
    return { ...result, phone, password };
  } catch (error) {
    if (error?.code === 'already-exists') throw new HttpsError('already-exists', 'رقم الهاتف هذا مسجل بالفعل.');
    throw error;
  }
});

// A Track can also be excluded from the trial one-off, by an explicit
// tracks/{id}.trialEnabled=false field — an opt-*out*, not opt-in, so
// setting it is the only change needed to pull a Track from the trial
// without touching this function again (e.g. مراقب خزينة, excluded on the
// operator's own call, unrelated to content quality).

/**
 * Starts (or reports back) the caller's one-per-account-per-Track free
 * trial Attempt. The Attempt document lives at a deterministic id
 * (`trial_{uid}_{trackId}`) rather than a random one specifically so
 * re-invoking this after a trial already exists is a plain read, not a
 * second draw — one trial per Firebase Auth uid (including anonymous ones)
 * per Track, by construction, not by a separate "already used" flag that
 * could drift out of sync with reality. A visitor can still try a
 * *different* Track's trial afterward; nothing here limits total trials
 * across Tracks.
 */
export const startTrial = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
  }

  const trackId = request.data?.trackId;
  if (typeof trackId !== 'string' || trackId.length === 0) {
    throw new HttpsError('invalid-argument', 'الرجاء تحديد المسار المطلوب تجربته.');
  }

  const db = getFirestore();
  const attemptRef = db.collection('attempts').doc(`trial_${uid}_${trackId}`);

  const trackSnap = await db.collection('tracks').doc(trackId).get();
  const track = trackSnap.exists ? trackSnap.data() : null;
  // Check before the existing-attempt fast path: private tracks never offer
  // trials, including stale trials or accidentally enabled publication flags.
  if (track?.questionBankType === 'private') {
    throw new HttpsError('failed-precondition', 'هذا المسار غير متاح للتجربة المجانية حالياً.');
  }
  const existingSnap = await attemptRef.get();
  if (existingSnap.exists) {
    const existing = existingSnap.data();
    return {
      attemptId: attemptRef.id,
      resumed: true,
      alreadyUsed: existing.status !== 'in_progress',
    };
  }
  if (
    !track ||
    track.published !== true ||
    !(track.questionCount >= MIN_TRIAL_QUESTION_COUNT) ||
    track.trialEnabled === false
  ) {
    throw new HttpsError('failed-precondition', 'هذا المسار غير متاح للتجربة المجانية حالياً.');
  }
  const categoryQuotas = track.categoryQuotas || {};

  const questionsSnap = await db
    .collection('questions')
    .where('trackId', '==', trackId)
    .where('status', '==', 'approved')
    .get();
  const approvedQuestions = questionsSnap.docs.map((doc) => ({ questionId: doc.id, ...doc.data() }));

  let drawnQuestions;
  try {
    drawnQuestions = drawQuestions(approvedQuestions, categoryQuotas, Math.random, null, track.weightDrawPolicy);
  } catch (error) {
    if (error instanceof DrawError) {
      throw new HttpsError('failed-precondition', error.message);
    }
    throw error;
  }

  await attemptRef.set({
    candidateUid: uid,
    trackId,
    status: 'in_progress',
    startedAt: FieldValue.serverTimestamp(),
    timeLimitMinutes: TRIAL_TIME_LIMIT_MINUTES,
    questions: drawnQuestions,
    answers: {},
    isTrial: true,
  });

  return { attemptId: attemptRef.id, resumed: false, alreadyUsed: false };
});
