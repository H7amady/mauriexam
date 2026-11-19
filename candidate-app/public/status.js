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

import { inMemoryPersistence, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { onSnapshot, collection, doc, getDoc, getDocs, query, where, setDoc, increment } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { buildAliasEmail } from './alias.js';
import { classifyActivation, mapActivationDoc, loadCompletedAttempts } from './status-core.js';
import { validateRevisionSheet } from './revision-core.js';
import { formatPoints } from './exam-score.js';
import { attemptStorage } from './attempt-storage.js';
import { canRememberLogin } from './auth-storage.js';
import { getTrackExperience } from './track-experience.js';
import { t, resolveBilingual, applyTranslations, initLangToggle, getLang } from './i18n.js';
import { functions } from './trial-functions.js';
import { ensureCurrentCandidateSession } from './candidate-session.js';
import { installCandidateSessionGuard } from './session-guard.js';

applyTranslations();
initLangToggle(document.getElementById('signin-lang-toggle'));
initLangToggle(document.getElementById('status-lang-toggle'));

const FINAL_EXAM_TRACKS = new Set([
  'cnss-cadre-economique', 'cnss-cadre-economique-fr',
  'cnss-cadre-juridique', 'cnss-cadre-juridique-fr',
  'cnss-gestionnaire-rh', 'cnss-gestionnaire-rh-fr',
]);

const signinSection = document.getElementById('signin-section');
const signinForm = document.getElementById('signin-form');
const signinError = document.getElementById('signin-error');
const phoneInput = document.getElementById('signin-phone');
const passwordInput = document.getElementById('signin-password');
const signinSubmitButton = signinForm.querySelector('button[type="submit"]');
const sessionRetryButton = document.getElementById('session-retry-button');

const loadingScreen = document.getElementById('loading-screen');
const statusSection = document.getElementById('status-section');
const signOutButton = document.getElementById('sign-out-button');
const statusError = document.getElementById('status-error');
const statusEmpty = document.getElementById('status-empty');
const statusList = document.getElementById('status-list');
let showDisplacementNotice = new URLSearchParams(location.search).get('session') === 'displaced';
// A slow restore is not a sign-out. Keep public content readable while Auth
// decides which account owns this browser; do not clear its offline outbox.
loadingScreen.hidden = false;
signinSection.hidden = true;
const persistenceNotice = document.getElementById('persistence-notice') ?? document.createElement('p');
persistenceNotice.id = 'persistence-notice';
persistenceNotice.setAttribute('role', 'status');
persistenceNotice.hidden = true;
if (!persistenceNotice.isConnected) signinSection.before(persistenceNotice);
const durableAuthStorage = canRememberLogin();
void durableAuthStorage.then(available => {
  if (!available) {
    persistenceNotice.textContent = t('status.persistenceNotice');
    persistenceNotice.hidden = false;
  }
});

let unsubscribeActivations = null;
let sessionSetup = null;
let sessionSetupUid = null;
let passwordSignInPending = false;
const statusSessionGuard = installCandidateSessionGuard({ auth, functions });
const trackInfoCache = new Map();
const revisionSheetCache = new Map();

/**
 * ورقات المراجعة (spec-track-revision-sheets.md): checks whether a Track has
 * a valid, published revision sheet worth linking to — cached per trackId
 * for the lifetime of this page load, same reasoning as getTrackInfo (this
 * runs once per active-ish card render, not once per re-render). A denied
 * read (no active/non-expired activation — shouldn't happen here since this
 * is only ever called for a card already in that state, but firestore.rules
 * is the actual source of truth, not this page's own state machine) or any
 * other failure fails closed to "no sheet," matching the spec's own "no
 * unusable revision action appears" requirement — never show a link that
 * would just dead-end.
 */
async function hasRevisionSheet(trackId) {
  if (revisionSheetCache.has(trackId)) return revisionSheetCache.get(trackId);
  let exists = false;
  try {
    const snap = await getDoc(doc(db, 'trackRevisionSheets', trackId));
    exists = snap.exists() && validateRevisionSheet(snap.data()) !== null;
  } catch {
    exists = false;
  }
  revisionSheetCache.set(trackId, exists);
  return exists;
}

// Bumped on every snapshot fired by watchActivations' onSnapshot listener.
// The async render work below (getTrackInfo + renderActivation, per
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
      return t('status.signinError.badCredentials');
    default:
      if (error?.message === 'invalid-phone') {
        return t('status.signinError.invalidPhone');
      }
      return t('status.signinError.generic');
  }
}

async function ensureUserSession(user, forceClaim = false) {
  if (!user || user.isAnonymous) return;
  if (sessionSetup && sessionSetupUid === user.uid) return sessionSetup;
  sessionSetupUid = user.uid;
  sessionSetup = ensureCurrentCandidateSession({ auth, functions, forceClaim });
  try {
    await sessionSetup;
  } finally {
    if (sessionSetupUid === user.uid) {
      sessionSetup = null;
      sessionSetupUid = null;
    }
  }
}

/**
 * Fetches (and caches) a Track's own display name plus its `categoryQuotas`
 * map — one read serving both, since a candidate viewing their status card
 * needs the name regardless and the chapter breakdown is cheap to carry
 * alongside it rather than a second getDoc. Falls back to the raw trackId
 * (name) / empty chapter list (quotas) on any read failure, matching the
 * previous getTrackName's fail-open behavior — a broken chapter list must
 * never block the card's actual purpose (starting/resuming the exam).
 */
async function getTrackInfo(trackId) {
  if (trackInfoCache.has(trackId)) return trackInfoCache.get(trackId);
  let info;
  try {
    const trackSnap = await getDoc(doc(db, 'tracks', trackId));
    const data = trackSnap.exists() ? trackSnap.data() : null;
    info = {
      name: resolveBilingual(data?.name) || trackId,
      chapters: mapCategoryQuotasToChapters(data?.categoryQuotas),
      productType: data?.productType || 'exam-simulation',
    };
  } catch {
    info = { name: trackId, chapters: [], productType: 'exam-simulation' };
  }
  trackInfoCache.set(trackId, info);
  return info;
}

/**
 * `categoryQuotas` (Record<chapterName, quota>) -> a display-ready array
 * sorted by quota descending (heaviest-weighted chapter first — the same
 * ordering signal the operator uses when reasoning about a Track's own
 * relevance weighting, e.g. مراقب خزينة's 20/13/10/8/5/4). Every live
 * Track has ≤6 chapters after this project's consolidation pass, so no
 * truncation/pagination is needed here.
 */
function mapCategoryQuotasToChapters(categoryQuotas) {
  if (!categoryQuotas || typeof categoryQuotas !== 'object') return [];
  return Object.entries(categoryQuotas)
    .map(([name, quota]) => ({ name, quota: Number(quota) || 0 }))
    .filter((chapter) => chapter.quota > 0)
    .sort((a, b) => b.quota - a.quota);
}

/**
 * Renders the "محاور الامتحان" chapter list so a candidate can see what the
 * exam actually covers before deciding to start — same spirit as the
 * attempt-history section: purely informational, shown regardless of the
 * card's activation state. Deliberately names-only (no per-chapter question
 * count, no total) — operator's call: showing the weighting/size gives away
 * too much and flattens curiosity; the chapter names alone are the hook.
 * `mapCategoryQuotasToChapters`'s quota sort still decides *ordering*
 * (heaviest-weighted chapter first), it's just never displayed as a number.
 * Renders nothing when the Track has no configured chapters yet, to keep an
 * unconfigured/legacy Track's card exactly as simple as before this feature
 * existed.
 */
function renderChapters(chapters) {
  if (!chapters || chapters.length === 0) return null;

  const section = document.createElement('div');
  section.className = 'exam-chapters';

  const heading = document.createElement('h3');
  heading.textContent = t('status.chaptersHeading');
  section.appendChild(heading);

  const list = document.createElement('ul');
  list.className = 'exam-chapters-list';
  chapters.forEach((chapter) => {
    const item = document.createElement('li');
    item.textContent = chapter.name;
    list.appendChild(item);
  });
  section.appendChild(list);

  return section;
}

function formatDate(dateValue) {
  if (!(dateValue instanceof Date)) return '';
  return dateValue.toLocaleDateString(getLang() === 'fr' ? 'fr' : 'ar');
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
  heading.textContent = t('status.historyHeading');
  section.appendChild(heading);

  attempts.forEach((attempt) => {
    const row = document.createElement('a');
    row.className = 'attempt-row';
    row.href = `./results.html?attempt=${encodeURIComponent(attempt.attemptId)}`;

    const dateEl = document.createElement('span');
    const submittedDate = typeof attempt.submittedAt?.toDate === 'function' ? attempt.submittedAt.toDate() : null;
    const dateText = submittedDate ? formatDate(submittedDate) : '';
    // Label a مراجعة خاصة (chapter-review) attempt distinctly from a real
    // exam attempt in this shared history list — otherwise a candidate
    // couldn't tell a full mock exam apart from a 10-question chapter drill
    // just by its score/date.
    dateEl.textContent = attempt.isChapterReview
      ? t('status.chapterReviewLabel', { category: attempt.category, date: dateText })
      : attempt.attemptKind === 'final_exam'
        ? t('status.finalExamHistoryLabel', { date: dateText })
        : dateText;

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
  const classification = classifyActivation(activation);

  // A track the admin suspended (activation.status === 'inactive') is
  // dropped from the dashboard entirely (operator request, 2026-09-20) —
  // previously this rendered a "الحساب موقوف" card, but a suspended track
  // isn't something the candidate needs to see or act on, so it should look
  // exactly like a track they were never activated on (no card at all,
  // falls back to the empty state if it was their only one). No Track-info
  // fetch needed either, since nothing is rendered.
  if (classification.state === 'inactive') return null;

  const trackInfo = await getTrackInfo(activation.trackId);
  const experience = getTrackExperience(trackInfo);

  const card = document.createElement('article');
  card.className = 'status-card';

  // The title itself is the card's primary action button when one exists
  // (in_progress/active both resolve to the same exam.html?track=... URL —
  // exam-core.js's startOrResumeAttempt decides resume-vs-start
  // automatically) — operator's call: a candidate shouldn't have to look
  // past the whole chapters section to find the one thing to tap. Stays
  // plain, non-interactive text for a blocked state (pending/expired/
  // exhausted): linking there would only dead-end the candidate on
  // exam.html's own assertActivationCanStartAttempt rejection, which is
  // worse than no link at all.
  const canStart = classification.state === 'in_progress' || classification.state === 'active';
  const title = document.createElement(canStart ? 'a' : 'h2');
  title.className = canStart ? 'status-card-title-button' : '';
  title.textContent = trackInfo.name;
  if (canStart) title.href = `./exam.html?track=${encodeURIComponent(activation.trackId)}`;
  card.appendChild(title);

  if (experience.badgeKey) {
    const typeBadge = document.createElement('span');
    typeBadge.className = 'badge';
    typeBadge.textContent = t(experience.badgeKey);
    card.appendChild(typeBadge);
  }

  const badge = document.createElement('span');
  const detail = document.createElement('p');
  detail.className = 'detail';

  // The 'active' case deliberately shows no "نشط" badge/status line
  // (review feedback: redundant once there's an actual action to take) —
  // a candidate who can act doesn't need to be told they can before being
  // shown the button that lets them; the badge is kept for every other
  // state, where it's the only information the candidate gets (there's no
  // action to offer instead).
  // مراجعة خاصة (chapter-focused free practice, 2026-09-14) only needs the
  // activation itself to be usable (not expired) — it never checks or
  // consumes attemptCreditsRemaining, so it's offered for 'exhausted' too,
  // unlike the real "ابدأ/متابعة الامتحان" action above. Not offered for
  // 'expired' (the window itself is over), 'pending', or 'inactive' (the
  // admin turned it off) — review.js would just hit the same
  // firestore.rules rejection a real attempt would in any of those cases.
  let showReviewLink = false;
  switch (classification.state) {
    case 'in_progress':
      // Takes priority over every other card body (classifyActivation
      // guarantees this state whenever inProgressAttemptId is set,
      // regardless of window/credits) — a candidate who left an Attempt
      // unfinished must always see a way back into it, never a blocked
      // "exhausted"/"expired" message with no link, and never plain "ابدأ
      // الامتحان" as if nothing had started yet (same
      // exam.html?track=... URL either way — exam.js's startOrResumeAttempt
      // resumes the existing Attempt automatically — this is purely about
      // the candidate seeing correctly what state they're in).
      detail.textContent = t('status.inProgressDetail');
      card.appendChild(detail);
      {
        const resumeLink = document.createElement('a');
        resumeLink.className = 'start-button';
        resumeLink.href = `./exam.html?track=${encodeURIComponent(activation.trackId)}`;
        resumeLink.textContent = t('status.resumeExam');
        card.appendChild(resumeLink);
      }
      showReviewLink = true;
      break;
    case 'pending':
      // Defensive only: every account is admin-created already-Active
      // (spec-1-1-1-3, AD-13) — no code path in this product ever creates a
      // 'pending' activation any more, so a Candidate should never actually
      // see this. If it's ever reached regardless, point them at the
      // operator rather than showing retired payment-reference-submission
      // copy (FR-2 is retired).
      badge.className = 'badge badge-pending';
      badge.textContent = t('status.pendingBadge');
      detail.textContent = t('status.pendingDetail');
      card.appendChild(badge);
      card.appendChild(detail);
      break;
    case 'active': {
      const parts = [];
      if (classification.accessWindowEnd) {
        parts.push(t('status.validUntil', { date: formatDate(classification.accessWindowEnd) }));
      }
      if (classification.attemptCreditsRemaining !== null && classification.attemptCreditsRemaining !== undefined) {
        parts.push(t('status.creditsRemaining', { count: classification.attemptCreditsRemaining }));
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
      startLink.textContent = t(experience.startKey);
      card.appendChild(startLink);
      showReviewLink = true;
      break;
    }
    case 'expired':
      badge.className = 'badge badge-blocked';
      badge.textContent = t('status.expiredBadge');
      detail.textContent = t('status.expiredDetail', { date: formatDate(classification.accessWindowEnd) });
      card.appendChild(badge);
      card.appendChild(detail);
      break;
    case 'exhausted':
      badge.className = 'badge badge-blocked';
      badge.textContent = t('status.exhaustedBadge');
      detail.textContent = t('status.exhaustedDetail');
      card.appendChild(badge);
      card.appendChild(detail);
      showReviewLink = true;
      break;
    default:
      badge.className = 'badge';
      badge.textContent = '';
      card.appendChild(badge);
      card.appendChild(detail);
  }

  if (showReviewLink) {
    if (FINAL_EXAM_TRACKS.has(activation.trackId)) {
      const finalLink = document.createElement('a');
      finalLink.className = 'start-button final-exam-button';
      finalLink.href = `./exam.html?track=${encodeURIComponent(activation.trackId)}&mode=final`;
      finalLink.textContent = t('status.finalExam');
      card.appendChild(finalLink);
    }

    // Side-by-side, not stacked full-width (review feedback, 2026-09-20:
    // the dashboard read as crowded once a second secondary action existed
    // alongside the primary "ابدأ/متابعة الامتحان" button) — both are
    // secondary, equally-weighted actions, so one compact row keeps them
    // out of the primary action's way instead of pushing it down twice.
    const secondaryActions = document.createElement('div');
    secondaryActions.className = 'secondary-actions';

    const reviewLink = document.createElement('a');
    reviewLink.className = 'review-link';
    reviewLink.href = `./review.html?track=${encodeURIComponent(activation.trackId)}`;
    reviewLink.textContent = t(experience.reviewKey);
    secondaryActions.appendChild(reviewLink);

    // Same activation states as مراجعة خاصة — this is exactly the state
    // firestore.rules' isActiveNonExpiredActivation gate on
    // trackRevisionSheets/{trackId} requires, so a card outside these states
    // would only ever see the read denied anyway; checking existence only
    // here avoids a wasted read that could never succeed.
    if (await hasRevisionSheet(activation.trackId)) {
      const revisionLink = document.createElement('a');
      revisionLink.className = 'review-link';
      revisionLink.href = `./revision.html?track=${encodeURIComponent(activation.trackId)}`;
      revisionLink.textContent = t(experience.revisionKey);
      secondaryActions.appendChild(revisionLink);
    }

    card.appendChild(secondaryActions);
  }

  // Chapters + attempt history: both purely informational, neither needed to
  // decide "what do I tap next" — folded into one closed-by-default
  // disclosure (review feedback, 2026-09-20: "crowded and messy" once every
  // active track's card carried chapters, a status line, two buttons, *and*
  // a growing attempt-history list all visible at once). A native
  // <details>/<summary> needs no extra JS and stays keyboard/screen-reader
  // accessible for free. Omitted entirely when neither section has anything
  // to show, matching both sections' own prior "render nothing" behavior.
  const chaptersSection = renderChapters(trackInfo.chapters);
  const historySection = await renderAttemptHistory(uid, activation.trackId);
  if (chaptersSection || historySection) {
    const details = document.createElement('details');
    details.className = 'track-details';
    const summary = document.createElement('summary');
    summary.textContent = t('status.trackDetails');
    details.appendChild(summary);
    if (chaptersSection) details.appendChild(chaptersSection);
    if (historySection) details.appendChild(historySection);
    card.appendChild(details);
  }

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

      // renderActivation returns null for a suspended (inactive) activation
      // — filtered out here so a candidate whose only Track was suspended
      // sees the same empty state as one who was never activated at all,
      // rather than an empty list with no explanation.
      const cards = (await Promise.all(activations.map((activation) => renderActivation(activation, uid)))).filter(Boolean);

      // A newer snapshot already started rendering (or finished) while
      // this one's async work (getTrackInfo, etc.) was in flight — drop
      // this stale result instead of overwriting the DOM with it.
      if (generation !== activationsRenderGeneration) return;

      if (cards.length === 0) {
        statusList.innerHTML = '';
        statusEmpty.hidden = false;
        return;
      }

      statusList.innerHTML = '';
      statusEmpty.hidden = true;
      cards.forEach((card) => statusList.appendChild(card));
    },
    () => {
      void statusSessionGuard.checkNow().then((state) => {
        if (state === 'displaced') return;
        statusError.textContent = t('status.loadActivationFailedPrefix');
        statusError.hidden = false;
      });
    }
  );
}

signinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!navigator.onLine) { showSigninError(t('status.mustBeOnline')); return; }
  signinError.hidden = true;

  const phone = phoneInput.value.trim();
  const password = passwordInput.value;

  if (auth.currentUser) {
    const stored = await attemptStorage.list(auth.currentUser.uid).catch(() => []);
    if (stored.some(s => s.dirty || s.pending) && !confirm(t('status.confirmSwitchAccount'))) return;
  }

  signinSubmitButton.disabled = true;
  passwordSignInPending = true;
  try {
    const aliasEmail = buildAliasEmail(phone);
    await auth.authStateReady();
    if (!await durableAuthStorage) await setPersistence(auth, inMemoryPersistence);
    const credential = await signInWithEmailAndPassword(auth, aliasEmail, password);
    await ensureUserSession(credential.user, true);
    passwordInput.value = '';
  } catch (error) {
    showSigninError(describeSigninError(error));
  } finally {
    passwordSignInPending = false;
    signinSubmitButton.disabled = false;
  }
});

signOutButton.addEventListener('click', async () => {
  let pending = [];
  try { pending = (await attemptStorage.list(auth.currentUser?.uid)).filter(s => s.dirty || s.pending); } catch {}
  if (pending.length && !confirm(t('status.confirmSignOut'))) return;
  await attemptStorage.clear().catch(() => {});
  await signOut(auth);
});

const trialDomainSelect = document.getElementById('trial-domain-select');
const trialDetail = document.getElementById('trial-detail');
const sampleBudgetHintEl = document.getElementById('sample-budget-hint');

// Same key/cap sample.js itself enforces (spec-candidate-sample-mvp.md) —
// duplicated per this project's own small-helper-duplication convention
// (AD-7) rather than a cross-file import, since these are two independent
// pages. Purely a status-line here; sample.js is the actual enforcement.
const MAX_SAMPLES = 3;

function renderSampleBudgetHint() {
  let used = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('mauriexam-samples-used'));
    if (Array.isArray(parsed)) used = parsed;
  } catch {
    // No hint shown on a storage failure — never worth blocking over.
  }
  if (used.length === 0) {
    sampleBudgetHintEl.hidden = true;
    return;
  }
  sampleBudgetHintEl.hidden = false;
  sampleBudgetHintEl.textContent = used.length >= MAX_SAMPLES
    ? t('status.sampleBudgetExhausted', { max: MAX_SAMPLES })
    : t('status.sampleBudgetUsed', { used: used.length, max: MAX_SAMPLES });
}

renderSampleBudgetHint();

/**
 * Builds one track's chapters + trial-button(s) card — the same detail
 * every eligible track used to render unconditionally in the old flat
 * list. Extracted so it can instead be built on demand, only for whichever
 * domain the candidate just picked from trial-domain-list.
 *
 * When the Track has a curated sample (`sampleQuestionIds` — an admin
 * script hand-flags 3 per Track, spec-candidate-sample-mvp.md), the sample
 * is the primary CTA: a much lower-commitment "just 3 questions, no
 * account" taste that a visitor can repeat across a few specialties before
 * committing to the full single-Track trial. A Track with no sample yet
 * (not re-run through that script) falls back to exactly the old
 * trial-only behavior, unchanged.
 */
function buildTrialDetailCard(trackId, track, name) {
  const card = document.createElement('div');
  card.className = 'trial-track-card';
  const hasSample = Array.isArray(track.sampleQuestionIds) && track.sampleQuestionIds.length > 0;

  // Same title-button treatment as an activation card (status-card-
  // title-button) — a trial/sample track is always startable by
  // construction (it only appears here because it already passed the
  // eligibility check in populateTrialPicker), so unlike the activation
  // card this one is never the plain-text fallback.
  const titleButton = document.createElement('a');
  titleButton.className = 'status-card-title-button';
  titleButton.href = hasSample
    ? `./sample.html?track=${encodeURIComponent(trackId)}`
    : `./trial.html?track=${encodeURIComponent(trackId)}`;
  titleButton.textContent = name;
  card.appendChild(titleButton);

  const chaptersSection = renderChapters(mapCategoryQuotasToChapters(track.categoryQuotas));
  if (chaptersSection) card.appendChild(chaptersSection);

  if (hasSample) {
    const sampleLink = document.createElement('a');
    sampleLink.className = 'trial-track-button';
    sampleLink.href = `./sample.html?track=${encodeURIComponent(trackId)}`;
    sampleLink.textContent = t('status.sampleLinkLabel', { name });
    card.appendChild(sampleLink);

    const fullTrialLink = document.createElement('a');
    fullTrialLink.className = 'review-link';
    fullTrialLink.style.display = 'block';
    fullTrialLink.style.marginTop = '0.5rem';
    fullTrialLink.href = `./trial.html?track=${encodeURIComponent(trackId)}`;
    fullTrialLink.textContent = t('status.fullTrialLinkLabel');
    card.appendChild(fullTrialLink);
  } else {
    const link = document.createElement('a');
    link.className = 'trial-track-button';
    link.href = `./trial.html?track=${encodeURIComponent(trackId)}`;
    link.textContent = t('status.trialLinkLabel', { name });
    card.appendChild(link);
  }

  return card;
}

const TRIAL_CACHE_KEY = 'mauriexam-trial-tracks-cache';

/** Same fail-open convention as every other localStorage use in this file
 * (recordVisit, i18n's lang preference) — a cache miss/failure just means
 * the select stays on its "loading" placeholder until the live fetch below
 * resolves, never a broken page. */
function readTrialCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TRIAL_CACHE_KEY));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeTrialCache(entries) {
  try {
    localStorage.setItem(TRIAL_CACHE_KEY, JSON.stringify(entries));
  } catch {
    // Best-effort only — a candidate just sees the live fetch every time instead.
  }
}

// Trial-eligible means a real, full-size question bank (60, matching every
// real filière so far) — not a smaller reference/test seed like water-
// engineer's 16-question fixture (see CLAUDE.md) — and not explicitly
// opted out via trialEnabled=false. This mirrors functions/index.js's own
// check, which is the actual enforcement point; this is only the UI-side
// filter for which options to show.
function isTrialEligible(track) {
  return track?.questionCount >= 60 && track?.trialEnabled !== false;
}

/**
 * (Re)renders the dropdown from an already-filtered `{id, track}[]` list —
 * shared by the instant cache-based render and the live Firestore render
 * that follows it, so both produce identical markup/behavior.
 */
function renderTrialOptions(entries) {
  if (entries.length === 0) {
    trialDomainSelect.innerHTML = `<option value="" selected disabled>${t('status.trialNoneAvailable')}</option>`;
    trialDomainSelect.disabled = true;
    return;
  }
  trialDomainSelect.innerHTML = `<option value="" selected disabled>${t('status.trialPlaceholder')}</option>`;
  trialDomainSelect.disabled = false;
  const tracksById = new Map();
  entries.forEach(({ id, track }) => {
    const name = resolveBilingual(track?.name) || id;
    tracksById.set(id, { track, name });
    const option = document.createElement('option');
    option.value = id;
    option.textContent = name;
    trialDomainSelect.appendChild(option);
  });
  // Assignment, not addEventListener: populateTrialPicker can render this
  // select more than once (cache render, then the live render right after;
  // also re-invoked on the 'online' event) — an accumulating listener would
  // otherwise rebuild trialDetail once per past render on every later click.
  trialDomainSelect.onchange = () => {
    const entry = tracksById.get(trialDomainSelect.value);
    trialDetail.innerHTML = '';
    if (!entry) return;
    trialDetail.appendChild(buildTrialDetailCard(trialDomainSelect.value, entry.track, entry.name));
  };
}

/**
 * Populates the sign-in screen's free-trial hero card with a dropdown of
 * domain names, with the chosen track's chapters + trial button appearing
 * below it once picked. Went through two earlier shapes: every eligible
 * track's full detail card stacked up front (turned into a long, messy
 * pre-signin page once several tracks became trial-eligible at once —
 * operator feedback), then a tap-to-expand button list (operator feedback:
 * revealed content could land far below a button near the top of a long
 * list) — this native <select> is the simplest version of "pick one, see
 * its detail," with no per-item scroll-position concern since the browser's
 * own dropdown handles that.
 *
 * The hero card itself (index.html) is never gated on this function at
 * all — it's static markup, visible the instant #signin-section is,
 * because a first-time visitor has no account to log into and this is
 * their actual front door (operator feedback, 2026-09-27). Only the
 * *select's options* wait on data: instantly from a cached copy of the
 * last successful fetch if one exists (localStorage, best-effort, same
 * fail-open convention as every other cache in this app), then silently
 * refreshed from a live read right after so the list can never drift stale
 * for long. `tracks` is public-read (no sign-in required — see
 * firestore.rules), so this runs unconditionally, not inside
 * onAuthStateChanged; the container itself is inert while #signin-section
 * is hidden (an already-signed-in Candidate never sees it).
 * functions/index.js's startTrial re-validates that trackId is a real,
 * published Track itself before drawing anything, so this list is purely a
 * UI convenience, not a trust boundary.
 */
async function populateTrialPicker() {
  const cached = readTrialCache();
  if (cached) renderTrialOptions(cached.filter(({ track }) => isTrialEligible(track)));

  try {
    const snapshot = await getDocs(query(collection(db, 'tracks'), where('published', '==', true)));
    const entries = snapshot.docs.map((trackDoc) => ({ id: trackDoc.id, track: trackDoc.data() }));
    // A weak/offline connection (verified live, 2026-09-27: Firestore's own
    // getDocs() doesn't reject when it can't reach the backend — it quietly
    // resolves from local cache instead, empty on a device with nothing
    // cached yet) must never blank out — or poison the cache behind — an
    // already-populated render. Checked on the raw snapshot, not the
    // eligible-only list: zero documents at all is the actual offline
    // signal; zero *eligible* ones from a real, non-empty snapshot is a
    // legitimate data state (every published Track opted out of trials)
    // and should still take effect.
    if (entries.length === 0 && cached) return;
    writeTrialCache(entries);
    const eligible = entries.filter(({ track }) => isTrialEligible(track));
    // Skip re-rendering when the live list is identical to what's already
    // shown (the common case) — avoids resetting a candidate's in-progress
    // dropdown selection out from under them for no actual change.
    const sameAsCached = cached
      && cached.filter(({ track }) => isTrialEligible(track)).map(({ id }) => id).join(',')
        === eligible.map(({ id }) => id).join(',');
    if (!sameAsCached) renderTrialOptions(eligible);
  } catch (error) {
    // Never block the sign-in form over this — the trial picker is a bonus
    // entry point, not the page's primary purpose. Fall back to whatever
    // the cache already rendered (or the "loading" placeholder, if there
    // was no cache) rather than leaving a broken empty select.
    console.error('populateTrialPicker failed', error);
  }
}

populateTrialPicker();

/**
 * A deliberately minimal, best-effort page-visit counter for the admin
 * dashboard (operator request, 2026-09-21) — fire-and-forget, on this page's
 * load (candidate-app's one and only entry point). Never awaited by
 * anything else and never surfaces a failure to the Candidate: this is a
 * vanity metric, not a feature this page's own function depends on.
 * `{ merge: true }` + `increment(1)` creates today's counter doc with
 * count=1 the first time it's written and atomically increments it every
 * time after, whether or not this visitor ever signs in — firestore.rules'
 * `analytics/{docId}` rule allows this specific write unauthenticated.
 *
 * Deduped to once per browser per UTC day via localStorage (2026-09-21 fix:
 * the operator's own repeated testing/QA reloads were counting identically
 * to a distinct new visitor every single time, which isn't what "visits"
 * should mean here — the same complaint applies equally to any real
 * candidate who just reloads or reopens the page several times in a day).
 * This turns the metric into "distinct browsers seen today" rather than
 * "raw page loads," which is both a better definition of "visits" and
 * directly fixes the inflated-by-your-own-testing problem. A private
 * window or a cleared/blocked localStorage just falls back to recording
 * every load again (fails open, same as every other localStorage use in
 * this app) — never blocks the page over this either way.
 */
function recordVisit() {
  const today = new Date().toISOString().slice(0, 10);
  const key = 'mauriexam-last-visit-recorded';
  try {
    if (localStorage.getItem(key) === today) return;
    localStorage.setItem(key, today);
  } catch {
    // Storage unavailable — fail open (record this load) rather than block.
  }
  setDoc(doc(db, 'analytics', today), { count: increment(1) }, { merge: true }).catch(() => {});
}
recordVisit();

// Explain a slow session restore without exposing sign-in before Auth resolves.
// Public information remains readable while this inline status is visible.
// A plain text instruction to "reload the page" is easy to miss/ignore on a
// phone (operator feedback, 2026-09-12: "stuck loading screen" / "confusing"
// on weak connections) — an actual button is a clearer, more actionable way
// out than asking the Candidate to find the browser's own reload control.
setTimeout(() => {
  if (!loadingScreen.hidden && !document.getElementById('loading-recovery')) {
    const hint = document.createElement('p');
    hint.id = 'loading-recovery';
    hint.textContent = t('status.slowSessionCheck');
    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.textContent = t('common.reload');
    retryButton.addEventListener('click', () => location.reload());
    loadingScreen.append(hint, retryButton);
  }
}, 6000);

async function refreshStatus(user) {
  const generation = ++activationsRenderGeneration;
  statusList.replaceChildren(); trackInfoCache.clear();
  if (unsubscribeActivations) { unsubscribeActivations(); unsubscribeActivations = null; }
  await attemptStorage.setOwner(user?.uid || null).catch(() => {});
  if (auth.currentUser?.uid !== user?.uid || generation !== activationsRenderGeneration) return;
  // The branded loading screen (index.html) covers the page until Firebase
  // resolves whether a session already exists — without this, a returning
  // Candidate would see a flash of the sign-in form before being swapped to
  // their status view a moment later.
  loadingScreen.hidden = true;
  phoneInput.disabled = false;
  passwordInput.disabled = false;
  signinSubmitButton.disabled = false;

  // A visitor who left an in-progress free trial (trial.js only signs out
  // once the trial locks, not on every navigation away) still has a live
  // anonymous session here. onAuthStateChanged can't tell that apart from a
  // real candidate, so without this check they'd land on the empty status
  // view (no activations, since a trial isn't one) with no visible way back
  // into either the trial or a real sign-in — the exact "stuck after leaving
  // the trial" complaint this was added to fix. Sign them out and fall
  // through to the sign-in form, which is always the right place for an
  // anonymous visitor to land.
  if (user?.isAnonymous) {
    signinSection.hidden = false;
    statusSection.hidden = true;
    // Keep the trial owner so an offline pending submission remains recoverable.
    const stored = await attemptStorage.list(user.uid).catch(() => []);
    if (generation !== activationsRenderGeneration) return;
    signinSection.querySelectorAll('.trial-resume-link').forEach(link => link.remove());
    for (const s of stored.filter(s => s.data.status === 'in_progress')) {
      const link = document.createElement('a'); link.href = `./trial.html?track=${encodeURIComponent(s.trackId)}`;
      link.className = 'trial-resume-link';
      link.textContent = t('status.continueTrial'); signinSection.appendChild(link);
    }
    return;
  }

  if (!user) {
    signinSection.hidden = false;
    statusSection.hidden = true;
    if (showDisplacementNotice) {
      showSigninError(t('status.sessionDisplaced'));
      showDisplacementNotice = false;
      const clean = new URL(location.href);
      clean.searchParams.delete('session');
      history.replaceState(null, '', clean);
    }
    if (unsubscribeActivations) {
      unsubscribeActivations();
      unsubscribeActivations = null;
    }
    return;
  }

  signinSection.hidden = true;
  statusSection.hidden = false;
  if (!navigator.onLine) {
    statusError.textContent = t('status.offlineCannotStart');
    statusError.hidden = false;
    const stored = await attemptStorage.list(user.uid).catch(() => []);
    if (auth.currentUser?.uid !== user.uid || generation !== activationsRenderGeneration) return;
    for (const s of stored) {
      const link = document.createElement('a');
      link.href = s.data.status === 'completed' ? `./results.html?attempt=${encodeURIComponent(s.attemptId)}` : `./exam.html?track=${encodeURIComponent(s.trackId)}`;
      link.textContent = s.trackId; statusList.appendChild(link);
    }
    return;
  }
  watchActivations(user.uid);
}
async function refreshStatusAfterSession(user) {
  try {
    await ensureUserSession(user, passwordSignInPending);
    // Auth callbacks can finish out of order (for example, the initial null
    // callback may resolve after a password login). Never let an obsolete
    // callback render a newer account before its secure session is ready.
    if ((auth.currentUser?.uid ?? null) !== (user?.uid ?? null)) return;
    sessionRetryButton.hidden = true;
    await refreshStatus(auth.currentUser);
  } catch (error) {
    if (error?.message === 'candidate-session-displaced') {
      await signOut(auth).catch(() => {});
      location.href = './index.html?session=displaced';
      return;
    }
    loadingScreen.hidden = true;
    signinSection.hidden = false;
    statusSection.hidden = true;
    phoneInput.disabled = false;
    passwordInput.disabled = false;
    signinSubmitButton.disabled = false;
    showSigninError(t('status.sessionSetupError'));
    sessionRetryButton.hidden = false;
  }
}
sessionRetryButton.addEventListener('click', () => {
  sessionRetryButton.disabled = true;
  void refreshStatusAfterSession(auth.currentUser).finally(() => { sessionRetryButton.disabled = false; });
});
onAuthStateChanged(auth, user => { void refreshStatusAfterSession(user); });
window.addEventListener('online', () => {
  void refreshStatusAfterSession(auth.currentUser);
  void populateTrialPicker();
});
