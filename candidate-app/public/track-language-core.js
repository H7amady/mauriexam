export function counterpartTrackId(trackId, targetLang) {
  if (typeof trackId !== 'string' || !trackId) return null;
  if (targetLang === 'fr') return trackId.endsWith('-fr') ? trackId : `${trackId}-fr`;
  if (targetLang === 'ar') return trackId.endsWith('-fr') ? trackId.slice(0, -3) : trackId;
  return null;
}

function millis(value) {
  if (value instanceof Date) return value.getTime();
  if (value?.toMillis) return value.toMillis();
  return NaN;
}

export function isActiveNonExpiredActivation(activation, now = new Date()) {
  if (activation?.status !== 'active') return false;
  if (!('accessWindowEnd' in activation)) return true;
  const end = millis(activation.accessWindowEnd);
  return Number.isFinite(end) && end > now.getTime();
}

export function rewriteTrackUrl(currentUrl, targetTrackId) {
  if (typeof targetTrackId !== 'string' || !targetTrackId) return null;
  const url = new URL(currentUrl);
  url.searchParams.set('track', targetTrackId);
  return url.href;
}

export function eligibleCounterpartUrl({
  trackId,
  targetLang,
  currentUrl,
  user,
  counterpartExists,
  activation,
  now = new Date(),
}) {
  if (!user?.uid || user.isAnonymous || counterpartExists !== true) return null;
  if (!isActiveNonExpiredActivation(activation, now)) return null;
  const targetTrackId = counterpartTrackId(trackId, targetLang);
  if (!targetTrackId || targetTrackId === trackId) return null;
  return rewriteTrackUrl(currentUrl, targetTrackId);
}
