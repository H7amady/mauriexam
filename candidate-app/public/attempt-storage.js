// Private copies are opt-in. IndexedDB transactions provide cross-tab CAS;
// a stale tab must reload instead of overwriting a newer snapshot.
export function deadlineOf(data) {
  const start = typeof data.startedAt?.toMillis === 'function' ? data.startedAt.toMillis()
    : data.startedAt instanceof Date ? data.startedAt.getTime() : data.startedAt;
  if (!Number.isFinite(start) || start <= 0 || !Number.isFinite(data.timeLimitMinutes) || data.timeLimitMinutes <= 0) {
    throw new Error('invalid-deadline');
  }
  return start + data.timeLimitMinutes * 60000;
}

/**
 * Corrects a computed `deadlineOf`-style deadline for a device clock that's
 * badly wrong (operator report, 2026-09-16: some iPhone candidates saw a
 * brand-new exam auto-finish before they could answer anything). The whole
 * draw-and-load flow for a *freshly created* Attempt takes seconds, never
 * anywhere near a real `timeLimitMinutes` (measured in hours) — so if the
 * deadline already looks passed the instant it's computed, the far more
 * likely explanation is this device's own `Date.now()` disagreeing with the
 * server's than a legitimately elapsed exam. Only ever applies when
 * `freshlyStarted` is true: a genuine resume with an already-past deadline
 * is the real, intended end of a returning Candidate's time and must stay
 * exactly as computed. A small, expected processing delay that still leaves
 * real time on the clock (endTime still in the future) is left alone too —
 * this only kicks in once the raw computation already looks expired.
 *
 * @param {number} endTime the deadline `deadlineOf` computed, in epoch ms.
 * @param {number} timeLimitMinutes
 * @param {boolean} freshlyStarted
 * @param {number} [now]
 * @returns {number} `endTime`, or a fresh full-duration deadline from `now`.
 */
export function correctForClockSkew(endTime, timeLimitMinutes, freshlyStarted, now = Date.now()) {
  return (freshlyStarted && endTime <= now) ? now + timeLimitMinutes * 60000 : endTime;
}

export function snapshotOf(uid, attemptId, data) {
  if (!uid || data.candidateUid !== uid || !attemptId || !data.trackId || !Array.isArray(data.questions) || !data.questions.length) throw new Error('invalid-owner');
  const deadline = deadlineOf(data);
  const plain = JSON.parse(JSON.stringify({ ...data, startedAt: deadline - data.timeLimitMinutes * 60000 }));
  return { version: 1, uid, trackId: data.trackId, attemptId, data: plain, deadline,
    baseAnswers: plain.answers || {}, dirty: false, pending: false, revision: 0 };
}

export function validateSnapshot(value, uid) {
  if (!value || value.version !== 1 || value.uid !== uid || value.data?.candidateUid !== uid || value.trackId !== value.data.trackId || !value.attemptId || !Array.isArray(value.data.questions) || !value.data.questions.length || deadlineOf(value.data) !== value.deadline || !Number.isInteger(value.revision)) throw new Error('invalid-snapshot');
  return value;
}

export function createAttemptStorage(indexedDB) {
  let opened;
  function open() {
    try { if (indexedDB === undefined) indexedDB = globalThis.indexedDB; }
    catch { return Promise.reject(new Error('storage-unavailable')); }
    if (!indexedDB) return Promise.reject(new Error('storage-unavailable'));
    return opened ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('mauriexam-private-v1', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('attempts', { keyPath: 'key' });
        request.result.createObjectStore('meta');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('storage-blocked'));
    });
  }
  async function transaction(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['attempts', 'meta'], mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('storage-conflict'));
      action(tx.objectStore('attempts'), tx.objectStore('meta'), value => { result = value; }, tx);
    });
  }
  const keyOf = s => JSON.stringify([s.uid, s.trackId, s.attemptId]);
  return {
    async setOwner(uid) {
      return transaction('readwrite', (attempts, meta) => {
        const req = meta.get('owner');
        req.onsuccess = () => {
          if (req.result !== uid) { attempts.clear(); meta.clear(); }
          meta.put(uid, 'owner');
        };
      });
    },
    async trust(uid) { return transaction('readwrite', (_, meta, done, tx) => {
      const req = meta.get('owner'); req.onsuccess = () => { if (req.result !== uid) return tx.abort(); meta.put(true, 'trusted'); done(true); };
    }); },
    async list(uid) { return transaction('readonly', (attempts, meta, done) => {
      const owner = meta.get('owner'); owner.onsuccess = () => {
        if (owner.result !== uid) return done([]);
        const req = attempts.getAll(); req.onsuccess = () => done(req.result.flatMap(s => {
          try { return s.uid === uid ? [validateSnapshot(s, uid)] : []; }
          catch { return []; } // A malformed record must not hide other attempts.
        }));
      };
    }); },
    async isTrusted(uid) { return transaction('readonly', (_, meta, done) => {
      const owner = meta.get('owner'); owner.onsuccess = () => {
        if (owner.result !== uid) return done(false);
        const req = meta.get('trusted'); req.onsuccess = () => done(req.result === true);
      };
    }); },
    async save(snapshot, expectedRevision = null) {
      validateSnapshot(snapshot, snapshot.uid);
      return transaction('readwrite', (attempts, meta, done, tx) => {
        const owner = meta.get('owner'); owner.onsuccess = () => {
          if (owner.result !== snapshot.uid) return tx.abort();
          const trusted = meta.get('trusted'); trusted.onsuccess = () => {
            if (!trusted.result) return tx.abort();
            const key = keyOf(snapshot), req = attempts.get(key);
            req.onsuccess = () => {
              if ((req.result?.revision ?? null) !== expectedRevision) return tx.abort();
              const saved = { ...snapshot, key, revision: (expectedRevision ?? 0) + 1 };
              attempts.put(saved); done(saved);
            };
          };
        };
      });
    },
    async clear() { return transaction('readwrite', (attempts, meta) => { attempts.clear(); meta.clear(); }); },
  };
}

export const attemptStorage = createAttemptStorage();
