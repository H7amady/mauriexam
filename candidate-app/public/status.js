// Form/DOM wiring for FR-4 (candidate's own activation status view). The
// actual business logic (loading activations, classifying Pending/Active/
// expired/exhausted) lives in status-core.js so it can be imported and
// tested directly by the Node test suite without a browser/DOM — same
// split as register.js / registration-core.js.
//
// No dedicated "login page" exists yet in candidate-app (see
// deferred-work.md — a real return-visit login/password-reset flow is
// explicitly deferred to a future story). register.js already leaves a
// newly-registered candidate signed in for the rest of that browser
// session, so the common path here needs no extra sign-in step. For a
// returning visit in a fresh session, this page falls back to a minimal
// inline sign-in using the same phone-to-email-alias bridge (AD-11,
// alias.js) registration uses, rather than leaving the page unusable.

import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { onSnapshot, collection, doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { buildAliasEmail } from './alias.js';
import { classifyActivation, mapActivationDoc } from './status-core.js';

const signinSection = document.getElementById('signin-section');
const signinForm = document.getElementById('signin-form');
const signinError = document.getElementById('signin-error');
const phoneInput = document.getElementById('signin-phone');
const passwordInput = document.getElementById('signin-password');
const signinSubmitButton = signinForm.querySelector('button[type="submit"]');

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

async function renderActivation(activation) {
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

  switch (classification.state) {
    case 'pending':
      badge.className = 'badge badge-pending';
      badge.textContent = 'بانتظار التفعيل';
      detail.textContent = 'الرجاء إرسال الدفعة عبر بنكيلي وإرسال مرجع الدفع (اسم أو رقم هاتف المرسل) لتفعيل حسابك.';
      break;
    case 'active': {
      badge.className = 'badge badge-active';
      badge.textContent = 'نشط';
      const parts = [];
      if (classification.accessWindowEnd) {
        parts.push(`صالح حتى: ${formatDate(classification.accessWindowEnd)}`);
      }
      if (classification.attemptCreditsRemaining !== null && classification.attemptCreditsRemaining !== undefined) {
        parts.push(`عدد المحاولات المتبقية: ${classification.attemptCreditsRemaining}`);
      }
      detail.textContent = parts.length > 0 ? parts.join(' — ') : 'حسابك نشط لهذا المسار.';
      break;
    }
    case 'expired':
      badge.className = 'badge badge-blocked';
      badge.textContent = 'انتهت الصلاحية';
      detail.textContent = `انتهت صلاحية النافذة الزمنية للوصول بتاريخ ${formatDate(classification.accessWindowEnd)}. لا يمكنك بدء محاولة جديدة لهذا المسار.`;
      break;
    case 'exhausted':
      badge.className = 'badge badge-blocked';
      badge.textContent = 'انتهت المحاولات';
      detail.textContent = 'لقد استنفدت عدد المحاولات المتاحة لهذا المسار. لا يمكنك بدء محاولة جديدة.';
      break;
    default:
      badge.className = 'badge';
      badge.textContent = '';
  }

  card.appendChild(badge);
  card.appendChild(detail);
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

      const cards = await Promise.all(activations.map(renderActivation));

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

onAuthStateChanged(auth, (user) => {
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
