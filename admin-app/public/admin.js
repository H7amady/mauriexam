// Form/DOM wiring for FR-1 (Create Candidate) and FR-3 (top-up an existing
// Candidate's access). The actual business logic (Auth account creation,
// Firestore writes, Track loading, phone lookup) lives in admin-core.js so
// it can be imported and tested directly by the Node test suite without a
// browser/DOM — same split as candidate-app's status.js / status-core.js.

import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, db, functions } from './firebase-config.js';
import {
  loadTracks,
  createCandidateAccountSafely,
  findCandidateByPhone,
  activateCandidate,
  setActivationStatus,
  createActivationForCandidate,
  loadCandidateActivations,
  loadCandidateAttemptHistory,
  computeIncrementedCredits,
  loadActivationsForTrack,
  attachCandidatePhones,
  setTrackPublished,
  loadVisitStats,
  countActiveCandidates,
  buildCandidateTrackRows,
  candidateSessionSummary,
  forceCandidateSessionReset,
  loadExamLeaderboard,
} from './admin-core.js';
import {
  buildLeaderboardRequest,
  currentMonthInMauritania,
  formatLeaderboardMessage,
  todayInMauritania,
} from './exam-leaderboard-core.js';

// Trims a score to at most 2 decimals without trailing zeros — same
// one-line formatting as candidate-app/public/exam-score.js's
// `formatPoints`, duplicated rather than cross-app imported (AD-7: separate
// deployable units; admin-core.js's own header comment documents this same
// small-intentional-duplicate choice for loadCandidateActivations).
function formatPoints(value) {
  return Number(value.toFixed(2)).toString();
}

const loginSection = document.getElementById('login-section');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const loginEmailInput = document.getElementById('login-email');
const loginPasswordInput = document.getElementById('login-password');
const loginSubmitButton = loginForm.querySelector('button[type="submit"]');

// Bumped on every auth state transition (sign-in, sign-out, or a
// still-in-flight session being superseded by a new one). Async work below
// captures the generation active when it started and checks it hasn't moved
// on before writing to the DOM, so a slow query that resolves after the
// admin has already signed out can't repopulate the (now-hidden) admin
// section.
let sessionGeneration = 0;

const adminSection = document.getElementById('admin-section');
const adminEmailLabel = document.getElementById('admin-email');
const signOutButton = document.getElementById('sign-out-button');

// -- Analytics dashboard (visits, active students) ----------------------

const analyticsError = document.getElementById('analytics-error');
const analyticsVisitsToday = document.getElementById('analytics-visits-today');
const analyticsVisitsTotal = document.getElementById('analytics-visits-total');
const analyticsActiveStudents = document.getElementById('analytics-active-students');

// -- Track activate/deactivate -------------------------------------------

const tracksManagementError = document.getElementById('tracks-management-error');
const tracksManagementTableBody = document.querySelector('#tracks-management-table tbody');

// -- Create Candidate (FR-1) --------------------------------------------

const createForm = document.getElementById('create-candidate-form');
const createPhoneInput = document.getElementById('create-phone');
const createTrackSelect = document.getElementById('create-track');
const createWindowInput = document.getElementById('create-access-window');
const createCreditsInput = document.getElementById('create-attempt-credits');
const createSubmitButton = createForm.querySelector('button[type="submit"]');
const createError = document.getElementById('create-error');
const createResult = document.getElementById('create-result');
const createResultTrack = document.getElementById('create-result-track');
const createResultPhone = document.getElementById('create-result-phone');
const createResultPassword = document.getElementById('create-result-password');

// -- Top Up Existing Candidate (FR-3) ------------------------------------

const lookupForm = document.getElementById('lookup-form');
const lookupPhoneInput = document.getElementById('lookup-phone');
const lookupSubmitButton = lookupForm.querySelector('button[type="submit"]');
const lookupError = document.getElementById('lookup-error');
const topupSection = document.getElementById('topup-section');
const topupCandidateLabel = document.getElementById('topup-candidate-label');
const topupForm = document.getElementById('topup-form');
const topupTrackSelect = document.getElementById('topup-track');
const topupCurrentStatus = document.getElementById('topup-current-status');
const topupToggleStatusButton = document.getElementById('topup-toggle-status-button');
const topupWindowInput = document.getElementById('topup-access-window');
const topupCreditsInput = document.getElementById('topup-attempt-credits');
const topupSubmitButton = topupForm.querySelector('button[type="submit"]');
const topupError = document.getElementById('topup-error');
const topupSuccess = document.getElementById('topup-success');
const historySection = document.getElementById('candidate-history-section');
const historyList = document.getElementById('candidate-history-list');
const historyEmpty = document.getElementById('candidate-history-empty');
const candidateProfileEmpty = document.getElementById('candidate-profile-empty');
const candidateProfileTable = document.getElementById('candidate-profile-table');
const candidateProfileTableBody = candidateProfileTable.querySelector('tbody');
const candidateSessionSummaryEl = document.getElementById('candidate-session-summary');
const candidateSessionResetButton = document.getElementById('candidate-session-reset');
const candidateSessionResult = document.getElementById('candidate-session-result');

let foundCandidateUid = null;
let foundCandidateProfile = null;
// trackId -> display name, populated once by renderTrackSelects and reused
// here so rendering a candidate's history never needs its own extra
// getDocs('tracks') round trip. Falls back to the raw trackId if a Track
// was deleted after an Attempt against it was taken.
let trackNamesById = new Map();
// Keyed by trackId -> that Track's current activation doc for the
// looked-up candidate (loaded once per lookup) — lets the top-up form show
// the candidate's *current* balance for whichever Track is selected, and
// lets the submit handler compute the incremented total without a second
// round trip. Cleared back to null on every new lookup.
let foundCandidateActivationsByTrack = null;
let loadedTracks = [];

function renderCandidateSession() {
  const summary = candidateSessionSummary(foundCandidateProfile || {});
  candidateSessionSummaryEl.textContent = summary.active
    ? `${summary.label || 'جهاز غير معروف'}${summary.claimedAt ? ` — منذ ${summary.claimedAt.toLocaleString('ar')}` : ''}`
    : 'لا توجد معلومات عن جهاز نشط.';
  candidateSessionResetButton.hidden = !foundCandidateUid || !summary.active;
}

candidateSessionResetButton.addEventListener('click', async () => {
  if (!foundCandidateUid || !confirm('سيتم فصل الحساب من الجهاز الحالي. هل تريد المتابعة؟')) return;
  candidateSessionResetButton.disabled = true;
  candidateSessionResult.textContent = '';
  try {
    await forceCandidateSessionReset(functions, foundCandidateUid);
    foundCandidateProfile = { ...(foundCandidateProfile || {}), activeSessionDeviceLabel: '', activeSessionClaimedAt: null };
    candidateSessionResult.textContent = 'تم فصل الحساب. يمكن للمترشح تسجيل الدخول من جديد.';
    renderCandidateSession();
  } catch (error) {
    candidateSessionResult.textContent = `تعذر فصل الحساب: ${error?.message || error}`;
  } finally {
    candidateSessionResetButton.disabled = false;
  }
});

// -- Candidate list by Track (see who still has attempts remaining) -----

const listTrackSelect = document.getElementById('list-track');
const listOnlyRemainingCheckbox = document.getElementById('list-only-remaining');
const listLoadButton = document.getElementById('list-load-button');
const listError = document.getElementById('list-error');
const listEmpty = document.getElementById('list-empty');
const listTable = document.getElementById('list-table');
const listTableBody = listTable.querySelector('tbody');

// -- Daily/monthly official-exam leaderboard ---------------------------

const leaderboardForm = document.getElementById('leaderboard-form');
const leaderboardTrackSelect = document.getElementById('leaderboard-track');
const leaderboardPeriodType = document.getElementById('leaderboard-period-type');
const leaderboardDay = document.getElementById('leaderboard-day');
const leaderboardMonth = document.getElementById('leaderboard-month');
const leaderboardDayField = document.getElementById('leaderboard-day-field');
const leaderboardMonthField = document.getElementById('leaderboard-month-field');
const leaderboardLimit = document.getElementById('leaderboard-limit');
const leaderboardLoadButton = document.getElementById('leaderboard-load');
const leaderboardError = document.getElementById('leaderboard-error');
const leaderboardEmpty = document.getElementById('leaderboard-empty');
const leaderboardTable = document.getElementById('leaderboard-table');
const leaderboardTableBody = document.getElementById('leaderboard-table-body');
const leaderboardCopyButton = document.getElementById('leaderboard-copy');
const leaderboardCopyStatus = document.getElementById('leaderboard-copy-status');
let lastLeaderboardResult = null;

leaderboardDay.value = todayInMauritania();
leaderboardMonth.value = currentMonthInMauritania();

function showLoginError(message) {
  loginError.textContent = message;
  loginError.hidden = false;
}

function clearLoginError() {
  loginError.hidden = true;
}

function describeAuthError(error) {
  switch (error?.code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-email':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    default:
      return 'تعذر تسجيل الدخول. الرجاء المحاولة مرة أخرى.';
  }
}

function describeCandidateCreationError(error) {
  switch (error?.code) {
    case 'auth/email-already-in-use':
    case 'functions/already-exists':
      return 'رقم الهاتف هذا مسجل بالفعل.';
    case 'auth/invalid-email':
      return 'رقم هاتف غير صالح.';
    case 'auth/weak-password':
      return 'تم رفض كلمة المرور المولّدة تلقائياً لأنها ضعيفة جداً. الرجاء المحاولة مرة أخرى.';
    default:
      if (error?.message === 'invalid-phone') {
        return 'الرجاء إدخال رقم هاتف صالح.';
      }
      return error?.message || 'تعذر إنشاء حساب المترشح.';
  }
}

function populateTrackSelect(selectEl, tracks) {
  selectEl.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = tracks.length > 0 ? 'اختر مساراً...' : 'لا توجد مسارات متاحة';
  placeholder.disabled = true;
  placeholder.selected = true;
  selectEl.appendChild(placeholder);

  tracks.forEach((track) => {
    const option = document.createElement('option');
    option.value = track.id;
    option.textContent = track?.name?.ar || track?.name?.fr || track.id;
    selectEl.appendChild(option);
  });
}

// `generation` is the sessionGeneration captured by the caller (onAuthStateChanged)
// before this started — checked after the await so a slow loadTracks() that
// resolves after the admin has already signed out (or a newer sign-in has
// superseded this one) can't repopulate the Track selects of a session that
// is no longer current.
async function renderTrackSelects(generation) {
  const tracks = await loadTracks(db);
  if (generation !== sessionGeneration) return;
  loadedTracks = tracks;
  populateTrackSelect(createTrackSelect, tracks);
  populateTrackSelect(topupTrackSelect, tracks);
  populateTrackSelect(listTrackSelect, tracks);
  populateTrackSelect(leaderboardTrackSelect, tracks.filter((track) => track.published === true));
  trackNamesById = new Map(tracks.map((track) => [track.id, track?.name?.ar || track?.name?.fr || track.id]));
  renderTracksManagementTable(tracks, generation);
}

/**
 * One row per Track with a منشور/غير منشور badge and a toggle button — the
 * admin console's "activate/deactivate a track" control (operator request,
 * 2026-09-21). Reuses the same `tracks` array `renderTrackSelects` already
 * loaded rather than a second `loadTracks` round trip. `published` absent
 * (an older Track document, or one never explicitly published) reads as
 * "غير منشور", matching candidate-app's own trial picker (`where('published',
 * '==', true)`, absent fails that check the same as `false`).
 */
function renderTracksManagementTable(tracks, generation) {
  tracksManagementTableBody.innerHTML = '';
  tracks.forEach((track) => {
    const row = document.createElement('tr');
    row.style.borderBottom = '1px solid var(--border)';

    const nameCell = document.createElement('td');
    nameCell.style.padding = '0.4rem';
    nameCell.textContent = track?.name?.ar || track?.name?.fr || track.id;
    row.appendChild(nameCell);

    const statusCell = document.createElement('td');
    statusCell.style.padding = '0.4rem';
    statusCell.textContent = track.published ? 'منشور' : 'غير منشور';
    row.appendChild(statusCell);

    const actionCell = document.createElement('td');
    actionCell.style.padding = '0.4rem';
    const toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.textContent = track.published ? 'إلغاء النشر' : 'نشر';
    toggleButton.addEventListener('click', async () => {
      tracksManagementError.hidden = true;
      toggleButton.disabled = true;
      const nextPublished = !track.published;
      try {
        await setTrackPublished(db, track.id, nextPublished);
        if (generation !== sessionGeneration) return;
        // Keep the in-memory track object in sync so a second toggle right
        // after (no reload in between) flips it back correctly instead of
        // reapplying the same stale value twice.
        track.published = nextPublished;
        statusCell.textContent = nextPublished ? 'منشور' : 'غير منشور';
        toggleButton.textContent = nextPublished ? 'إلغاء النشر' : 'نشر';
      } catch (error) {
        if (generation !== sessionGeneration) return;
        tracksManagementError.textContent = `تعذر تحديث حالة المسار: ${error?.message || error}`;
        tracksManagementError.hidden = false;
      } finally {
        if (generation === sessionGeneration) toggleButton.disabled = false;
      }
    });
    actionCell.appendChild(toggleButton);
    row.appendChild(actionCell);

    tracksManagementTableBody.appendChild(row);
  });
}

/**
 * Loads and renders the two dashboard numbers (operator request, 2026-09-21):
 * total/today's page visits (candidate-app's own best-effort counter, see
 * status.js's recordVisit) and the "active students" count (distinct
 * candidates active on at least one Track, see countActiveCandidates's own
 * doc for exactly what that means). Both are independent reads — one
 * failing (e.g. the `analytics` collection being empty on a brand-new
 * deploy) must not block the other from rendering, so each is awaited and
 * caught separately rather than via one Promise.all.
 */
async function renderAnalytics(generation) {
  analyticsError.hidden = true;
  try {
    const { total, today } = await loadVisitStats(db);
    if (generation !== sessionGeneration) return;
    analyticsVisitsToday.textContent = String(today);
    analyticsVisitsTotal.textContent = String(total);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    analyticsError.textContent = `تعذر تحميل إحصاءات الزيارات: ${error?.message || error}`;
    analyticsError.hidden = false;
  }
  try {
    const activeCount = await countActiveCandidates(db);
    if (generation !== sessionGeneration) return;
    analyticsActiveStudents.textContent = String(activeCount);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    analyticsError.textContent = `تعذر تحميل عدد المترشحين النشطين: ${error?.message || error}`;
    analyticsError.hidden = false;
  }
}

function parseAccessWindow(value) {
  return value ? new Date(`${value}T23:59:59`) : undefined;
}

function parseAttemptCredits(value) {
  if (!value) return { value: undefined, error: null };
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return { value: undefined, error: 'يجب أن يكون عدد المحاولات رقماً صحيحاً.' };
  }
  return { value: parsed, error: null };
}

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const generation = sessionGeneration;
  createError.hidden = true;
  createResult.hidden = true;

  const phone = createPhoneInput.value.trim();
  const trackId = createTrackSelect.value;
  const trackName = createTrackSelect.selectedOptions[0]?.textContent || trackId;
  const accessWindowEnd = parseAccessWindow(createWindowInput.value);
  const { value: attemptCreditsRemaining, error: creditsError } = parseAttemptCredits(
    createCreditsInput.value
  );

  if (!phone) {
    createError.textContent = 'الرجاء إدخال رقم الهاتف.';
    createError.hidden = false;
    return;
  }
  if (!trackId) {
    createError.textContent = 'الرجاء اختيار مسار.';
    createError.hidden = false;
    return;
  }
  if (creditsError) {
    createError.textContent = creditsError;
    createError.hidden = false;
    return;
  }

  // createCandidateAccount itself enforces "at least one of the two must be
  // set" (so any caller gets that guarantee, not just this form) — this UI
  // relies on that same check rather than duplicating it, and just surfaces
  // whatever it throws via the catch block below.

  createSubmitButton.disabled = true;
  try {
    const { phone: createdPhone, password } = await createCandidateAccountSafely({
      functions,
      phone,
      trackId,
      accessWindowEnd,
      attemptCreditsRemaining,
    });

    // The admin could have signed out (or a newer sign-in superseded this
    // one) while the account was being created — don't show a just-created
    // Candidate's one-time password on a session it doesn't belong to.
    if (generation !== sessionGeneration) return;
    createForm.reset();
    createResultTrack.textContent = trackName;
    createResultPhone.textContent = createdPhone;
    createResultPassword.textContent = password;
    createResult.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    createError.textContent = describeCandidateCreationError(error);
    createError.hidden = false;
  } finally {
    if (generation === sessionGeneration) createSubmitButton.disabled = false;
  }
});

/**
 * Formats a Firestore Timestamp/Date-ish value as a plain date string for
 * the current-balance hint, or null if absent/unparseable.
 */
function formatMaybeDate(value) {
  const date = typeof value?.toDate === 'function' ? value.toDate() : value instanceof Date ? value : null;
  return date ? date.toLocaleDateString('ar') : null;
}

/**
 * Renders every Track this candidate has ever been activated on, each with
 * its own status/limits and its own activate/deactivate button — the
 * admin's answer to "reach a candidate's profile and activate/deactivate
 * exams" (operator request, 2026-09-20), which the dropdown-scoped top-up
 * section below only ever showed one Track at a time. Reuses the same
 * `foundCandidateActivationsByTrack` map the lookup already loaded, no
 * extra Firestore reads. Only lists Tracks that actually have an
 * activation doc (matches the empty-state copy, which points the admin at
 * the form below to activate a first Track).
 */
function renderCandidateProfile() {
  candidateProfileTableBody.innerHTML = '';
  const profileRows = buildCandidateTrackRows(loadedTracks, foundCandidateActivationsByTrack);
  if (profileRows.length === 0) {
    candidateProfileEmpty.hidden = false;
    candidateProfileTable.hidden = true;
    return;
  }
  candidateProfileEmpty.hidden = true;
  candidateProfileTable.hidden = false;

  profileRows.forEach(({ trackId, track, activation }) => {
    const generation = sessionGeneration;
    const row = document.createElement('tr');
    row.style.borderBottom = '1px solid var(--border)';

    const nameCell = document.createElement('td');
    nameCell.style.padding = '0.4rem';
    nameCell.textContent = track?.name?.ar || track?.name?.fr || trackId;
    row.appendChild(nameCell);

    const statusCell = document.createElement('td');
    statusCell.style.padding = '0.4rem';
    statusCell.textContent = !activation ? 'غير مفعّل' : activation.status === 'inactive' ? 'موقوف' : 'نشط';
    row.appendChild(statusCell);

    const creditsCell = document.createElement('td');
    creditsCell.style.padding = '0.4rem';
    const currentCredits = Number.isInteger(activation?.attemptCreditsRemaining)
      ? activation.attemptCreditsRemaining
      : null;
    creditsCell.textContent = !activation ? '—' : currentCredits !== null ? String(currentCredits) : 'بلا حد';
    row.appendChild(creditsCell);

    const windowCell = document.createElement('td');
    windowCell.style.padding = '0.4rem';
    windowCell.textContent = formatMaybeDate(activation?.accessWindowEnd) || '—';
    row.appendChild(windowCell);

    const inProgressCell = document.createElement('td');
    inProgressCell.style.padding = '0.4rem';
    inProgressCell.textContent = activation?.inProgressAttemptId ? 'نعم' : 'لا';
    row.appendChild(inProgressCell);

    const actionCell = document.createElement('td');
    actionCell.style.padding = '0.4rem';
    const toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.textContent = !activation ? 'تفعيل' : activation.status === 'inactive' ? 'إعادة تفعيل' : 'إيقاف';
    toggleButton.addEventListener('click', async () => {
      if (!foundCandidateUid) return;
      const nextActive = !activation || activation.status === 'inactive';
      topupError.hidden = true;
      topupSuccess.hidden = true;
      toggleButton.disabled = true;
      try {
        if (activation) {
          await setActivationStatus({ db, uid: foundCandidateUid, trackId, active: nextActive });
        } else {
          await createActivationForCandidate({ db, uid: foundCandidateUid, trackId });
        }
        if (generation !== sessionGeneration) return;
        if (foundCandidateActivationsByTrack) {
          const previous = foundCandidateActivationsByTrack.get(trackId) || { trackId };
          foundCandidateActivationsByTrack.set(trackId, { ...previous, status: nextActive ? 'active' : 'inactive' });
        }
        renderCandidateProfile();
        // Keep the dropdown-scoped top-up hint (and its own toggle button)
        // in sync too, in case it's currently showing this same Track.
        renderTopupCurrentStatus();
        topupSuccess.textContent = nextActive ? 'تم تفعيل الوصول لهذا المسار.' : 'تم إيقاف الوصول لهذا المسار.';
        topupSuccess.hidden = false;
      } catch (error) {
        if (generation !== sessionGeneration) return;
        topupError.textContent = `تعذر تحديث حالة الوصول: ${error?.message || error}`;
        topupError.hidden = false;
      } finally {
        if (generation === sessionGeneration) toggleButton.disabled = false;
      }
    });
    actionCell.appendChild(toggleButton);
    row.appendChild(actionCell);

    candidateProfileTableBody.appendChild(row);
  });
}

/**
 * Renders the "current balance for this Track" hint below the top-up
 * form's Track select, from the already-loaded
 * `foundCandidateActivationsByTrack` map — this is the fix for the top-up
 * flow's original blind spot: an admin picking a Track to top up previously
 * had no visibility at all into what that candidate's current
 * accessWindowEnd/attemptCreditsRemaining already were before typing a new
 * value.
 */
function renderTopupCurrentStatus() {
  const trackId = topupTrackSelect.value;
  topupToggleStatusButton.hidden = true;
  if (!trackId || !foundCandidateActivationsByTrack) {
    topupCurrentStatus.textContent = '';
    return;
  }
  const activation = foundCandidateActivationsByTrack.get(trackId);
  if (!activation) {
    topupCurrentStatus.textContent = 'لم يُفعَّل هذا المسار لهذا المترشح بعد — سيتم إنشاء تفعيل جديد له عند الحفظ.';
    return;
  }
  const parts = [];
  // 2026-09-14: status (active/inactive — the admin's on/off switch) is now
  // shown first and separately from the window/credit limits below, since
  // it's the primary gate now that neither limit is required to exist at
  // all — an activation can be "نشط — بلا حد" and that's a fully normal,
  // deliberate state, not a blind spot to flag.
  parts.push(activation.status === 'inactive' ? 'الحالة: موقوف' : 'الحالة: نشط');
  const currentCredits = Number.isInteger(activation.attemptCreditsRemaining)
    ? activation.attemptCreditsRemaining
    : null;
  if (currentCredits !== null) parts.push(`الرصيد الحالي: ${currentCredits} محاولة`);
  const windowDate = formatMaybeDate(activation.accessWindowEnd);
  if (windowDate) parts.push(`صالح حتى: ${windowDate}`);
  if (activation.inProgressAttemptId) parts.push('لديه امتحان جارٍ حالياً');
  topupCurrentStatus.textContent = parts.join(' — ');

  topupToggleStatusButton.hidden = false;
  topupToggleStatusButton.textContent =
    activation.status === 'inactive' ? 'إعادة تفعيل الوصول' : 'إيقاف الوصول';
  topupToggleStatusButton.dataset.nextActive = activation.status === 'inactive' ? 'true' : 'false';
}

topupTrackSelect.addEventListener('change', renderTopupCurrentStatus);

/**
 * The admin's manual on/off switch (2026-09-14): a standalone action, not
 * part of the credits/window top-up form's submit — flipping access on/off
 * shouldn't require also touching (or accidentally clearing) either limit
 * field. Separate try/catch and its own disabled-while-in-flight guard,
 * reusing the same success/error slots as the top-up form since both act on
 * the same "this candidate's access to this Track" concern.
 */
topupToggleStatusButton.addEventListener('click', async () => {
  const generation = sessionGeneration;
  const trackId = topupTrackSelect.value;
  if (!foundCandidateUid || !trackId) return;
  const active = topupToggleStatusButton.dataset.nextActive === 'true';

  topupError.hidden = true;
  topupSuccess.hidden = true;
  topupToggleStatusButton.disabled = true;
  try {
    await setActivationStatus({ db, uid: foundCandidateUid, trackId, active });
    if (generation !== sessionGeneration) return;
    // Keep the locally-held activation map in sync with what was just
    // written, same reason topupForm's own submit handler does this — a
    // second toggle right after (no re-lookup in between) must see the
    // status that's now actually in Firestore.
    if (foundCandidateActivationsByTrack) {
      const previous = foundCandidateActivationsByTrack.get(trackId) || { trackId };
      foundCandidateActivationsByTrack.set(trackId, { ...previous, status: active ? 'active' : 'inactive' });
    }
    renderTopupCurrentStatus();
    // Keep the full candidate-profile table (below) in sync too, since it
    // shows the same Track's status independently of this dropdown.
    renderCandidateProfile();
    topupSuccess.textContent = active ? 'تم تفعيل الوصول لهذا المسار.' : 'تم إيقاف الوصول لهذا المسار.';
    topupSuccess.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    topupError.textContent = `تعذر تحديث حالة الوصول: ${error?.message || error}`;
    topupError.hidden = false;
  } finally {
    if (generation === sessionGeneration) topupToggleStatusButton.disabled = false;
  }
});

function formatMaybeDateTime(value) {
  const date = value?.toDate ? value.toDate() : value instanceof Date ? value : null;
  if (!date) return '';
  return date.toLocaleDateString('ar');
}

/**
 * Renders one looked-up candidate's completed-Attempt history — the admin
 * console's answer to "I should be able to see clients' exam history"
 * (operator request, 2026-09-03). Same simple date+score row shape as
 * candidate-app's own attempt-history section, just across every Track
 * instead of one, since an admin looking a candidate up by phone has no
 * single-Track context yet. Renders nothing (shows the empty-state message
 * instead) when the candidate has never completed an Attempt — a
 * newly-activated candidate isn't a bug, so this stays a plain message, not
 * an error.
 */
function renderCandidateHistory(attempts) {
  historyList.innerHTML = '';
  if (attempts.length === 0) {
    historyEmpty.hidden = false;
    return;
  }
  historyEmpty.hidden = true;
  attempts.forEach((attempt) => {
    const row = document.createElement('div');
    row.className = 'history-row';

    const trackNameEl = document.createElement('span');
    trackNameEl.textContent = trackNamesById.get(attempt.trackId) || attempt.trackId;

    const dateEl = document.createElement('span');
    dateEl.textContent = formatMaybeDateTime(attempt.submittedAt);

    const scoreEl = document.createElement('span');
    scoreEl.className = 'history-row-score';
    scoreEl.dir = 'ltr'; // "x / 20" is a fixed-order numeric fraction, same bidi guard as candidate-app's results.js/status.js
    const scaled = attempt.score?.scaledOutOf20;
    scoreEl.textContent = typeof scaled === 'number' ? `${formatPoints(scaled)} / 20` : '—';

    row.appendChild(trackNameEl);
    row.appendChild(dateEl);
    row.appendChild(scoreEl);
    historyList.appendChild(row);
  });
}

lookupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const generation = sessionGeneration;
  lookupError.hidden = true;
  topupSection.hidden = true;
  topupSuccess.hidden = true;
  topupCurrentStatus.textContent = '';
  foundCandidateUid = null;
  foundCandidateActivationsByTrack = null;
  candidateProfileTableBody.innerHTML = '';
  candidateProfileTable.hidden = true;
  candidateProfileEmpty.hidden = true;
  historySection.hidden = true;
  historyList.innerHTML = '';
  historyEmpty.hidden = true;

  const phone = lookupPhoneInput.value.trim();
  if (!phone) {
    lookupError.textContent = 'الرجاء إدخال رقم الهاتف للبحث.';
    lookupError.hidden = false;
    return;
  }

  lookupSubmitButton.disabled = true;
  try {
    const candidate = await findCandidateByPhone(db, phone);
    // The admin could have signed out (or a newer sign-in superseded this
    // one) while the lookup was in flight — don't populate a top-up section
    // that belongs to a session that's no longer current.
    if (generation !== sessionGeneration) return;
    if (!candidate) {
      lookupError.textContent = 'لم يتم العثور على مترشح بهذا الرقم.';
      lookupError.hidden = false;
      return;
    }
    foundCandidateUid = candidate.uid;
    foundCandidateProfile = candidate;
    const [activations, attemptHistory] = await Promise.all([
      loadCandidateActivations(db, candidate.uid),
      loadCandidateAttemptHistory(db, candidate.uid),
    ]);
    if (generation !== sessionGeneration) return;
    foundCandidateActivationsByTrack = new Map(activations.map((activation) => [activation.trackId, activation]));
    topupCandidateLabel.textContent = candidate.phone || candidate.uid;
    topupSection.hidden = false;
    candidateSessionResult.textContent = '';
    renderCandidateSession();
    renderTopupCurrentStatus();
    renderCandidateProfile();
    renderCandidateHistory(attemptHistory);
    historySection.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    lookupError.textContent = `تعذر البحث: ${error?.message || error}`;
    lookupError.hidden = false;
  } finally {
    if (generation === sessionGeneration) lookupSubmitButton.disabled = false;
  }
});

topupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const generation = sessionGeneration;
  topupError.hidden = true;
  topupSuccess.hidden = true;

  if (!foundCandidateUid) {
    topupError.textContent = 'الرجاء البحث عن مترشح عبر رقم الهاتف أولاً.';
    topupError.hidden = false;
    return;
  }

  const trackId = topupTrackSelect.value;
  const accessWindowEnd = parseAccessWindow(topupWindowInput.value);
  const { value: attemptCreditsDelta, error: creditsError } = parseAttemptCredits(
    topupCreditsInput.value
  );

  if (!trackId) {
    topupError.textContent = 'الرجاء اختيار مسار.';
    topupError.hidden = false;
    return;
  }
  if (creditsError) {
    topupError.textContent = creditsError;
    topupError.hidden = false;
    return;
  }

  // Increment semantics (the fix this section exists for): the field the
  // admin just filled in is "how many more attempts to grant", not "the new
  // total" — computeIncrementedCredits turns that delta into the absolute
  // value activateCandidate actually writes, based on whatever balance was
  // already loaded for this Track by the lookup above. Left empty
  // (attemptCreditsDelta === undefined), this stays undefined too, so
  // activateCandidate leaves attemptCreditsRemaining untouched exactly as
  // before.
  const currentActivation = foundCandidateActivationsByTrack?.get(trackId);
  const attemptCreditsRemaining =
    attemptCreditsDelta === undefined
      ? undefined
      : computeIncrementedCredits(currentActivation?.attemptCreditsRemaining, attemptCreditsDelta);

  // No activation doc for this Track yet: this is the "grant an existing
  // candidate a second competition" case (activateCandidate's updateDoc()
  // would throw 'not-found' here), so create it fresh instead of updating.
  const isNewActivation = !currentActivation;

  topupSubmitButton.disabled = true;
  try {
    if (isNewActivation) {
      await createActivationForCandidate({
        db,
        uid: foundCandidateUid,
        trackId,
        accessWindowEnd,
        attemptCreditsRemaining,
      });
    } else {
      await activateCandidate({
        db,
        uid: foundCandidateUid,
        trackId,
        accessWindowEnd,
        attemptCreditsRemaining,
      });
    }
    // The admin could have signed out (or a newer sign-in superseded this
    // one) while the update was in flight — don't show a success message on
    // a session that's no longer current.
    if (generation !== sessionGeneration) return;
    // Keep the locally-held "current balance" map in sync with what was
    // just written — without this, topping up the same candidate a second
    // time in a row (no re-lookup in between) would compute the increment
    // against the stale pre-top-up balance instead of the one that's now
    // actually in Firestore, silently undoing part of the top-up that just
    // happened.
    if (foundCandidateActivationsByTrack) {
      const previous = foundCandidateActivationsByTrack.get(trackId) || { trackId };
      const updated = { ...previous };
      if (accessWindowEnd instanceof Date) updated.accessWindowEnd = accessWindowEnd;
      if (attemptCreditsRemaining !== undefined) updated.attemptCreditsRemaining = attemptCreditsRemaining;
      foundCandidateActivationsByTrack.set(trackId, updated);
    }
    topupForm.reset();
    renderTopupCurrentStatus();
    renderCandidateProfile();
    topupSuccess.textContent = isNewActivation
      ? 'تم تفعيل هذا المسار للمترشح.'
      : 'تم تحديث الصلاحية.';
    topupSuccess.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    if (error?.code === 'not-found') {
      // Defensive fallback only — isNewActivation above should already route
      // a missing activation to createActivationForCandidate instead of
      // reaching activateCandidate's updateDoc() at all. This could still
      // fire if foundCandidateActivationsByTrack was stale (e.g. the track
      // was deleted between lookup and submit).
      topupError.textContent =
        'تعذر العثور على تفعيل هذا المسار للمترشح. أعد البحث عن المترشح ثم حاول مجدداً.';
    } else {
      topupError.textContent = `تعذر التحديث: ${error?.message || error}`;
    }
    topupError.hidden = false;
  } finally {
    if (generation === sessionGeneration) topupSubmitButton.disabled = false;
  }
});

/** "لديه امتحان جارٍ" reuses status.js's own resume-signal field
 * (`inProgressAttemptId`) so the admin sees the same "unfinished attempt"
 * state a candidate would see on their own status page — not a second,
 * independently-derived notion of it. */
function renderCandidateListRow(activation) {
  const row = document.createElement('tr');
  row.style.borderBottom = '1px solid var(--border)';

  const phoneCell = document.createElement('td');
  phoneCell.style.padding = '0.4rem';
  phoneCell.textContent = activation.phone || activation.uid;
  row.appendChild(phoneCell);

  const statusCell = document.createElement('td');
  statusCell.style.padding = '0.4rem';
  statusCell.textContent = activation.status === 'inactive' ? 'موقوف' : 'نشط';
  row.appendChild(statusCell);

  const creditsCell = document.createElement('td');
  creditsCell.style.padding = '0.4rem';
  creditsCell.textContent = Number.isInteger(activation.attemptCreditsRemaining)
    ? String(activation.attemptCreditsRemaining)
    : 'غير محدود';
  row.appendChild(creditsCell);

  const windowCell = document.createElement('td');
  windowCell.style.padding = '0.4rem';
  windowCell.textContent = formatMaybeDate(activation.accessWindowEnd) || '—';
  row.appendChild(windowCell);

  const inProgressCell = document.createElement('td');
  inProgressCell.style.padding = '0.4rem';
  inProgressCell.textContent = activation.inProgressAttemptId ? 'نعم' : 'لا';
  row.appendChild(inProgressCell);

  return row;
}

listLoadButton.addEventListener('click', async () => {
  const generation = sessionGeneration;
  listError.hidden = true;
  listEmpty.hidden = true;
  listTable.hidden = true;
  listTableBody.innerHTML = '';

  const trackId = listTrackSelect.value;
  if (!trackId) {
    listError.textContent = 'الرجاء اختيار مسار.';
    listError.hidden = false;
    return;
  }

  listLoadButton.disabled = true;
  try {
    const activations = await loadActivationsForTrack(db, trackId);
    const withPhones = await attachCandidatePhones(db, activations);
    if (generation !== sessionGeneration) return;

    const onlyRemaining = listOnlyRemainingCheckbox.checked;
    const filtered = onlyRemaining
      ? withPhones.filter((activation) => (activation.attemptCreditsRemaining ?? 1) > 0)
      : withPhones;

    // Most-in-need-of-attention first: fewest remaining attempts (and
    // "unlimited"/untracked entries, sorted last) at the top, so an admin
    // scanning the list sees who's about to run out before who has plenty
    // left.
    filtered.sort((a, b) => {
      const aCredits = Number.isInteger(a.attemptCreditsRemaining) ? a.attemptCreditsRemaining : Infinity;
      const bCredits = Number.isInteger(b.attemptCreditsRemaining) ? b.attemptCreditsRemaining : Infinity;
      return aCredits - bCredits;
    });

    if (filtered.length === 0) {
      listEmpty.hidden = false;
      return;
    }

    filtered.forEach((activation) => listTableBody.appendChild(renderCandidateListRow(activation)));
    listTable.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    listError.textContent = `تعذر تحميل القائمة: ${error?.message || error}`;
    listError.hidden = false;
  } finally {
    if (generation === sessionGeneration) listLoadButton.disabled = false;
  }
});

function updateLeaderboardPeriodInputs() {
  const monthly = leaderboardPeriodType.value === 'month';
  leaderboardDayField.hidden = monthly;
  leaderboardDay.disabled = monthly;
  leaderboardDay.required = !monthly;
  leaderboardMonthField.hidden = !monthly;
  leaderboardMonth.disabled = !monthly;
  leaderboardMonth.required = monthly;
}

function resetLeaderboardOutput() {
  leaderboardError.hidden = true;
  leaderboardEmpty.hidden = true;
  leaderboardTable.hidden = true;
  leaderboardTableBody.innerHTML = '';
  leaderboardCopyButton.hidden = true;
  leaderboardCopyStatus.textContent = '';
  lastLeaderboardResult = null;
}

function renderLeaderboard(result) {
  lastLeaderboardResult = result;
  if (!result.entries.length) {
    leaderboardEmpty.hidden = false;
    return;
  }
  result.entries.forEach((entry) => {
    const row = document.createElement('tr');
    row.style.borderBottom = '1px solid var(--border)';
    const values = [
      String(entry.rank),
      entry.phone,
      `${formatPoints(entry.scoreOutOf20)} / 20`,
      new Date(entry.submittedAtMillis).toLocaleString('ar-MR', { timeZone: 'Africa/Nouakchott' }),
      String(entry.qualifyingAttempts),
    ];
    values.forEach((value) => {
      const cell = document.createElement('td');
      cell.style.padding = '0.4rem';
      cell.textContent = value;
      row.appendChild(cell);
    });
    leaderboardTableBody.appendChild(row);
  });
  leaderboardTable.hidden = false;
  leaderboardCopyButton.hidden = false;
}

leaderboardPeriodType.addEventListener('change', () => {
  updateLeaderboardPeriodInputs();
  resetLeaderboardOutput();
});
updateLeaderboardPeriodInputs();

leaderboardForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const generation = sessionGeneration;
  resetLeaderboardOutput();
  const params = buildLeaderboardRequest({
    trackId: leaderboardTrackSelect.value,
    periodType: leaderboardPeriodType.value,
    day: leaderboardDay.value,
    month: leaderboardMonth.value,
    limit: leaderboardLimit.value,
  });
  if (!params.trackId || !params.period) {
    leaderboardError.textContent = 'الرجاء اختيار المسار والفترة.';
    leaderboardError.hidden = false;
    return;
  }
  leaderboardLoadButton.disabled = true;
  try {
    const result = await loadExamLeaderboard(functions, params);
    if (generation !== sessionGeneration) return;
    renderLeaderboard(result);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    leaderboardError.textContent = `تعذر استخراج الترتيب: ${error?.message || error}`;
    leaderboardError.hidden = false;
  } finally {
    if (generation === sessionGeneration) leaderboardLoadButton.disabled = false;
  }
});

leaderboardCopyButton.addEventListener('click', async () => {
  if (!lastLeaderboardResult) return;
  leaderboardCopyStatus.textContent = '';
  try {
    await navigator.clipboard.writeText(formatLeaderboardMessage(lastLeaderboardResult));
    leaderboardCopyStatus.textContent = 'تم نسخ الرسالة.';
  } catch {
    leaderboardCopyStatus.textContent = 'تعذر النسخ تلقائياً. تحقق من إذن الحافظة ثم حاول مجدداً.';
  }
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearLoginError();
  const email = loginEmailInput.value.trim();
  const password = loginPasswordInput.value;

  loginSubmitButton.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    showLoginError(describeAuthError(error));
  } finally {
    loginSubmitButton.disabled = false;
  }
});

signOutButton.addEventListener('click', () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  sessionGeneration += 1;
  const generation = sessionGeneration;

  if (!user) {
    loginSection.hidden = false;
    adminSection.hidden = true;
    return;
  }

  let tokenResult;
  try {
    // The admin custom claim only takes effect on the client after the ID
    // token refreshes (Design Notes) — force that refresh here so a claim
    // granted moments ago by scripts/grant-admin-claim.mjs is picked up
    // without requiring a manual re-login.
    tokenResult = await user.getIdTokenResult(true);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    showLoginError('تعذر التحقق من هذا الحساب. الرجاء إعادة تسجيل الدخول.');
    return;
  }

  if (generation !== sessionGeneration) return;

  if (tokenResult.claims.admin !== true) {
    showLoginError('هذا الحساب غير مخوَّل بالوصول إلى لوحة الإدارة. الرجاء التواصل مع المشغّل.');
    await signOut(auth);
    return;
  }

  loginSection.hidden = true;
  adminSection.hidden = false;
  adminEmailLabel.textContent = user.email || user.uid;

  try {
    await renderTrackSelects(generation);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    createError.textContent = `تعذر تحميل المسارات: ${error?.message || error}`;
    createError.hidden = false;
  }
  void renderAnalytics(generation);
});
