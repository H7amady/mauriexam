import { deadlineOf } from './attempt-storage.js';

export function isTransientError(error) {
  return ['unavailable', 'deadline-exceeded', 'aborted', 'network-request-failed'].includes(error?.code?.split('/').pop())
    || (error instanceof TypeError && /fetch|network/i.test(error.message));
}

const canonical = value => JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

// Local edits never wait for a server acknowledgment. Only local storage
// transactions are serialized; synchronization captures a version and then
// acknowledges that version without discarding edits made during the request.
export function createAttemptSync({ snapshot, storage, trusted = false, commit, online = () => navigator.onLine, onState = () => {}, retryDelays = [1000, 3000, 10000] }) {
  let state = structuredClone(snapshot), tail = Promise.resolve(), flight = null, stopped = false, conflict = false;
  let acknowledged = false, retryTimer = null, retries = 0;
  const emit = (error) => { if (!stopped) onState({ snapshot: state, trusted, conflict, acknowledged, error }); };
  const cancelRetry = () => { clearTimeout(retryTimer); retryTimer = null; };
  const enqueue = task => { const next = tail.then(task); tail = next.catch(() => {}); return next; };
  async function persist(next) {
    if (canonical(next) === canonical(state)) { emit(); return; }
    if (trusted) {
      try { next = await storage.save(next, state.revision || null); }
      catch (error) {
        // CAS failures lock this tab; other failures retain the interaction in
        // memory and explicitly stop claiming durable local storage.
        if (error.message === 'storage-conflict' || error.name === 'AbortError') { conflict = 'local'; cancelRetry(); emit(error); throw error; }
        trusted = false;
        state = next; emit(error); return;
      }
    }
    state = next; emit();
  }
  async function sync(automatic = false) {
    if (flight) return flight;
    // Only 'local' (another tab on this device already owns the record)
    // actually blocks syncing — a 'remote' conflict is only ever a
    // *regular in-progress answer-save's* divergence now (see
    // commitAttemptSnapshot's own doc for why a final submit no longer hits
    // this at all); refusing to even try syncing again would make the
    // candidate's own "finish" click permanently unable to reach that
    // already-safe path.
    if (!online() || stopped || conflict === 'local') { emit(); return; }
    cancelRetry();
    if (!automatic) retries = 0;
    flight = (async () => {
      await tail;
      while (!stopped && conflict !== 'local' && online()) {
        const sent = structuredClone(state);
        // Even a clean snapshot must reconcile remote completion/changes.
        const remote = await commit(sent);
        await enqueue(async () => {
          if (stopped) return;
          acknowledged = true;
          if (remote.status === 'completed') {
            await persist({ ...state, data: remote, baseAnswers: remote.answers || {}, dirty: false, pending: false });
            return;
          }
          const unchanged = JSON.stringify(state.data.answers) === JSON.stringify(sent.data.answers);
          await persist({ ...state, data: { ...state.data, ...remote, answers: unchanged ? remote.answers : state.data.answers },
            baseAnswers: remote.answers || {}, dirty: !unchanged });
        });
        if (!state.dirty && !state.pending) break;
      }
    })().catch(error => {
      if (error.message === 'remote-conflict') conflict = 'remote';
      if (!stopped && !conflict && online() && (state.dirty || state.pending) && isTransientError(error) && retries < retryDelays.length) {
        retryTimer = setTimeout(() => { retryTimer = null; void sync(true).catch(() => {}); }, retryDelays[retries++]);
        retryTimer.unref?.();
      }
      emit(error); throw error;
    }).finally(() => { flight = null; });
    return flight;
  }
  return {
    get snapshot() { return state; },
    get trusted() { return trusted; },
    get acknowledged() { return acknowledged; },
    async edit(questionId, optionIds) {
      await enqueue(async () => {
        if (stopped || conflict || state.pending || state.data.status !== 'in_progress' || Date.now() >= deadlineOf(state.data)) throw new Error('attempt-locked');
        const question = state.data.questions.find(q => q.questionId === questionId);
        if (!question || optionIds.some(id => !question.options.some(o => o.optionId === id))) throw new Error('invalid-answer');
        await persist({ ...state, data: { ...state.data, answers: { ...state.data.answers, [questionId]: [...optionIds] } }, dirty: true });
      });
      void sync().catch(() => {});
    },
    async enableStorage() {
      await enqueue(async () => {
        await storage.trust(state.uid);
        state = await storage.save(state, state.revision || null);
        trusted = true; emit();
      });
    },
    async submit() {
      await enqueue(() => {
        // Same reasoning as `sync`'s own guard: only 'local' blocks a
        // submit attempt outright. A 'remote' conflict must still be able
        // to reach `sync`/`commit`, since that's the only path that can
        // ever actually resolve it (commitAttemptSnapshot lets a pending
        // commit through regardless).
        if (stopped || conflict === 'local') throw new Error('attempt-locked');
        return persist({ ...state, pending: true });
      });
      await sync();
    },
    async useServerVersion() {
      if (stopped || conflict !== 'remote' || !online()) throw new Error('attempt-locked');
      // Read-only reconciliation. Keep local work intact until this succeeds
      // and the candidate's explicit choice can be durably recorded.
      const remote = await commit({ ...state, dirty: false, pending: false });
      await enqueue(async () => {
        if (stopped) return;
        await persist({ ...state, data: remote, baseAnswers: remote.answers || {}, dirty: false,
          pending: remote.status === 'completed' ? false : state.pending || Date.now() >= deadlineOf(remote) });
        conflict = false; acknowledged = true; emit();
      });
      if (state.pending) await sync();
    },
    sync,
    async stopForDisplacement() {
      // Freeze first so no new edit/submit/retry can enter while the last
      // already-serialized local write finishes. Never clear the snapshot:
      // the replacement device may need the latest durable local state if
      // this tab had not yet reached Firestore.
      stopped = true;
      cancelRetry();
      await tail;
    },
    stop() { stopped = true; cancelRetry(); },
  };
}
