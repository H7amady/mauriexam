# Daily and Monthly Exam Leaderboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin-only daily/monthly leaderboard that ranks the top 3 or 5 candidates in one Track using only completed, full 60-question/120-minute official simulations.

**Architecture:** A callable Firebase Function owns authorization, daily/monthly Firestore range querying, eligibility filtering, per-candidate deduplication, and deterministic ranking. The static admin app supplies Track/period/limit controls, renders the returned rows, and creates a WhatsApp-ready message locally. No candidate-facing data or Firestore rules are broadened.

**Tech Stack:** Firebase Functions v2 (Node 22), Firebase Admin SDK/Firestore, static ES-module admin app, Node `node:test`.

**Spec:** [Daily and monthly leaderboard design](../specs/2026-11-18-daily-leaderboard-design.md)

## Global Constraints

- Count only attempts where `status === 'completed'`, `questions.length === 60`, and `timeLimitMinutes === 120`.
- Exclude attempts marked `isTrial` or `isChapterReview`; reject missing/non-finite scores and malformed ownership data.
- Interpret the selected calendar day or month in `Africa/Nouakchott` and query `[start, nextStart)` so boundary timestamps are unambiguous.
- Show each candidate once, using that candidate's best eligible attempt that day.
- Return full phone numbers only to authenticated admins; omit candidates whose profile has no usable phone number.
- Sort by score descending, then earlier best-attempt submission, then phone number for deterministic ties.
- Do not automatically publish or send results. Copying a WhatsApp-formatted message is an explicit admin action.
- Preserve all unrelated user changes and do not add the existing untracked CNSS backup files.

## Review Focus

- Authorization remains server-side and cannot be bypassed with a direct Firestore query.
- Eligibility exactly matches “official exam”: 60 questions and 120 minutes, not trial/review/practice.
- Day/month boundaries, including December-to-January rollover, and tie ordering are deterministic.
- A candidate with multiple qualifying attempts cannot occupy multiple leaderboard positions.
- Empty days, missing profiles, callable failures, and clipboard failures are understandable in the UI.

---

### Task 1: Build and test the server-side leaderboard policy

**Files:**
- Create: `functions/exam-leaderboard.js`
- Create: `test/exam-leaderboard.test.mjs`

**Interfaces:**
- Consumes: callable request `{ auth, data: { trackId, periodType, period, limit } }` and injected data-access/error dependencies.
- Produces: `createExamLeaderboardService(deps)`, `parseLeaderboardRequest(data)`, `mauritaniaPeriodRange(periodType, period)`, and `rankEligibleAttempts({ attempts, phonesByUid, limit })`.

- [ ] **Step 1: Write failing tests for request validation and authorization**

Add tests that exercise an exported service factory with injected dependencies:

```js
const service = createExamLeaderboardService(fakeDeps);
await assert.rejects(() => service({ auth: null, data: validRequest }), /permission-denied/);
await assert.rejects(() => service({ auth: { token: {} }, data: validRequest }), /permission-denied/);
await assert.rejects(() => service(adminRequest({ limit: 4 })), /invalid-argument/);
await assert.rejects(() => service(adminRequest({ periodType: 'day', period: '2026-02-30' })), /invalid-argument/);
await assert.rejects(() => service(adminRequest({ periodType: 'month', period: '2026-13' })), /invalid-argument/);
```

Cover blank/oversized `trackId`, unknown period type, malformed day/month, and limits other than `3` or `5`.

- [ ] **Step 2: Run the focused test and confirm RED**

Run:

```powershell
node --test test/exam-leaderboard.test.mjs
```

Expected: FAIL because `functions/exam-leaderboard.js` does not exist.

- [ ] **Step 3: Implement strict input and Mauritania period parsing**

In `functions/exam-leaderboard.js`, export:

```js
export const LEADERBOARD_TIME_ZONE = 'Africa/Nouakchott';
export function parseLeaderboardRequest(data) { /* { trackId, periodType, period, limit } */ }
export function mauritaniaPeriodRange(periodType, period) { /* { startMillis, endMillis } */ }
export function createExamLeaderboardService(deps) { /* callable handler */ }
```

Validate a day by round-tripping its UTC calendar components and a month with strict `YYYY-MM` parsing. A month ends at the first day of the following month, including December-to-January rollover. Mauritania currently uses UTC year-round, but keep the named-zone constant and focused tests documenting the conversion; never use the server's local midnight.

- [ ] **Step 4: Add failing tests for daily/monthly ranges, eligibility, grouping, and ranking**

Build a mixed fixture containing:

- two eligible attempts for the same candidate;
- a 59-question attempt and a 61-question attempt;
- a 60-question attempt with 90 minutes;
- `isTrial: true` and `isChapterReview: true` attempts;
- in-progress attempts and completed attempts without finite scores;
- attempts exactly before, at, and after selected daily and monthly boundaries;
- a leap-year February month and a December-to-January month transition;
- a candidate with no phone profile;
- tied scores with different submission times and tied times with different phones.

Assert one row per candidate, the best attempt wins, the order is deterministic, and `limit` truncates only after grouping/sorting.

- [ ] **Step 5: Implement the pure policy and dependency-driven service**

Export a pure reducer:

```js
export function rankEligibleAttempts({ attempts, phonesByUid, limit }) {
  // filter -> best per uid -> omit missing phone -> deterministic sort -> slice
}
```

The service should:

1. require `request.auth.token.admin === true`;
2. parse the request and compute day bounds;
3. load the Track and reject a missing Track;
4. query only that Track's completed attempts within the selected day/month range;
5. batch-load candidate phones through an injected `loadCandidatePhones(uids)` dependency;
6. return `{ trackId, trackName, periodType, period, generatedAt, entries }`.

Each entry should contain only:

```js
{ rank, candidateUid, phone, scoreOutOf20, submittedAtMillis, qualifyingAttempts }
```

- [ ] **Step 6: Run focused tests and confirm GREEN**

Run:

```powershell
node --test test/exam-leaderboard.test.mjs
```

Expected: all leaderboard policy tests pass.

- [ ] **Step 7: Commit the policy slice**

```powershell
git add functions/exam-leaderboard.js test/exam-leaderboard.test.mjs
git commit -m "feat: add exam leaderboard policy"
```

---

### Task 2: Wire the admin callable and required Firestore index

**Files:**
- Modify: `functions/index.js`
- Modify: `firestore.indexes.json`
- Create: `test/exam-leaderboard-wiring.test.mjs`

**Interfaces:**
- Consumes: `createExamLeaderboardService(deps)` from Task 1.
- Produces: callable Firebase Function `getExamLeaderboard` and the composite attempts index required by its range query.

- [ ] **Step 1: Write failing wiring/index assertions**

Add a static wiring test that verifies:

- `functions/index.js` exports `getExamLeaderboard` through `onCall`;
- `firestore.indexes.json` contains an `attempts` collection index ordered by `trackId`, `status`, then `submittedAt`;
- no candidate-facing Firestore rule is opened for leaderboard reads.

Run:

```powershell
node --test test/exam-leaderboard-wiring.test.mjs
```

Expected: FAIL because the export and index do not exist.

- [ ] **Step 2: Add Firebase Admin dependencies in `functions/index.js`**

Import `createExamLeaderboardService`. Build dependencies around the initialized Admin SDK:

```js
const loadAttempts = ({ trackId, start, end }) => db.collection('attempts')
  .where('trackId', '==', trackId)
  .where('status', '==', 'completed')
  .where('submittedAt', '>=', new Date(start))
  .where('submittedAt', '<', new Date(end))
  .get();
```

Use `db.getAll(...candidateRefs)` to avoid N sequential profile reads. Normalize Firestore Timestamps to milliseconds before handing documents to the pure policy. Construct authorization/argument/not-found failures with `HttpsError` via the injected `makeError` dependency.

Export:

```js
export const getExamLeaderboard = onCall({ region: 'us-central1' }, request => (
  createExamLeaderboardService(examLeaderboardDependencies())(request)
));
```

- [ ] **Step 3: Add the composite index**

Append an `attempts` collection index with:

```json
[
  { "fieldPath": "trackId", "order": "ASCENDING" },
  { "fieldPath": "status", "order": "ASCENDING" },
  { "fieldPath": "submittedAt", "order": "ASCENDING" }
]
```

Do not remove existing indexes.

- [ ] **Step 4: Run wiring and policy tests**

Run:

```powershell
node --test test/exam-leaderboard.test.mjs test/exam-leaderboard-wiring.test.mjs
```

Expected: PASS.

- [ ] **Step 5: Commit the callable slice**

```powershell
git add functions/index.js firestore.indexes.json test/exam-leaderboard-wiring.test.mjs
git commit -m "feat: expose admin exam leaderboard"
```

---

### Task 3: Add testable admin message/period helpers

**Files:**
- Create: `admin-app/public/exam-leaderboard-core.js`
- Create: `test/admin-exam-leaderboard.test.mjs`

**Interfaces:**
- Consumes: callable response `{ trackName, periodType, period, entries }` from Task 2.
- Produces: `todayInMauritania(now)`, `currentMonthInMauritania(now)`, and `formatLeaderboardMessage(result, locale)`.

- [ ] **Step 1: Write failing formatting tests**

Test:

- the default day and month use `Africa/Nouakchott`, not the browser's local date;
- daily and monthly Arabic messages contain the Track name, period label/value, ordered ranks, full phones, and `/20` scores;
- three entries produce exactly three candidate lines and five produce five;
- empty results produce a clear no-results message;
- scores are capped to sensible display precision without changing the numeric result.

Example target:

```text
🏆 أفضل نتائج اليوم — إطار اقتصادي — CNSS
التاريخ: 18/11/2026
1. 31794724 — 16.75/20
2. 43043191 — 15.8/20
3. 49020690 — 15/20
```

- [ ] **Step 2: Run the focused test and confirm RED**

```powershell
node --test test/admin-exam-leaderboard.test.mjs
```

Expected: FAIL because the helper module does not exist.

- [ ] **Step 3: Implement pure helpers**

Export:

```js
export function todayInMauritania(now = new Date()) { /* YYYY-MM-DD */ }
export function currentMonthInMauritania(now = new Date()) { /* YYYY-MM */ }
export function formatLeaderboardMessage(result, locale = 'ar-MR') { /* string */ }
```

Keep these functions independent from DOM/Firebase so Node tests can import them directly.

- [ ] **Step 4: Run focused tests and confirm GREEN**

```powershell
node --test test/admin-exam-leaderboard.test.mjs
```

Expected: PASS.

- [ ] **Step 5: Commit the helper slice**

```powershell
git add admin-app/public/exam-leaderboard-core.js test/admin-exam-leaderboard.test.mjs
git commit -m "feat: add leaderboard admin helpers"
```

---

### Task 4: Build the leaderboard section in the admin console

**Files:**
- Modify: `admin-app/public/index.html`
- Modify: `admin-app/public/admin.js`
- Modify: `admin-app/public/admin-core.js`
- Modify: `test/admin-exam-leaderboard.test.mjs`

**Interfaces:**
- Consumes: callable `getExamLeaderboard` from Task 2 and formatting/period helpers from Task 3.
- Produces: admin UI that submits `{ trackId, periodType, period, limit }`, renders returned rankings, and copies the matching daily/monthly WhatsApp message.

- [ ] **Step 1: Extend tests with the callable wrapper and HTML contract**

Add tests for an exported wrapper:

```js
export async function loadExamLeaderboard(functions, params, callFunction = httpsCallable) {
  return (await callFunction(functions, 'getExamLeaderboard')(params)).data;
}
```

Also assert the admin HTML includes stable IDs for Track, period type, day, month, top-3/top-5, load, table body, empty/error state, and copy button. Test that only the selected period input contributes to the request.

Run:

```powershell
node --test test/admin-exam-leaderboard.test.mjs
```

Expected: FAIL until the wrapper and markup are present.

- [ ] **Step 2: Add the admin markup**

Add a collapsible section near the analytics/candidate-list tools titled `أفضل نتائج الامتحانات اليومية`. It must include:

- Track select populated from the existing `loadedTracks` list;
- daily/monthly mode selector;
- date input defaulting to Mauritania today and month input defaulting to the Mauritania current month, with only the active mode visible/enabled;
- limit select with 3 and 5;
- load button;
- short note: only completed 60-question/120-minute exams count;
- loading/error/empty states;
- table columns: rank, full phone, best score `/20`, qualifying attempts;
- `نسخ رسالة واتساب` button hidden until rows exist.

Use existing form/table/message/button CSS classes; add only minimal local CSS if the mobile table needs horizontal scrolling.

- [ ] **Step 3: Add the admin callable wrapper**

Add `loadExamLeaderboard` to `admin-core.js`, following the existing `forceCandidateSessionReset` injectable-call pattern.

- [ ] **Step 4: Wire UI behavior in `admin.js`**

- Cache the new DOM nodes.
- Populate the leaderboard Track select inside the existing `renderTrackSelects()` path so recently added banks appear automatically.
- Toggle the daily/monthly inputs without destroying either default value.
- On submit, disable the load button, clear stale output, call `loadExamLeaderboard` with the selected period, render safely through `textContent`, and restore the button in `finally`.
- Render the function-returned rank; do not recompute rankings in the browser.
- On copy, call `navigator.clipboard.writeText(formatLeaderboardMessage(result))`; show a short success or actionable failure message.
- Invalidate/ignore stale asynchronous results using the existing `sessionGeneration` pattern if the admin signs out during loading.

- [ ] **Step 5: Run focused and regression tests**

```powershell
node --test test/admin-exam-leaderboard.test.mjs test/admin-candidate-profile.test.mjs test/admin-dashboard.test.mjs
```

Expected: PASS.

- [ ] **Step 6: Commit the UI slice**

```powershell
git add admin-app/public/index.html admin-app/public/admin.js admin-app/public/admin-core.js test/admin-exam-leaderboard.test.mjs
git commit -m "feat: add exam leaderboard admin UI"
```

---

### Task 5: Full verification, deployment, and production smoke test

**Files:**
- Modify only if verification exposes a defect in the files above.

**Interfaces:**
- Consumes: the complete server/index/admin implementation from Tasks 1–4.
- Produces: a verified and deployed admin-only leaderboard feature.

- [ ] **Step 1: Run the complete automated suite**

```powershell
npm test
```

Expected: all tests pass with no new unhandled warnings.

- [ ] **Step 2: Inspect the final diff and repository state**

```powershell
git diff --check
git status --short
git log --oneline -5
```

Expected: no whitespace errors; only the two pre-existing CNSS backup JSON files may remain untracked.

- [ ] **Step 3: Deploy the index, callable, and admin app**

```powershell
npx firebase-tools deploy --only firestore:indexes,functions:getExamLeaderboard,hosting:admin
```

Expected: all three targets deploy successfully. If Firestore reports the new index is still building, wait for it to become enabled before the smoke test; do not weaken the query to avoid the index.

- [ ] **Step 4: Perform an authenticated production smoke test**

In the live admin console:

1. select a Track/day known to contain completed attempts;
2. load top 3 and confirm no row represents a trial, chapter review, non-60Q, or non-120-minute attempt;
3. change to top 5 and confirm no duplicated phone appears;
4. switch to monthly mode and confirm the result uses each candidate's best eligible attempt across the month;
5. select an empty day and empty month and confirm the empty state;
6. copy daily and monthly WhatsApp messages and paste them into a local text field to verify headings, periods, ordering, phones, and scores;
7. sign in as a non-admin test account (or invoke the callable without an admin claim) and confirm `permission-denied`.

- [ ] **Step 5: Commit any verification-only fixes, then confirm clean status**

If no fixes were needed, make no empty commit. Otherwise:

```powershell
git add <only-the-files-fixed>
git commit -m "fix: harden daily leaderboard verification"
git status --short
```

Expected: implementation commits are present and unrelated backup files remain untouched.
