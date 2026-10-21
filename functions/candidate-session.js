const CLAIM_WINDOW_MILLIS = 10 * 60 * 1000;
const MAX_CLAIMS_PER_WINDOW = 12;

export function normalizeGeneration(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function cleanText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[\t\n\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeDeviceMetadata(input = {}) {
  const deviceId = cleanText(input.deviceId).slice(0, 128);
  if (!deviceId) throw new Error('invalid-device-id');
  return {
    deviceId,
    deviceLabel: cleanText(input.deviceLabel).slice(0, 80),
  };
}

export function buildCandidateTokenClaims(generation) {
  return {
    candidateSession: true,
    sessionGeneration: normalizeGeneration(generation),
  };
}

export function computeClaimWindow(window, nowMillis) {
  const now = Number(nowMillis);
  const started = Number(window?.windowStartedAtMillis);
  const count = Number.isInteger(window?.count) && window.count >= 0 ? window.count : 0;
  const withinWindow = Number.isFinite(started) && Number.isFinite(now)
    && now >= started && now - started < CLAIM_WINDOW_MILLIS;
  if (!withinWindow) {
    return { allowed: true, count: 1, windowStartedAtMillis: now };
  }
  if (count >= MAX_CLAIMS_PER_WINDOW) {
    return { allowed: false, count, windowStartedAtMillis: started };
  }
  return { allowed: true, count: count + 1, windowStartedAtMillis: started };
}

function sessionError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isAnonymousToken(token) {
  return token?.firebase?.sign_in_provider === 'anonymous';
}

function timestampMillis(value) {
  if (Number.isFinite(value)) return Number(value);
  if (value instanceof Date) return value.getTime();
  if (typeof value?.toMillis === 'function') return value.toMillis();
  return NaN;
}

export function createClaimCandidateSession({
  transactProfile,
  createCustomToken,
  nowMillis = Date.now,
  serverTimestamp = () => new Date(),
  makeError = sessionError,
}) {
  return async function claimCandidateSession(request = {}) {
    const uid = request.auth?.uid;
    const token = request.auth?.token ?? {};
    if (!uid || isAnonymousToken(token) || token.admin === true) {
      throw makeError('permission-denied', 'candidate-session-required');
    }
    let metadata;
    try {
      metadata = sanitizeDeviceMetadata(request.data);
    } catch {
      throw makeError('invalid-argument', 'invalid-device-metadata');
    }
    const now = nowMillis();
    const claim = await transactProfile(uid, (profile) => {
      const currentGeneration = normalizeGeneration(profile.sessionGeneration);
      if (currentGeneration > 0 && profile.activeSessionDeviceId === metadata.deviceId) {
        return {
          patch: { activeSessionDeviceLabel: metadata.deviceLabel },
          value: { generation: currentGeneration },
        };
      }
      const window = computeClaimWindow({
        count: profile.sessionClaimCount,
        windowStartedAtMillis: timestampMillis(profile.sessionClaimWindowStartedAtMillis),
      }, now);
      if (!window.allowed) throw makeError('resource-exhausted', 'session-claim-rate-limited');
      const generation = currentGeneration + 1;
      return {
        patch: {
          sessionGeneration: generation,
          previousSessionClaimedAt: profile.activeSessionClaimedAt ?? null,
          activeSessionClaimedAt: serverTimestamp(),
          activeSessionDeviceId: metadata.deviceId,
          activeSessionDeviceLabel: metadata.deviceLabel,
          sessionClaimCount: window.count,
          sessionClaimWindowStartedAtMillis: window.windowStartedAtMillis,
        },
        value: { generation },
      };
    });
    const customToken = await createCustomToken(uid, buildCandidateTokenClaims(claim.generation));
    return { customToken, generation: claim.generation };
  };
}

export function createCheckCandidateSession({ loadProfile, makeError = sessionError }) {
  return async function checkCandidateSession(request = {}) {
    const uid = request.auth?.uid;
    const token = request.auth?.token ?? {};
    if (!uid || isAnonymousToken(token)) throw makeError('permission-denied', 'candidate-session-required');
    if (token.candidateSession !== true || !Number.isInteger(token.sessionGeneration)) {
      throw makeError('failed-precondition', 'candidate-session-not-established');
    }
    const profile = await loadProfile(uid);
    if (!profile) throw makeError('not-found', 'candidate-profile-not-found');
    const generation = normalizeGeneration(profile.sessionGeneration);
    return {
      state: generation === token.sessionGeneration ? 'current' : 'displaced',
      generation,
    };
  };
}

export function createResetCandidateSession({
  transactProfile,
  serverTimestamp = () => new Date(),
  makeError = sessionError,
}) {
  return async function resetCandidateSession(request = {}) {
    if (request.auth?.token?.admin !== true) throw makeError('permission-denied', 'admin-required');
    const candidateUid = String(request.data?.candidateUid ?? '').trim();
    if (!candidateUid) throw makeError('invalid-argument', 'candidate-uid-required');
    return transactProfile(candidateUid, (profile) => {
      const generation = normalizeGeneration(profile.sessionGeneration) + 1;
      return {
        patch: {
          sessionGeneration: generation,
          previousSessionClaimedAt: profile.activeSessionClaimedAt ?? null,
          activeSessionClaimedAt: serverTimestamp(),
          activeSessionDeviceId: null,
          activeSessionDeviceLabel: null,
        },
        value: { generation },
      };
    });
  };
}
