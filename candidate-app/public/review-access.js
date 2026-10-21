const TRANSIENT_CODES = new Set(['unavailable', 'deadline-exceeded', 'cancelled', 'unknown', 'internal']);

export function categoryPoolsFromTrack(track) {
  const source = track?.categoryBankCounts && typeof track.categoryBankCounts === 'object'
    ? track.categoryBankCounts
    : track?.categoryQuotas;
  if (!source || typeof source !== 'object') return new Map();
  return new Map(Object.entries(source)
    .map(([category, count]) => [category, Number(count)])
    .filter(([category, count]) => category && Number.isInteger(count) && count > 0));
}

export async function retryTransientRead(operation, { attempts = 3, delayMs = 400 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const code = String(error?.code || '').replace(/^firestore\//, '');
      if (!TRANSIENT_CODES.has(code) || attempt === attempts) throw error;
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
  throw lastError;
}
