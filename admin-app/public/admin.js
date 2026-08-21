// Form/DOM wiring for FR-3 (admin payment review & activation). The actual
// business logic (the collectionGroup query, the activation write) lives in
// admin-core.js so it can be imported and tested directly by the Node test
// suite without a browser/DOM — same split as candidate-app's
// register.js / registration-core.js.

import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, db } from './firebase-config.js';
import { loadPendingActivations, activateCandidate } from './admin-core.js';

const loginSection = document.getElementById('login-section');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const loginEmailInput = document.getElementById('login-email');
const loginPasswordInput = document.getElementById('login-password');
const loginSubmitButton = loginForm.querySelector('button[type="submit"]');

// Bumped on every auth state transition (sign-in, sign-out, or a
// still-in-flight session being superseded by a new one). refreshPendingList
// captures the generation active when it was called and checks it hasn't
// moved on before writing to the DOM, so a slow collectionGroup query that
// resolves after the admin has already signed out can't repopulate the
// (now-hidden) admin section.
let sessionGeneration = 0;

const adminSection = document.getElementById('admin-section');
const adminEmailLabel = document.getElementById('admin-email');
const signOutButton = document.getElementById('sign-out-button');
const listError = document.getElementById('list-error');
const listEmpty = document.getElementById('list-empty');
const listBody = document.getElementById('pending-list');
const refreshButton = document.getElementById('refresh-button');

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

function formatTimestamp(value) {
  if (!value) return '';
  const dateValue = typeof value.toDate === 'function' ? value.toDate() : value;
  if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) return '';
  return dateValue.toLocaleString();
}

function formatPaymentReference(paymentReference) {
  if (!paymentReference) return '(none submitted)';
  if (typeof paymentReference === 'string') return paymentReference;
  try {
    return JSON.stringify(paymentReference);
  } catch {
    return String(paymentReference);
  }
}

function buildRow(activation) {
  const tr = document.createElement('tr');

  const cell = (text) => {
    const td = document.createElement('td');
    td.textContent = text;
    return td;
  };

  tr.appendChild(cell(activation.phone || activation.uid));
  tr.appendChild(cell(activation.trackId));
  tr.appendChild(cell(formatPaymentReference(activation.paymentReference)));
  tr.appendChild(cell(formatTimestamp(activation.createdAt)));

  const actionTd = document.createElement('td');
  const windowInput = document.createElement('input');
  windowInput.type = 'date';
  windowInput.title = 'Access Window end date (optional)';
  windowInput.setAttribute('aria-label', 'Access Window end date (optional)');

  const creditsInput = document.createElement('input');
  creditsInput.type = 'number';
  creditsInput.min = '0';
  creditsInput.step = '1';
  creditsInput.placeholder = 'Attempt credits';
  creditsInput.title = 'Attempt Credits (optional)';
  creditsInput.setAttribute('aria-label', 'Attempt Credits (optional)');

  const activateButton = document.createElement('button');
  activateButton.type = 'button';
  activateButton.textContent = 'Activate';

  const rowError = document.createElement('div');
  rowError.className = 'row-error';
  rowError.hidden = true;

  activateButton.addEventListener('click', async () => {
    rowError.hidden = true;

    const accessWindowEnd = windowInput.value ? new Date(`${windowInput.value}T23:59:59`) : undefined;

    let attemptCreditsRemaining;
    if (creditsInput.value) {
      const parsed = parseInt(creditsInput.value, 10);
      if (Number.isNaN(parsed)) {
        rowError.textContent = 'Attempt Credits must be a whole number.';
        rowError.hidden = false;
        return;
      }
      attemptCreditsRemaining = parsed;
    }

    // activateCandidate() itself enforces "at least one of the two must be
    // set" (so any caller gets that guarantee, not just this form) — this
    // UI relies on that same check rather than duplicating it, and just
    // surfaces whatever it throws via the catch block below.

    activateButton.disabled = true;
    try {
      await activateCandidate({
        db,
        uid: activation.uid,
        trackId: activation.trackId,
        accessWindowEnd,
        attemptCreditsRemaining,
      });
      tr.remove();
      updateEmptyState();
    } catch (error) {
      rowError.textContent = `Activation failed: ${error?.message || error}`;
      rowError.hidden = false;
      activateButton.disabled = false;
    }
  });

  const actionWrap = document.createElement('div');
  actionWrap.className = 'action-wrap';
  actionWrap.appendChild(windowInput);
  actionWrap.appendChild(creditsInput);
  actionWrap.appendChild(activateButton);
  actionTd.appendChild(actionWrap);
  actionTd.appendChild(rowError);
  tr.appendChild(actionTd);

  return tr;
}

function updateEmptyState() {
  listEmpty.hidden = listBody.children.length !== 0;
}

async function refreshPendingList() {
  const generation = sessionGeneration;
  listError.hidden = true;
  try {
    const pending = await loadPendingActivations(db);
    // The admin may have signed out (or a newer sign-in superseded this
    // one) while this query was in flight — don't repopulate a section
    // that's no longer this session's, or that's now hidden.
    if (generation !== sessionGeneration) return;
    listBody.innerHTML = '';
    pending.forEach((activation) => listBody.appendChild(buildRow(activation)));
    updateEmptyState();
  } catch (error) {
    if (generation !== sessionGeneration) return;
    listError.textContent = `Failed to load pending activations: ${error?.message || error}`;
    listError.hidden = false;
  }
}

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
refreshButton.addEventListener('click', () => refreshPendingList());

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
  await refreshPendingList();
});
