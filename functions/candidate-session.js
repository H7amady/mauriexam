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
