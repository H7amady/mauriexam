# Single Active Device per Candidate Account

## Purpose

Reduce paid-account sharing without adding friction to legitimate candidates who change phones or browsers. A candidate may move the account to another device at any time, but only the most recently claimed device may use protected candidate content.

## Product Contract

- A candidate account has exactly one active device session at a time.
- Signing in on a new device automatically replaces the previous session; no administrator approval or confirmation screen is required.
- Reopening the app on the current device preserves the login and does not create a new session claim.
- A displaced device is signed out when the app detects that its session is no longer current.
- An unfinished attempt can be resumed on the new device from the latest answers synchronized to Firestore.
- Anonymous trials and administrator sessions are unaffected.
- The product does not promise recovery of answers entered only into an offline device and never synchronized.

## Recommended Architecture

Use a server-issued candidate session generation enforced by Firestore Security Rules.

Each candidate profile contains an integer `sessionGeneration`. After ordinary password authentication, the candidate app calls a protected callable Cloud Function named `claimCandidateSession`. The function verifies that the caller is a non-anonymous candidate, atomically increments the profile generation, records limited audit metadata, and returns a Firebase custom token containing the new generation. The client signs in with that custom token before opening protected content.

Firestore Security Rules compare `request.auth.token.sessionGeneration` with the current candidate profile generation. When another device claims the account, the stored generation advances and the previous token no longer authorizes protected reads or writes. This makes enforcement independent of the old client interface and prevents an old open tab from continuing to query paid data. A second protected callable, `checkCandidateSession`, may compare the caller's token generation with the trusted profile and return only `current` or `displaced`; it exists solely to distinguish takeover from an ordinary network or permission error after Firestore access has closed.

Client-side device listeners remain useful for immediate, friendly UX, but are not the security boundary.

## Data Model

Add these fields to `candidates/{uid}`:

- `sessionGeneration: integer` — monotonically increasing current generation.
- `activeSessionClaimedAt: timestamp` — server time of the latest successful claim.
- `activeSessionDeviceId: string` — random installation identifier generated locally.
- `activeSessionDeviceLabel: string` — short support label such as `Android · Chrome`.
- `previousSessionClaimedAt: timestamp` — optional timestamp retained for support/audit context.

The installation identifier is random and contains no hardware identity. Do not collect IMEI, serial number, advertising ID, contacts, location, or browser fingerprint components.

Legacy profiles may not contain `sessionGeneration`. The claim function treats a missing valid integer as generation zero and writes the first claimed generation atomically. No bulk migration is required.

## Authentication and Claim Flow

### New password login

1. Candidate enters phone number and password through the existing alias-based Firebase Auth flow.
2. Password authentication establishes only a temporary bootstrap session.
3. The app calls `claimCandidateSession` with its installation ID and sanitized device label.
4. The function verifies the authenticated caller and candidate profile, advances the generation transactionally, and creates a custom token containing at least:
   - `candidateSession: true`
   - `sessionGeneration: <new integer>`
5. The function returns the custom token.
6. The app calls `signInWithCustomToken` and waits for the resulting ID token.
7. Only then does the app load protected candidate content.

If claiming or custom-token sign-in fails, the bootstrap session must not be allowed to open protected data. The UI shows a retryable connection error and may repeat the claim without asking for the password again while the bootstrap authentication remains valid.

### Reopening the current device

Firebase persistence restores the custom-token session. The app validates that the current token contains the candidate-session claim and allows normal startup. It must not claim a new generation merely because a page reloads, a tab opens, or the service worker updates.

### Moving to another device

The second device completes the new-login flow and advances the generation. The first device's protected Firestore listeners and operations then fail authorization. Its client calls `checkCandidateSession`; only a confirmed generation mismatch is classified as displacement. It preserves any local attempt snapshot, signs out, and displays the dedicated message:

> تم فتح الحساب على جهاز آخر. يمكنك تسجيل الدخول مجددًا على هذا الجهاز إذا كنت تريد نقل الحساب إليه.

Signing in again on the first device simply claims the next generation and transfers the account back.

## Firestore Enforcement

Introduce a reusable rules predicate for real candidate sessions. Conceptually it requires:

- authenticated, non-anonymous user;
- `request.auth.token.candidateSession == true`;
- integer token generation;
- candidate profile exists; and
- token generation equals `candidates/{uid}.sessionGeneration`.

Apply it to candidate-owned or activation-gated protected paths, including:

- candidate profiles and activations;
- paid question reads;
- attempts, answers, and results;
- revision sheets and other activation-gated learning material.

Preserve existing authorization conditions in addition to the generation check. Session enforcement must not broaden any access.

Explicit exceptions:

- Admin access continues through the existing admin predicate.
- Anonymous trial/sample access keeps its current narrow rules.
- Truly public track catalog and website metadata remain public.

The bootstrap password-authenticated session must have only the minimum access needed to claim a session. Prefer performing the profile lookup and generation update entirely inside the callable function so bootstrap tokens receive no direct paid-data access.

## Attempt Continuity

The existing attempt document remains the cross-device source of truth. The new device uses the normal resume path and receives the latest synchronized questions, answers, timing data, and status.

The old device continues the existing frequent background synchronization until displacement. When it detects replacement, it may make one best-effort final synchronization only if its session is still authorized. It must never delay or reverse the new device's claim. If rejected, it retains the local snapshot and signs out without deleting it.

The new device resumes only from server-confirmed data. It must not infer missing answers from another device. Completed attempts remain immutable under the existing completion and merge protections.

An already-open exam may render from its local snapshot while temporarily offline. If another device claims the account during that period, the offline device cannot know immediately. On reconnection it must be prevented from synchronizing or submitting, then show the displacement message. This temporary offline visibility is an acknowledged limitation; server writes and paid-data refresh remain protected.

## Candidate Experience

- No device-management prompt during normal use.
- No administrator intervention for ordinary phone changes.
- No repeated claims on refresh or browser restart.
- A specific account-moved message replaces generic permission/network errors when displacement is confirmed.
- Genuine connectivity failures remain retryable and must not be mislabeled as account sharing.
- The new device offers the existing resume action when an unfinished attempt exists.

## Administrator Experience

The candidate profile may display:

- current device label;
- latest session claim time; and
- an action to force logout/reset the current session.

The reset action advances the generation without assigning a replacement device. The candidate can subsequently log in normally. Admin tooling must not reveal invasive device information.

## Failure Handling

- **No network during new login:** preserve the bootstrap state briefly and show a retry action; do not open protected content.
- **Claim transaction contention:** retry transactionally; exactly one generation wins and the newest completed claim becomes active.
- **Custom-token exchange failure:** do not expose protected content; retry token exchange or repeat the claim safely.
- **Stale session operation:** fail closed, preserve local attempt data, sign out, and show the displacement message.
- **Ordinary permission denial:** do not automatically label it displacement unless the generation mismatch is established.
- **Malformed legacy generation:** normalize inside the trusted function; rules fail closed until a valid claim completes.
- **Clock differences:** use server timestamps and generation equality, never client time, for enforcement.

## Security and Privacy

The generation and active device metadata are writable only by trusted backend/admin code. Candidates cannot choose or decrement their generation. Device labels are sanitized and length-limited before storage. Callable abuse protections and rate limiting should prevent rapid claim spam, while thresholds must allow a legitimate student to transfer devices without support.

This design limits concurrent account use; it does not prevent two people from deliberately sharing credentials and taking turns sequentially. Stronger identity verification would impose materially greater UX and privacy costs and is outside this feature.

## Testing Strategy

### Unit tests

- Generation advancement from legacy, normal, and malformed profiles.
- Custom-token claim contents.
- Device-label sanitization.
- Client classification of displacement versus connectivity and unrelated permission errors.
- Startup decision: persisted current custom session versus bootstrap claim required.

### Emulator integration tests

- Device A claims generation 1 and reads protected content.
- Device B claims generation 2; B succeeds and A is denied immediately.
- Device A signs in again, claims generation 3, and B is denied.
- Same-device reload retains generation without incrementing it.
- New device resumes the existing in-progress attempt from synchronized answers.
- Displaced device cannot update or complete the attempt.
- Completed attempts remain protected from stale-device writes.
- Anonymous trial access and admin access remain unchanged.
- Candidate token without session claims cannot directly read paid data.
- Legacy candidate obtains the first generation without manual migration.

### Browser checks

- Android Chrome and iPhone Safari persistent login.
- Two physical browsers exchanging account ownership repeatedly.
- Offline old device reconnecting after takeover.
- Clear Arabic and French displacement/error messages.
- Service-worker update does not create a new claim or interrupt an active attempt.

## Rollout

1. Deploy backend function and compatible rules support while retaining a temporary legacy compatibility path.
2. Deploy the candidate client that can claim and persist generated sessions.
3. Verify real logins, attempt resume, trials, and admin operations.
4. Enforce generation matching for all protected candidate paths after the client release has propagated.
5. Remove the temporary compatibility path and monitor displacement/error telemetry.

The staged rollout prevents existing persisted sessions from being locked out before their clients know how to claim a generation.

## Success Criteria

- A newly logged-in device can automatically replace the previous device without administrator help.
- At most one candidate device can read or write protected data at a time.
- Current-device persistence and ordinary reloads remain unchanged.
- In-progress attempts resume from the latest synchronized server state.
- Displaced devices cannot submit stale answers or overwrite completed attempts.
- Anonymous trials and administrators retain their existing access.
- Users see precise messages for displacement and connectivity failures.
