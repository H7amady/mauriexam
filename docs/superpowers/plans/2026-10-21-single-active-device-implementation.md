# Single Active Device Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce one active device per candidate account while allowing automatic device transfer and resumption of synchronized attempts.

**Architecture:** A callable Cloud Function advances a per-candidate session generation and returns a custom Firebase token containing that generation. Firestore rules compare the token generation with the candidate profile, while shared candidate-client code handles bootstrap login, persistent custom sessions, displacement detection, and friendly sign-out.

**Tech Stack:** Firebase Auth custom tokens, Cloud Functions v2 callable functions, Firestore transactions and Security Rules, Firebase Web SDK 10.14.1, Node.js 20 tests, Firebase Local Emulator Suite.

**Spec:** `docs/superpowers/specs/2026-10-21-single-active-device-design.md`

## Global Constraints

- One candidate account has exactly one current device session; the newest successful claim replaces the previous one.
- Device changes are automatic and require no administrator approval or confirmation prompt.
- Same-device reload and browser restart must reuse the persisted custom-token session without advancing the generation.
- Anonymous trials and administrators retain their current access.
- Protected content must never open under the temporary password-authenticated bootstrap session.
- Resume an unfinished attempt only from the latest server-synchronized state; never invent missing offline answers.
- Store only a random installation ID and sanitized device label; never collect a hardware identifier or fingerprint.
- Limit each candidate to 12 successful session claims per fixed 10-minute window beginning with its first claim; return `resource-exhausted` without advancing generation after that limit.
- Roll out functions first, compatible clients second, and strict Firestore rules last.

## Review Focus

- Two nearly simultaneous device claims: exactly one final generation must win, and only its token may access protected data.
- A persisted legacy password session after client deployment: it must upgrade automatically rather than strand the candidate.
- A Firestore permission error caused by expiry or malformed data: it must not be mislabeled as a device takeover.
- An old device reconnecting with dirty offline answers: it must preserve the local snapshot but be unable to overwrite the server attempt.
- A service-worker-controlled old client during staged rollout: rules enforcement must wait until the claim-capable client has propagated.

---

## File Structure

- `functions/candidate-session.js` — pure validation, generation advancement, token-claim construction, and dependency-injected callable handlers.
- `functions/index.js` — Firebase callable exports and Admin SDK adapters for claim, check, and admin reset.
- `candidate-app/public/candidate-session-core.js` — pure startup, error-classification, device-label, and token-claim decisions.
- `candidate-app/public/candidate-session.js` — Auth/Functions/browser boundary for installation identity, claiming, persistence validation, and displacement monitoring.
- `candidate-app/public/status.js` — upgrades password login and legacy persisted sessions before rendering protected account content.
- `candidate-app/public/session-guard.js` — shared page bootstrap that blocks protected pages until a valid current candidate session is established.
- `candidate-app/public/{exam,review,revision,results}.js` — install the shared guard and route confirmed displacement through the common handler.
- `candidate-app/public/i18n-core.js` — Arabic/French messages for claim retry and confirmed displacement.
- `candidate-app/public/sw.js` — cache the new session modules under a new shell release.
- `firestore.rules` — enforce matching candidate-session generations on protected candidate paths.
- `admin-app/public/admin-core.js`, `admin-app/public/admin.js`, `admin-app/public/index.html` — display active device metadata and invoke forced reset.
- `test/candidate-session.test.mjs` — pure server/client session behavior.
- `test/single-device-session.test.mjs` — Auth/Functions/Firestore emulator takeover and rules coverage.
- `test/auth-persistence-browser.test.mjs`, `test/seo.test.mjs`, `test/admin-candidate-profile.test.mjs` — static integration and UI-contract coverage.

### Task 1: Pure Session Domain Contracts

**Files:**
- Create: `functions/candidate-session.js`
- Create: `candidate-app/public/candidate-session-core.js`
- Create: `test/candidate-session.test.mjs`

**Interfaces:**
- Produces: `normalizeGeneration(value): number`, `sanitizeDeviceMetadata(input): { deviceId, deviceLabel }`, `buildCandidateTokenClaims(generation): object`.
- Produces: `tokenSessionState({ user, token, profileGeneration }): 'anonymous'|'admin'|'bootstrap'|'current'|'displaced'`.
- Produces: `describeDeviceLabel(navigatorLike): string` and `classifySessionFailure({ error, checkResult }): 'displaced'|'retryable'|'other'`.

- [ ] **Step 1: Write failing server-domain tests**

  Add tests asserting missing generation normalizes to `0`, valid non-negative integers are retained, malformed/negative values normalize to `0`, metadata is length-limited and control characters removed, generation `7` produces `{ candidateSession: true, sessionGeneration: 7 }`, and the 10-minute/12-claim limiter resets only after its fixed window ends.

- [ ] **Step 2: Write failing client-domain tests**

  Add tests asserting anonymous/admin states bypass candidate enforcement, a password token without claims is `bootstrap`, equal generations are `current`, unequal generations are `displaced`, and network/ordinary permission errors are not called displacement without a confirmed check result.

- [ ] **Step 3: Run the focused test and confirm RED**

  Run: `node --test test/candidate-session.test.mjs`

  Expected: FAIL because both session modules are absent.

- [ ] **Step 4: Implement the pure interfaces**

  Keep server code independent of Firebase through dependency injection. Cap `deviceId` at 128 characters and `deviceLabel` at 80 characters; reject an empty sanitized device ID. Client device labels may use only broad OS/browser names.

- [ ] **Step 5: Run the focused test and confirm GREEN**

  Run: `node --test test/candidate-session.test.mjs`

  Expected: all session-domain tests pass.

- [ ] **Step 6: Commit**

  Run: `git add functions/candidate-session.js candidate-app/public/candidate-session-core.js test/candidate-session.test.mjs && git commit -m "feat: add candidate session domain contracts"`

### Task 2: Trusted Session Claim Functions

**Files:**
- Modify: `functions/candidate-session.js`
- Modify: `functions/index.js`
- Modify: `functions/package.json`
- Modify: `test/candidate-session.test.mjs`
- Create: `test/single-device-session.test.mjs`

**Interfaces:**
- Consumes: Task 1 normalization, sanitization, and claim construction.
- Produces: callable `claimCandidateSession({ deviceId, deviceLabel }) -> { customToken, generation }`.
- Produces: callable `checkCandidateSession() -> { state: 'current'|'displaced', generation }`.
- Produces: admin callable `resetCandidateSession({ candidateUid }) -> { generation }`.

- [ ] **Step 1: Add failing dependency-injected handler tests**

  Assert a non-anonymous authenticated candidate advances `0 -> 1`, records server-owned audit fields, and receives a token for generation 1. Assert anonymous callers, missing profiles, invalid metadata, the thirteenth claim inside 10 minutes, and non-admin reset callers are rejected with stable error codes. Assert `checkCandidateSession` returns `displaced` only for a generation mismatch.

- [ ] **Step 2: Run the handler tests and confirm RED**

  Run: `node --test test/candidate-session.test.mjs`

  Expected: FAIL because handler factories are absent.

- [ ] **Step 3: Implement handler factories in `functions/candidate-session.js`**

  Add `createClaimCandidateSession(deps)`, `createCheckCandidateSession(deps)`, and `createResetCandidateSession(deps)`. The claim adapter must use a Firestore transaction, increment the current normalized generation, move `activeSessionClaimedAt` to `previousSessionClaimedAt`, update the fixed 12-per-10-minute claim window, and create the custom token only after the transaction commits.

- [ ] **Step 4: Export Firebase callable adapters from `functions/index.js`**

  Use `onCall`, `getAuth().createCustomToken`, and Admin Firestore transactions. Preserve existing `createCandidate` and `startTrial` behavior. Limit claim/check callable inputs and return values to the documented interfaces.

- [ ] **Step 5: Add emulator tests for atomic takeover**

  In `test/single-device-session.test.mjs`, create one candidate, claim from simulated device A, claim from B, and assert the profile generation and token claims advance monotonically. Include concurrent claims and assert unique sequential generations with the final stored generation equal to the largest issued generation.

- [ ] **Step 6: Run Functions/Auth/Firestore emulator verification**

  Run: `npx firebase emulators:exec --only auth,firestore,functions "node --test test/single-device-session.test.mjs"`

  Expected: all callable and concurrency tests pass.

- [ ] **Step 7: Commit**

  Run: `git add functions/candidate-session.js functions/index.js functions/package.json test/candidate-session.test.mjs test/single-device-session.test.mjs && git commit -m "feat: issue exclusive candidate sessions"`

### Task 3: Candidate Login Upgrade and Persistent Session Reuse

**Files:**
- Create: `candidate-app/public/candidate-session.js`
- Create: `candidate-app/public/session-guard.js`
- Modify: `candidate-app/public/trial-functions.js`
- Modify: `candidate-app/public/status.js`
- Modify: `candidate-app/public/i18n-core.js`
- Modify: `candidate-app/public/sw.js`
- Modify: `test/candidate-session.test.mjs`
- Modify: `test/auth-persistence-browser.test.mjs`
- Modify: `test/seo.test.mjs`

**Interfaces:**
- Consumes: Task 1 client decisions and Task 2 callable contracts.
- Produces: `claimCurrentCandidateSession({ auth, functions, deviceStore }): Promise<User>`.
- Produces: `ensureCurrentCandidateSession({ auth, functions }): Promise<'anonymous'|'admin'|'current'>`.
- Produces: `installCandidateSessionGuard(options): { stop(): void, checkNow(): Promise<void> }`.

- [ ] **Step 1: Add failing login-upgrade tests**

  Test that a password-authenticated candidate calls claim once and exchanges the returned token with `signInWithCustomToken`; a persisted token with `candidateSession: true` does not claim again; a legacy persisted password token upgrades once; anonymous/admin users bypass; and failed claim/token exchange never reports `current`.

- [ ] **Step 2: Add failing installation/device-label tests**

  Test stable random installation ID reuse from local storage, safe regeneration when storage is blocked/corrupt, and broad labels without full user-agent or fingerprint data.

- [ ] **Step 3: Run focused tests and confirm RED**

  Run: `node --test test/candidate-session.test.mjs test/auth-persistence-browser.test.mjs`

  Expected: FAIL because the client boundary and guard are absent.

- [ ] **Step 4: Implement the callable/browser boundary**

  Reuse the existing `functions` instance from `trial-functions.js`. Store the installation ID under `mauriexam-device-id`. Await `getIdTokenResult(true)` after custom-token sign-in before returning success.

- [ ] **Step 5: Integrate the account login flow**

  In `status.js`, after `signInWithEmailAndPassword`, claim and exchange before clearing the password or rendering activations. In `onAuthStateChanged`, upgrade non-anonymous/non-admin legacy tokens before `refreshStatus`. Prevent re-entrant auth callbacks during the exchange with one shared in-flight promise.

- [ ] **Step 6: Add precise localized errors**

  Add Arabic/French keys for claim retry, session setup failure, and confirmed displacement. Map network failures to retryable connection text; never map `permission-denied` alone to displacement.

- [ ] **Step 7: Cache the new modules under a bumped shell release**

  Add both modules to `sw.js`, bump `RELEASE`, and leave `FORCE_TAKEOVER = false` so an active exam is not interrupted by routine deployment.

- [ ] **Step 8: Run focused tests and confirm GREEN**

  Run: `node --test test/candidate-session.test.mjs test/auth-persistence-browser.test.mjs test/i18n.test.mjs test/seo.test.mjs`

  Expected: all focused tests pass.

- [ ] **Step 9: Commit**

  Run: `git add candidate-app/public/candidate-session-core.js candidate-app/public/candidate-session.js candidate-app/public/session-guard.js candidate-app/public/trial-functions.js candidate-app/public/status.js candidate-app/public/i18n-core.js candidate-app/public/sw.js test/candidate-session.test.mjs test/auth-persistence-browser.test.mjs test/seo.test.mjs && git commit -m "feat: upgrade candidate login to exclusive sessions"`

### Task 4: Protected-Page Displacement and Attempt Safety

**Files:**
- Modify: `candidate-app/public/session-guard.js`
- Modify: `candidate-app/public/exam.js`
- Modify: `candidate-app/public/review.js`
- Modify: `candidate-app/public/revision.js`
- Modify: `candidate-app/public/results.js`
- Modify: `candidate-app/public/attempt-sync.js`
- Modify: `test/candidate-session.test.mjs`
- Modify: `test/offline.test.mjs`
- Modify: `test/exam.test.mjs`

**Interfaces:**
- Consumes: Task 3 `installCandidateSessionGuard` and Task 2 `checkCandidateSession`.
- Produces: shared confirmed-displacement handling on every paid candidate page.
- Produces: `attemptSync.stopForDisplacement(): Promise<void>` preserving local data without further commits.

- [ ] **Step 1: Add failing guard tests**

  Assert `checkNow` runs on startup, `online`, `visibilitychange` to visible, and a bounded periodic interval. Assert a confirmed `displaced` result stops protected work, preserves local storage, signs out, and navigates to the account page with a displacement marker. Assert network and unrelated permission failures remain retryable/non-destructive.

- [ ] **Step 2: Add failing attempt-sync tests**

  Assert displacement stops retries and remote commits, retains dirty/pending local snapshots, cannot submit, and cannot delete the local snapshot. Assert ordinary transient errors retain current retry behavior.

- [ ] **Step 3: Run focused tests and confirm RED**

  Run: `node --test test/candidate-session.test.mjs test/offline.test.mjs test/exam.test.mjs`

  Expected: FAIL on the new guard and displacement assertions.

- [ ] **Step 4: Implement shared guard behavior**

  Check at a 30-second interval plus lifecycle events. Use `checkCandidateSession` after a protected operation receives permission denial; sign out only when the callable confirms `displaced`. Redirect to `index.html?session=displaced` and let `status.js` render the dedicated message.

- [ ] **Step 5: Integrate protected pages**

  Install the guard before paid data loading in exam, chapter review, revision, and results pages. Anonymous trial/sample flows must bypass it. Ensure page-specific Firestore error callbacks consult the guard rather than replacing displacement with a generic error.

- [ ] **Step 6: Preserve local attempts on displacement**

  Extend attempt sync with an explicit stop reason that cancels retry timers and prevents commits/submission without clearing IndexedDB. Do not attempt a final write after the server has confirmed displacement.

- [ ] **Step 7: Run focused tests and confirm GREEN**

  Run: `node --test test/candidate-session.test.mjs test/offline.test.mjs test/exam.test.mjs`

  Expected: all guard, offline, and attempt tests pass.

- [ ] **Step 8: Commit**

  Run: `git add candidate-app/public/session-guard.js candidate-app/public/exam.js candidate-app/public/review.js candidate-app/public/revision.js candidate-app/public/results.js candidate-app/public/attempt-sync.js test/candidate-session.test.mjs test/offline.test.mjs test/exam.test.mjs && git commit -m "feat: disconnect displaced candidate devices"`

### Task 5: Strict Firestore Session Enforcement

**Files:**
- Modify: `firestore.rules`
- Modify: `test/single-device-session.test.mjs`
- Modify: `test/activation.test.mjs`
- Modify: `test/exam.test.mjs`
- Modify: `test/revision.test.mjs`
- Modify: `test/sample-mvp.test.mjs`
- Modify: `test/trial-policy.test.mjs`

**Interfaces:**
- Consumes: Task 2 token claim `{ candidateSession: true, sessionGeneration: integer }`.
- Produces: rules helper `hasCurrentCandidateSession(uid)` used in addition to existing access predicates.

- [ ] **Step 1: Add failing rules tests for protected paths**

  Assert current-generation candidate access succeeds for profile, activation, paid questions, attempts, and revision sheets. Assert stale generation and bootstrap tokens fail every protected operation. Assert public tracks, sample-eligible questions, anonymous trial attempts, and admin operations retain their established access.

- [ ] **Step 2: Add stale-attempt-write tests**

  Create an in-progress attempt under generation 1, advance profile to generation 2, then assert generation 1 cannot save answers, finish, decrement credits, or overwrite the completed result produced by generation 2.

- [ ] **Step 3: Run emulator rules tests and confirm RED**

  Run: `npx firebase emulators:exec --only auth,firestore "node --test test/single-device-session.test.mjs test/activation.test.mjs test/exam.test.mjs test/revision.test.mjs test/sample-mvp.test.mjs test/trial-policy.test.mjs"`

  Expected: new stale/bootstrap assertions fail before rule enforcement is added.

- [ ] **Step 4: Implement `hasCurrentCandidateSession(uid)`**

  Require a signed-in non-anonymous owner, `candidateSession == true`, integer token generation, existing profile, and equality with the profile generation. Preserve `isAdmin()` and the exact existing trial/sample/public exceptions.

- [ ] **Step 5: Apply it to protected candidate rules**

  Add the predicate to candidate profile/activation reads, paid question reads, candidate attempts, revision sheets, and private candidate-owned question-bank reads. Do not replace existing owner, activation, shape, credit, or immutability checks.

- [ ] **Step 6: Update existing authenticated test contexts**

  Candidate contexts must include matching session claims and candidate profile generations where their purpose is unrelated to session enforcement. Keep explicit bootstrap/stale contexts only in the new session suite.

- [ ] **Step 7: Run emulator rules tests and confirm GREEN**

  Run the command from Step 3.

  Expected: all listed emulator suites pass.

- [ ] **Step 8: Commit**

  Run: `git add firestore.rules test/single-device-session.test.mjs test/activation.test.mjs test/exam.test.mjs test/revision.test.mjs test/sample-mvp.test.mjs test/trial-policy.test.mjs && git commit -m "feat: enforce current candidate sessions in firestore"`

### Task 6: Administrator Visibility and Forced Reset

**Files:**
- Modify: `admin-app/public/admin-core.js`
- Modify: `admin-app/public/admin.js`
- Modify: `admin-app/public/index.html`
- Modify: `test/admin-candidate-profile.test.mjs`
- Modify: `test/candidate-session.test.mjs`

**Interfaces:**
- Consumes: Task 2 `resetCandidateSession` callable and candidate profile metadata.
- Produces: profile display of device label/claim time and a deliberate `force logout` admin action.

- [ ] **Step 1: Add failing admin rendering tests**

  Assert a profile with session metadata shows the sanitized device label and latest claim time; a legacy profile shows a neutral “no active device information” state; raw installation ID is never rendered.

- [ ] **Step 2: Add failing reset interaction tests**

  Assert reset requires explicit confirmation, calls `resetCandidateSession` with the selected UID, refreshes the profile, and reports success/failure without altering track activations or attempt credits.

- [ ] **Step 3: Run focused tests and confirm RED**

  Run: `node --test test/admin-candidate-profile.test.mjs test/candidate-session.test.mjs`

  Expected: FAIL because device metadata and reset controls are absent.

- [ ] **Step 4: Implement admin profile support**

  Extend the existing candidate lookup to carry session metadata, add a compact read-only row, and call the trusted reset function. Do not grant direct client writes to generation fields.

- [ ] **Step 5: Run focused tests and confirm GREEN**

  Run the command from Step 3.

  Expected: all admin/session tests pass.

- [ ] **Step 6: Commit**

  Run: `git add admin-app/public/admin-core.js admin-app/public/admin.js admin-app/public/index.html test/admin-candidate-profile.test.mjs test/candidate-session.test.mjs && git commit -m "feat: add candidate session support controls"`

### Task 7: Full Verification and Staged Production Rollout

**Files:**
- Modify only if verification exposes a defect in files owned by Tasks 1–6.

**Interfaces:**
- Consumes: all preceding tasks.
- Produces: verified production rollout without a legacy-session lockout window.

- [ ] **Step 1: Run syntax and diff checks**

  Run `node --check` for every changed JavaScript file, then `git diff --check`.

  Expected: zero syntax errors and zero whitespace errors.

- [ ] **Step 2: Run the complete suite with emulators**

  Run: `npx firebase emulators:exec --only auth,firestore,functions "npm test"`

  Expected: zero test failures, including session, existing candidate, admin, trial, and offline suites.

- [ ] **Step 3: Deploy callable functions only**

  Run: `npx firebase deploy --only functions:claimCandidateSession,functions:checkCandidateSession,functions:resetCandidateSession --project mauriexam`

  Verify all three callable endpoints are active before changing clients.

- [ ] **Step 4: Deploy claim-capable candidate and admin clients**

  Run: `npx firebase deploy --only hosting:candidate,hosting:admin --project mauriexam`

  Verify a legacy persisted candidate upgrades, a fresh login claims a session, an attempt resumes, and anonymous trial/admin paths still work. Do not deploy strict rules yet.

- [ ] **Step 5: Allow service-worker propagation**

  Confirm the new release is served live and test with a fully closed/reopened browser. Keep rules compatible until this check passes; do not use forced service-worker takeover during an active exam period.

- [ ] **Step 6: Deploy strict Firestore rules**

  Run: `npx firebase deploy --only firestore:rules --project mauriexam`

  Immediately test device A login, device B takeover, rejection of A, and resume on B with a dedicated test candidate.

- [ ] **Step 7: Verify production recovery paths**

  Confirm forced admin reset, login after reset, network-error copy, displaced copy in Arabic/French, and preservation of a displaced device's local attempt snapshot.

- [ ] **Step 8: Commit any verification-only corrections**

  If verification required changes, commit only those verified corrections with `fix: harden candidate session rollout`. Never commit emulator artifacts or credentials.
