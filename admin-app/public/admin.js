// Form/DOM wiring for FR-1 (Create Candidate) and FR-3 (top-up an existing
// Candidate's access). The actual business logic (Auth account creation,
// Firestore writes, Track loading, phone lookup) lives in admin-core.js so
// it can be imported and tested directly by the Node test suite without a
// browser/DOM — same split as candidate-app's status.js / status-core.js.

import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, db, provisioningAuth } from './firebase-config.js';
import {
  loadTracks,
  createCandidateAccount,
  findCandidateByPhone,
  activateCandidate,
} from './admin-core.js';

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

// -- Create Candidate (FR-1) --------------------------------------------

const createForm = document.getElementById('create-candidate-form');
const createPhoneInput = document.getElementById('create-phone');
const createTrackSelect = document.getElementById('create-track');
const createWindowInput = document.getElementById('create-access-window');
const createCreditsInput = document.getElementById('create-attempt-credits');
const createSubmitButton = createForm.querySelector('button[type="submit"]');
const createError = document.getElementById('create-error');
const createResult = document.getElementById('create-result');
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
const topupWindowInput = document.getElementById('topup-access-window');
const topupCreditsInput = document.getElementById('topup-attempt-credits');
const topupSubmitButton = topupForm.querySelector('button[type="submit"]');
const topupError = document.getElementById('topup-error');
const topupSuccess = document.getElementById('topup-success');

let foundCandidateUid = null;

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
      return 'Invalid email or password.';
    default:
      return 'Sign-in failed. Please try again.';
  }
}

function describeCandidateCreationError(error) {
  switch (error?.code) {
    case 'auth/email-already-in-use':
      return 'This phone number is already registered.';
    case 'auth/invalid-email':
      return 'Invalid phone number.';
    case 'auth/weak-password':
      return 'The generated password was rejected as too weak. Please try again.';
    default:
      if (error?.message === 'invalid-phone') {
        return 'Please enter a valid phone number.';
      }
      return error?.message || 'Failed to create the candidate account.';
  }
}

function populateTrackSelect(selectEl, tracks) {
  selectEl.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = tracks.length > 0 ? 'Select a Track...' : 'No Tracks available';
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
  populateTrackSelect(createTrackSelect, tracks);
  populateTrackSelect(topupTrackSelect, tracks);
}

function parseAccessWindow(value) {
  return value ? new Date(`${value}T23:59:59`) : undefined;
}

function parseAttemptCredits(value) {
  if (!value) return { value: undefined, error: null };
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return { value: undefined, error: 'Attempt Credits must be a whole number.' };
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
  const accessWindowEnd = parseAccessWindow(createWindowInput.value);
  const { value: attemptCreditsRemaining, error: creditsError } = parseAttemptCredits(
    createCreditsInput.value
  );

  if (!phone) {
    createError.textContent = 'Please enter a phone number.';
    createError.hidden = false;
    return;
  }
  if (!trackId) {
    createError.textContent = 'Please select a Track.';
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
    const { phone: createdPhone, password } = await createCandidateAccount({
      auth,
      provisioningAuth,
      db,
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

lookupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const generation = sessionGeneration;
  lookupError.hidden = true;
  topupSection.hidden = true;
  topupSuccess.hidden = true;
  foundCandidateUid = null;

  const phone = lookupPhoneInput.value.trim();
  if (!phone) {
    lookupError.textContent = 'Please enter a phone number to look up.';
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
      lookupError.textContent = 'No candidate found with that phone number.';
      lookupError.hidden = false;
      return;
    }
    foundCandidateUid = candidate.uid;
    topupCandidateLabel.textContent = candidate.phone || candidate.uid;
    topupSection.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    lookupError.textContent = `Lookup failed: ${error?.message || error}`;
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
    topupError.textContent = 'Look up a candidate by phone number first.';
    topupError.hidden = false;
    return;
  }

  const trackId = topupTrackSelect.value;
  const accessWindowEnd = parseAccessWindow(topupWindowInput.value);
  const { value: attemptCreditsRemaining, error: creditsError } = parseAttemptCredits(
    topupCreditsInput.value
  );

  if (!trackId) {
    topupError.textContent = 'Please select a Track.';
    topupError.hidden = false;
    return;
  }
  if (creditsError) {
    topupError.textContent = creditsError;
    topupError.hidden = false;
    return;
  }

  topupSubmitButton.disabled = true;
  try {
    await activateCandidate({
      db,
      uid: foundCandidateUid,
      trackId,
      accessWindowEnd,
      attemptCreditsRemaining,
    });
    // The admin could have signed out (or a newer sign-in superseded this
    // one) while the update was in flight — don't show a success message on
    // a session that's no longer current.
    if (generation !== sessionGeneration) return;
    topupForm.reset();
    topupSuccess.hidden = false;
  } catch (error) {
    if (generation !== sessionGeneration) return;
    if (error?.code === 'not-found') {
      // activateCandidate's updateDoc() requires the target document to
      // already exist — the found candidate simply has no activations/{trackId}
      // document for the Track the admin picked here (they've never been
      // given access to it). Surface a clear, actionable message instead of
      // Firestore's raw not-found error.
      topupError.textContent =
        'This candidate has no activation for that Track yet — use Create Candidate to add one.';
    } else {
      topupError.textContent = `Update failed: ${error?.message || error}`;
    }
    topupError.hidden = false;
  } finally {
    if (generation === sessionGeneration) topupSubmitButton.disabled = false;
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
    showLoginError('Could not verify this account. Please try signing in again.');
    return;
  }

  if (generation !== sessionGeneration) return;

  if (tokenResult.claims.admin !== true) {
    showLoginError("This account isn't authorized for admin access. Contact the operator.");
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
    createError.textContent = `Failed to load Tracks: ${error?.message || error}`;
    createError.hidden = false;
  }
});
