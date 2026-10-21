// Capability warning only. Firebase continues to manage credentials and its
// own persistence hierarchy; this module never reads or stores auth tokens.
export async function canRememberLogin(env = globalThis) {
  try {
    const key = `mauriexam-storage-probe-${Date.now()}`;
    env.localStorage.setItem(key, '1');
    const works = env.localStorage.getItem(key) === '1';
    env.localStorage.removeItem(key);
    if (works) return true;
  } catch { /* IndexedDB may still be available. */ }
  return new Promise(resolve => {
    let settled = false;
    const finish = value => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const timer = setTimeout(() => finish(false), 2500);
    try {
      const name = `mauriexam-auth-probe-${Date.now()}-${Math.random()}`;
      const request = env.indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('probe');
      request.onerror = request.onblocked = () => finish(false);
      request.onsuccess = () => {
        const db = request.result;
        const cleanup = value => {
          db.close();
          try { env.indexedDB.deleteDatabase(name); } catch { /* Probe data only. */ }
          finish(value);
        };
        try {
          const tx = db.transaction('probe', 'readwrite');
          tx.objectStore('probe').put('1', 'test');
          tx.oncomplete = () => cleanup(true);
          tx.onabort = tx.onerror = () => cleanup(false);
        } catch { cleanup(false); }
      };
    } catch { finish(false); }
  });
}
