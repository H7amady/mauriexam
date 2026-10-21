import { signOut } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';

let displacementInProgress = false;
export const isDisplacementInProgress = () => displacementInProgress;

export function installCandidateSessionGuard({
  auth,
  functions,
  beforeDisplacement = async () => {},
  callFunction = httpsCallable,
  signOutUser = signOut,
  windowLike = globalThis.window,
  documentLike = globalThis.document,
  intervalMs = 60_000,
  navigate = url => { windowLike.location.href = url; },
} = {}) {
  let stopped = false;
  let checking = null;
  const check = callFunction(functions, 'checkCandidateSession');

  async function checkNow() {
    if (stopped || checking) return checking;
    checking = (async () => {
      const user = auth?.currentUser;
      if (!user || user.isAnonymous) return 'bypass';
      const token = await user.getIdTokenResult();
      if (token.claims?.admin === true || token.claims?.candidateSession !== true) return 'bypass';
      const response = await check();
      if (response?.data?.state !== 'displaced') return 'current';
      displacementInProgress = true;
      stop();
      await beforeDisplacement();
      await signOutUser(auth);
      navigate('./index.html?session=displaced');
      return 'displaced';
    })().catch(() => 'retryable').finally(() => { checking = null; });
    return checking;
  }

  const onOnline = () => { void checkNow(); };
  const onVisibility = () => {
    if (documentLike?.visibilityState === 'visible') void checkNow();
  };
  windowLike?.addEventListener?.('online', onOnline);
  documentLike?.addEventListener?.('visibilitychange', onVisibility);
  const timer = windowLike?.setInterval?.(() => { void checkNow(); }, intervalMs);
  void checkNow();

  function stop() {
    stopped = true;
    windowLike?.removeEventListener?.('online', onOnline);
    documentLike?.removeEventListener?.('visibilitychange', onVisibility);
    if (timer !== undefined) windowLike?.clearInterval?.(timer);
  }
  return { stop, checkNow };
}
