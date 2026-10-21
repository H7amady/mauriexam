function validGeneration(value) {
  return Number.isInteger(value) && value >= 0;
}

export function tokenSessionState({ user, token = {}, profileGeneration }) {
  if (user?.isAnonymous) return 'anonymous';
  if (token.admin === true) return 'admin';
  if (token.candidateSession !== true || !validGeneration(token.sessionGeneration)) return 'bootstrap';
  return validGeneration(profileGeneration) && token.sessionGeneration === profileGeneration
    ? 'current'
    : 'displaced';
}

export function describeDeviceLabel(navigatorLike = {}) {
  const userAgent = String(navigatorLike.userAgent ?? '');
  const platform = String(navigatorLike.platform ?? '');
  let os = 'Device';
  if (/Android/i.test(userAgent)) os = 'Android';
  else if (/iPhone|iPod/i.test(userAgent + platform)) os = 'iPhone';
  else if (/iPad/i.test(userAgent + platform)) os = 'iPad';
  else if (/Windows/i.test(userAgent + platform)) os = 'Windows';
  else if (/Mac/i.test(userAgent + platform)) os = 'Mac';
  else if (/Linux/i.test(userAgent + platform)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(userAgent)) browser = 'Edge';
  else if (/Firefox\//i.test(userAgent)) browser = 'Firefox';
  else if (/Chrome\//i.test(userAgent) && !/Edg\//i.test(userAgent)) browser = 'Chrome';
  else if (/Safari\//i.test(userAgent)) browser = 'Safari';
  return `${os} · ${browser}`;
}

export function classifySessionFailure({ error, checkResult }) {
  if (checkResult?.state === 'displaced') return 'displaced';
  const code = String(error?.code ?? '').split('/').pop();
  if (['unavailable', 'deadline-exceeded', 'network-request-failed'].includes(code)
    || (error instanceof TypeError && /fetch|network/i.test(error.message))) {
    return 'retryable';
  }
  return 'other';
}
