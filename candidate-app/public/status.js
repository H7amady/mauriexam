// Form/DOM wiring for FR-4 (candidate's own activation status view). The
// actual business logic (loading activations, classifying Active/expired/
// exhausted) lives in status-core.js so it can be imported and tested
// directly by the Node test suite without a browser/DOM.
//
// This is candidate-app's only page (spec-1-1-1-3): public self-registration
// is retired, accounts are admin-created (FR-1), and there is no separate
// "login page" (a dedicated password-reset flow is explicitly deferred to a
// future story, see deferred-work.md) — this page's own inline sign-in,
// using the same phone-to-email-alias bridge (AD-11, alias.js) the admin
// used to create the account, is the Candidate's one and only entry point
// into the product.

import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { onSnapshot, collection, doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { buildAliasEmail } from './alias.js';
import { classifyActivation, mapActivationDoc, loadCompletedAttempts } from './status-core.js';
import { formatPoints } from './exam-score.js';

const signinSection = document.getElementById('signin-section');
const signinForm = document.getElementById('signin-form');
const signinError = document.getElementById('signin-error');
const phoneInput = document.getElementById('signin-phone');
const passwordInput = document.getElementById('signin-password');
const signinSubmitButton = signinForm.querySelector('button[type="submit"]');

const loadingScreen = document.getElementById('loading-screen');
const statusSection = document.getElementById('status-section');
const signOutButton = document.getElementById('sign-out-button');
const statusError = document.getElementById('status-error');
const statusEmpty = document.getElementById('status-empty');
const statusList = document.getElementById('status-list');

let unsubscribeActivations = null;
const trackNameCache = new Map();

// Bumped on every snapshot fired by watchActivations' onSnapshot listener.
// The async render work below (getTrackName + renderActivation, per
// activation) is not guaranteed to finish in the order its snapshot
// arrived — a newer snapshot's callback can resolve before an older one
// that's still awaiting a slower getDoc(tracks/{trackId}) call. Each
// snapshot callback captures the generation it was called with and bails
// out before touching the DOM if a newer snapshot has since started,
// so a stale render can never overwrite a fresher one.
let activationsRenderGeneration = 0;

function showSigninError(message) {
  signinError.textContent = message;
  signinError.hidden = false;
}

function describeSigninError(error) {
  switch (error?.code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-email':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'رقم الهاتف أو كلمة المرور غير صحيحة.';
    default:
      if (error?.message === 'invalid-phone') {
        return 'الرجاء إدخال رقم هاتف صالح.';
      }
      return 'تعذر تسجيل الدخول. الرجاء المحاولة مرة أخرى.';
  }
}

async function getTrackName(trackId) {
  if (trackNameCache.has(trackId)) return trackNameCache.get(trackId);
  try {
    const trackSnap = await getDoc(doc(db, 'tracks', trackId));
    const name = trackSnap.exists() ? trackSnap.data()?.name?.ar || trackSnap.data()?.name?.fr || trackId : trackId;
    trackNameCache.set(trackId, name);
    return name;
  } catch {
    return trackId;
  }
}

function formatDate(dateValue) {
  if (!(dateValue instanceof Date)) return '';
  return dateValue.toLocaleDateString('ar');
}

function formatScore(score) {
  const scaled = score?.scaledOutOf20;
  return typeof scaled === 'number' ? `${formatPoints(scaled)} / 20` : '—';
}

/**
 * Renders the "previous tries" history for one Track (Story: attempt
 * history) — every completed Attempt, newest first, each linking straight
 * to its own results.html correction view so a Candidate can revisit and
 * compare scores across attempts. Shown regardless of the Track's current
 * activation state: a candidate who has since exhausted their credits or
 * whose access window expired can still look back at what they already did.
 * Renders nothing at all (not even an empty-state message) when there are
 * no completed Attempts yet, to keep a first-time card exactly as simple as
 * before this feature existed.
 */
async function renderAttemptHistory(uid, trackId) {
  let attempts;
  try {
    attempts = await loadCompletedAttempts(db, uid, trackId);
  } catch (error) {
    console.error('loadCompletedAttempts failed', error);
    return null;
  }
  if (attempts.length === 0) return null;

  const section = document.createElement('div');
  section.className = 'attempt-history';

  const heading = document.createElement('h3');
  heading.textContent = 'المحاولات السابقة';
  section.appendChild(heading);

  attempts.forEach((attempt) => {
    const row = document.createElement('a');
    row.className = 'attempt-row';
    row.href = `./results.html?attempt=${encodeURIComponent(attempt.attemptId)}`;

    const dateEl = document.createElement('span');
    const submittedDate = typeof attempt.submittedAt?.toDate === 'function' ? attempt.submittedAt.toDate() : null;
    dateEl.textContent = submittedDate ? formatDate(submittedDate) : '';

    const scoreEl = document.createElement('span');
    scoreEl.className = 'attempt-row-score';
    scoreEl.dir = 'ltr'; // "x / 20" is a fixed-order numeric fraction — same bidi guard as results.js
    scoreEl.textContent = formatScore(attempt.score);

    row.appendChild(dateEl);
    row.appendChild(scoreEl);
    section.appendChild(row);
  });

  return section;
}

async function renderActivation(activation, uid) {
  const trackName = await getTrackName(activation.trackId);
  const classification = classifyActivation(activation);

  const card = document.createElement('article');
  card.className = 'status-card';

  const title = document.createElement('h2');
  title.textContent = trackName;
  card.appendChild(title);

  const badge = document.createElement('span');
  const detail = document.createElement('p');
  detail.className = 'detail';

  // The 'active' case deliberately shows no "نشط" badge/status line
  // (review feedback: redundant once there's an actual action to take) —
  // a candidate who can act doesn't need to be told they can before being
  // shown the button that lets them; the badge is kept for every other
  // state, where it's the only information the candidate gets (there's no
  // action to offer instead).
  switch (classification.state) {
    case 'pending':
      // Defensive only: every account is admin-created already-Active
      // (spec-1-1-1-3, AD-13) — no code path in this product ever creates a
      // 'pending' activation any more, so a Candidate should never actually
      // see this. If it's ever reached regardless, point them at the
      // operator rather than showing retired payment-reference-submission
      // copy (FR-2 is retired).
      badge.className = 'badge badge-pending';
      badge.textContent = 'لم يتم التفعيل بعد';
      detail.textContent = 'لم يتم تفعيل حسابك بعد لهذا المسار. الرجاء التواصل مع الإدارة.';
      card.appendChild(badge);
      card.appendChild(detail);
      break;
    case 'active': {
      const parts = [];
      if (classification.accessWindowEnd) {
        parts.push(`صالح حتى: ${formatDate(classification.accessWindowEnd)}`);
      }
      if (classification.attemptCreditsRemaining !== null && classification.attemptCreditsRemaining !== undefined) {
        parts.push(`عدد المحاولات المتبقية: ${classification.attemptCreditsRemaining}`);
      }
      if (parts.length > 0) {
        detail.textContent = parts.join(' — ');
        card.appendChild(detail);
      }
      // Review-gate fix: this was the actual bug — the active card had no
      // interactive element at all, so a candidate (reported from a real
      // mobile browser) could see "نشط" but had nothing to tap to start.
      const startLink = document.createElement('a');
      startLink.className = 'start-button';
      startLink.href = `./exam.html?track=${encodeURIComponent(activation.trackId)}`;
      startLink.textContent = 'ابدأ الامتحان';
      card.appendChild(startLink);
      break;
    }
    case 'expired':
      badge.className = 'badge badge-blocked';
      badge.textContent = 'انتهت الصلاحية';
      detail.textContent = `انتهت صلاحية النافذة الزمنية للوصول بتاريخ ${formatDate(classification.accessWindowEnd)}. لا يمكنك بدء محاولة جديدة لهذا المسار.`;
      card.appendChild(badge);
      card.appendChild(detail);
      break;
    case 'exhausted':
      badge.className = 'badge badge-blocked';
      badge.textContent = 'انتهت المحاولات';
      detail.textContent = 'لقد استنفدت عدد المحاولات المتاحة لهذا المسار. لا يمكنك بدء محاولة جديدة.';
      card.appendChild(badge);
      card.appendChild(detail);
      break;
    default:
      badge.className = 'badge';
      badge.textContent = '';
      card.appendChild(badge);
      card.appendChild(detail);
  }

  const historySection = await renderAttemptHistory(uid, activation.trackId);
  if (historySection) card.appendChild(historySection);

  return card;
}

function watchActivations(uid) {
  if (unsubscribeActivations) {
    unsubscribeActivations();
    unsubscribeActivations = null;
  }

  unsubscribeActivations = onSnapshot(
    collection(db, 'candidates', uid, 'activations'),
    async (snapshot) => {
      const generation = ++activationsRenderGeneration;
      statusError.hidden = true;
      const activations = snapshot.docs.map(mapActivationDoc);

      if (activations.length === 0) {
        if (generation !== activationsRenderGeneration) return;
        statusList.innerHTML = '';
        statusEmpty.hidden = false;
        return;
      }

      const cards = await Promise.all(activations.map((activation) => renderActivation(activation, uid)));

      // A newer snapshot already started rendering (or finished) while
      // this one's async work (getTrackName, etc.) was in flight — drop
      // this stale result instead of overwriting the DOM with it.
      if (generation !== activationsRenderGeneration) return;

      statusList.innerHTML = '';
      statusEmpty.hidden = true;
      cards.forEach((card) => statusList.appendChild(card));
    },
    (error) => {
      statusError.textContent = `تعذر تحميل حالة التفعيل: ${error?.message || error}`;
      statusError.hidden = false;
    }
  );
}

signinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  signinError.hidden = true;

  const phone = phoneInput.value.trim();
  const password = passwordInput.value;

  signinSubmitButton.disabled = true;
  try {
    const aliasEmail = buildAliasEmail(phone);
    await signInWithEmailAndPassword(auth, aliasEmail, password);
  } catch (error) {
    showSigninError(describeSigninError(error));
  } finally {
    signinSubmitButton.disabled = false;
  }
});

signOutButton.addEventListener('click', () => signOut(auth));

// Safety net: onAuthStateChanged normally fires within milliseconds, but a
// Candidate should never be stuck staring at the loading screen forever if
// it doesn't (a stale cached script from a previous deploy that no longer
// matches this page, a flaky network, ...) — force it away after a few
// seconds and fall back to the sign-in form, which is always a safe state
// to land on regardless of what the real auth status turns out to be.
setTimeout(() => {
  if (!loadingScreen.hidden) {
    loadingScreen.hidden = true;
    signinSection.hidden = false;
  }
}, 6000);

onAuthStateChanged(auth, (user) => {
  // The branded loading screen (index.html) covers the page until Firebase
  // resolves whether a session already exists — without this, a returning
  // Candidate would see a flash of the sign-in form before being swapped to
  // their status view a moment later.
  loadingScreen.hidden = true;

  if (!user) {
    signinSection.hidden = false;
    statusSection.hidden = true;
    if (unsubscribeActivations) {
      unsubscribeActivations();
      unsubscribeActivations = null;
    }
    return;
  }

  signinSection.hidden = true;
  statusSection.hidden = false;
  watchActivations(user.uid);
});
