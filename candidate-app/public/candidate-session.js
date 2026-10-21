import { signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { describeDeviceLabel } from './candidate-session-core.js';

const DEVICE_ID_KEY = 'mauriexam-device-id';

export function getOrCreateInstallationId({
  storage,
  randomUUID = () => globalThis.crypto.randomUUID(),
} = {}) {
  let availableStorage = storage;
  if (availableStorage === undefined) {
    try { availableStorage = globalThis.localStorage; } catch { availableStorage = null; }
  }
  try {
    const existing = availableStorage?.getItem(DEVICE_ID_KEY);
    if (typeof existing === 'string' && existing.length > 0 && existing.length <= 128) return existing;
  } catch {
    // A restricted browser can still establish a session for this page load.
  }
  const generated = String(randomUUID()).slice(0, 128);
  try { availableStorage?.setItem(DEVICE_ID_KEY, generated); } catch {}
  return generated;
}

export async function claimCurrentCandidateSession({
  auth,
  functions,
  storage,
  navigatorLike = globalThis.navigator,
  callFunction = httpsCallable,
  exchangeToken = signInWithCustomToken,
  randomUUID,
}) {
  const bootstrapUser = auth.currentUser;
  if (!bootstrapUser?.uid || bootstrapUser.isAnonymous) throw new Error('candidate-bootstrap-required');
  const claim = callFunction(functions, 'claimCandidateSession');
  const response = await claim({
    deviceId: getOrCreateInstallationId({ storage, randomUUID }),
    deviceLabel: describeDeviceLabel(navigatorLike),
  });
  const customToken = response?.data?.customToken;
  if (typeof customToken !== 'string' || !customToken) throw new Error('invalid-candidate-session-token');
  await exchangeToken(auth, customToken);
  const current = auth.currentUser;
  if (!current?.uid || current.uid !== bootstrapUser.uid) throw new Error('candidate-session-owner-mismatch');
  const result = await current.getIdTokenResult(true);
  if (result.claims?.candidateSession !== true
    || !Number.isInteger(result.claims?.sessionGeneration)) {
    throw new Error('candidate-session-claims-missing');
  }
  return current;
}

export async function ensureCurrentCandidateSession(options) {
  const user = options.auth.currentUser;
  if (!user) throw new Error('candidate-auth-required');
  if (user.isAnonymous) return 'anonymous';
  const token = await user.getIdTokenResult();
  if (token.claims?.admin === true) return 'admin';
  if (options.forceClaim === true) {
    await claimCurrentCandidateSession(options);
    return 'current';
  }
  if (token.claims?.candidateSession === true
    && Number.isInteger(token.claims?.sessionGeneration)) {
    const check = (options.callFunction ?? httpsCallable)(options.functions, 'checkCandidateSession');
    const response = await check();
    if (response?.data?.state === 'current') return 'current';
    if (response?.data?.state === 'displaced') throw new Error('candidate-session-displaced');
    throw new Error('candidate-session-check-invalid');
  }
  await claimCurrentCandidateSession(options);
  return 'current';
}
