# CNSS Final Exams Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an unlimited-repeat, fixed 60-question final exam to each Arabic and French CNSS track and publish six newly authored predictive exams.

**Architecture:** Store final-exam definitions and their approved questions separately from ordinary track banks. Extend the existing exam page with `mode=final`, use a dedicated start/resume transaction and activation lock, then reuse the current timer, answer saving, submission, scoring, offline snapshot, correction, and result UI.

**Tech Stack:** Vanilla JavaScript ES modules, Firebase Auth/Firestore/Hosting, Firebase Security Rules, Node.js test runner, Firebase Admin publishing scripts.

**Spec:** `docs/superpowers/specs/2026-11-19-cnss-final-exams-design.md`

## Global Constraints

- Scope is limited to the six CNSS tracks: economic, legal, and HR in Arabic and French.
- Every final exam has exactly 60 newly authored questions, five options per question, and 20/20/20 questions at weights 1.2/1.8/3.0.
- Correct-answer count varies from one to four and remains undisclosed.
- Every repeat uses the same question set but independently shuffles question and option order.
- Repeats are unlimited, consume no ordinary attempt credit, and resume only the matching in-progress final attempt.
- Final exams require an active, unexpired subscription to the parent track and have no trial access.
- Preserve the existing clamped scoring behavior, two-hour timer, offline recovery, and stable question/option identities.
- French exams and UI copy must be professionally French, not Arabic fallbacks or literal machine translation.
- Do not modify or delete the two untracked live-backup JSON files in `scratchpad/cnss-240/`.

## Review Focus

- A candidate with an ordinary attempt in progress must still be able to start/resume the final exam without either lock hijacking the other.
- Repeated final attempts must never consume `attemptCreditsRemaining` and must never select ordinary-bank questions.
- A stale `inProgressFinalAttemptId` must produce a recoverable error rather than trapping the candidate or creating uncontrolled duplicates.
- An unsubscribed, expired, anonymous, or wrong-track candidate must not read/start a final exam.
- Arabic/French matching, results labels, and leaderboard filtering must not mix languages or attempt kinds.

---

## File Structure

- Create `candidate-app/public/final-exam-core.js`: fixed-set validation, shuffle, and start/resume orchestration.
- Modify `candidate-app/public/exam.js`: select ordinary or final start flow from `mode=final`.
- Modify `candidate-app/public/status.js`: render the subscribed final-exam action.
- Modify `candidate-app/public/results.js`: identify final attempts and preserve repeat navigation.
- Modify `candidate-app/public/i18n-core.js`: Arabic/French final-exam labels and errors.
- Modify `candidate-app/public/sw.js`: cache the new browser module.
- Modify `firestore.rules`: final-exam reads, final-attempt creation, updates, and dedicated activation lock.
- Modify `functions/exam-leaderboard.js` and admin leaderboard UI only as needed to distinguish/filter final attempts.
- Create `scripts/verify-final-exam-bank.mjs`: content and anti-pattern QA.
- Create `scratchpad/cnss-final-exams/*.json`: six source-controlled final-exam artifacts.
- Create `scratchpad/cnss-final-exams/publish.mjs` and `verify-live.mjs`: dry-run, backup, publish, and production verification.

### Task 1: Fixed Final-Exam Selection Core

**Files:**
- Create: `candidate-app/public/final-exam-core.js`
- Test: `test/final-exam-core.test.mjs`

**Interfaces:**
- Consumes: existing `shuffle(items, rng)` from `candidate-app/public/exam-draw.js`.
- Produces: `validateFinalExamDefinition(definition)`, `prepareFixedFinalQuestions(questions, rng)`, and `FINAL_EXAM_KIND = 'final_exam'`.

- [ ] **Step 1: Write failing tests** for exactly 60 questions, 20/20/20 weights, five options, one-to-four correct answers, stable ids, independent question/option shuffle, and rejection of malformed or non-live definitions.
- [ ] **Step 2: Run `node --test test/final-exam-core.test.mjs` and confirm failure** because the module does not exist.
- [ ] **Step 3: Implement the three exported interfaces** without mutating source questions or changing ids/correctness.
- [ ] **Step 4: Run the focused test and `node --test test/exam.test.mjs test/option-display.test.mjs`**; expect all pass.
- [ ] **Step 5: Commit** with `feat: add fixed final exam selection core`.

### Task 2: Secure Unlimited Start, Resume, and Submit Flow

**Files:**
- Modify: `candidate-app/public/final-exam-core.js`
- Modify: `firestore.rules`
- Test: `test/final-exam-attempt.test.mjs`
- Test: `test/activation.test.mjs`

**Interfaces:**
- Consumes: `validateFinalExamDefinition`, `prepareFixedFinalQuestions`, current activation validation, Firestore transactions, and the existing attempt schema.
- Produces: `startOrResumeFinalExam({ user, db, trackId }) -> Promise<{attemptId, resumed, data}>` and activation field `inProgressFinalAttemptId`.

- [ ] **Step 1: Write failing unit/rules tests** proving active subscribers can create a fixed 60-question `attemptKind: 'final_exam'` attempt, repeats do not decrement credits, the final lock resumes matching attempts, ordinary/final locks remain independent, and unauthorized/expired candidates are denied.
- [ ] **Step 2: Run `node --test test/final-exam-attempt.test.mjs test/activation.test.mjs`** and confirm the new cases fail.
- [ ] **Step 3: Implement `startOrResumeFinalExam`** to load the live definition/questions, validate them, transactionally use `inProgressFinalAttemptId`, and create attempts with `finalExamId`, `attemptKind`, 120 minutes, and shuffled fixed questions.
- [ ] **Step 4: Extend Firestore rules** so only the matching active candidate can read/start/update/submit a final attempt, the fixed set cannot be substituted client-side, credits remain unchanged, and final/ordinary locks clear independently on completion.
- [ ] **Step 5: Run the focused tests and full `npm test`**; expect all pass.
- [ ] **Step 6: Commit** with `feat: secure unlimited final exam attempts`.

### Task 3: Candidate UI, Results, Offline, and Leaderboard Separation

**Files:**
- Modify: `candidate-app/public/status.js`
- Modify: `candidate-app/public/exam.js`
- Modify: `candidate-app/public/results.js`
- Modify: `candidate-app/public/i18n-core.js`
- Modify: `candidate-app/public/sw.js`
- Modify: `functions/exam-leaderboard.js`
- Modify: admin leaderboard files identified by `test/admin-exam-leaderboard.test.mjs`
- Test: `test/final-exam-ui.test.mjs`
- Test: `test/i18n.test.mjs`
- Test: `test/offline.test.mjs`
- Test: `test/exam-leaderboard.test.mjs`
- Test: `test/admin-exam-leaderboard.test.mjs`

**Interfaces:**
- Consumes: `startOrResumeFinalExam`, `attemptKind`, `finalExamId`, and the existing status/result renderers.
- Produces: `exam.html?track=<id>&mode=final`, localized final labels, result/repeat links that retain final mode, and leaderboard kind filtering.

- [ ] **Step 1: Write failing UI tests** asserting the final button appears only for eligible CNSS activations, uses `mode=final`, and displays `الامتحان النهائي` or `Examen final` according to UI language.
- [ ] **Step 2: Write failing flow/result tests** asserting `exam.js` chooses the final starter, correction labels the attempt kind, repeat returns to final mode, and the service worker caches the new module.
- [ ] **Step 3: Write failing leaderboard tests** asserting ordinary/full final attempts can be filtered and are never silently mixed in a single ranking.
- [ ] **Step 4: Run the five focused test files** and confirm the new assertions fail.
- [ ] **Step 5: Implement the minimum UI, routing, i18n, offline, result, and leaderboard changes** while leaving ordinary simulation/review/trial behavior unchanged.
- [ ] **Step 6: Run focused tests and full `npm test`**; expect all pass.
- [ ] **Step 7: Commit** with `feat: expose localized CNSS final exams`.

### Task 4: Author and Verify Three Arabic Final Exams

**Files:**
- Create: `scratchpad/cnss-final-exams/cnss-cadre-economique-final-ar.json`
- Create: `scratchpad/cnss-final-exams/cnss-cadre-juridique-final-ar.json`
- Create: `scratchpad/cnss-final-exams/cnss-gestionnaire-rh-final-ar.json`
- Create: `scripts/verify-final-exam-bank.mjs`
- Test: `test/cnss-final-exam-bank.test.mjs`

**Interfaces:**
- Consumes: the approved design, official CNSS sources, supplied official-exam fingerprints, and the schema enforced in Task 1.
- Produces: three draft Arabic definitions containing 60 entirely new questions each.

- [ ] **Step 1: Write failing artifact tests** for schema, 60 questions, 20/20/20 weights, source fields, explanation quality, n=1–4 spread, correct-position uniformity, case/direct/analytical mix, and absence of exact/near duplicates against the matching 270-question bank.
- [ ] **Step 2: Run `node --test test/cnss-final-exam-bank.test.mjs`** and confirm failure because artifacts are absent.
- [ ] **Step 3: Verify current official CNSS legal/role sources and record URLs/source titles** in the artifacts; use web research only for current facts and primary sources.
- [ ] **Step 4: Author the 60-question economic final** at Bac+3 depth with applied interpretation, credible neighbouring distractors, and CNSS/social-protection emphasis.
- [ ] **Step 5: Author the 60-question legal final** at Bac+3 depth with labour/social-security cases, legal qualifiers, and confidentiality/data/ethics coverage.
- [ ] **Step 6: Author the 60-question HR final** at Bac+3 depth with staffing, payroll/declarations, labour/safety, HRIS, and professional scenarios.
- [ ] **Step 7: Run the verifier, semantic audit, and artifact tests** until all three pass without suppressing warnings.
- [ ] **Step 8: Commit** with `content: add Arabic CNSS final exams`.

### Task 5: Author and Verify Three French Final Exams

**Files:**
- Create: `scratchpad/cnss-final-exams/cnss-cadre-economique-final-fr.json`
- Create: `scratchpad/cnss-final-exams/cnss-cadre-juridique-final-fr.json`
- Create: `scratchpad/cnss-final-exams/cnss-gestionnaire-rh-final-fr.json`
- Modify: `test/cnss-final-exam-bank.test.mjs`

**Interfaces:**
- Consumes: Arabic coverage blueprint and the same primary sources, without literal translation.
- Produces: three professionally written French final definitions with equivalent scope and difficulty.

- [ ] **Step 1: Extend artifact tests** to require French-only stems/options/explanations, correct accents/terminology, 60/20-20-20 invariants, and parity of topic coverage without requiring identical wording.
- [ ] **Step 2: Run the artifact test** and confirm failure because French artifacts are absent.
- [ ] **Step 3: Author the economic, legal, and HR French exams** using natural French administrative/professional language and the same Bac+3 calibration.
- [ ] **Step 4: Run verification, language leakage scans, duplicate scans, and all CNSS quality tests**; expect all pass.
- [ ] **Step 5: Commit** with `content: add French CNSS final exams`.

### Task 6: Safe Publishing, Live Verification, and Deployment

**Files:**
- Create: `scratchpad/cnss-final-exams/publish.mjs`
- Create: `scratchpad/cnss-final-exams/verify-live.mjs`
- Modify: `firebase.json` only if deployment targets require it.
- Test: `test/cnss-final-publication.test.mjs`

**Interfaces:**
- Consumes: six validated JSON artifacts and the production Firebase project configuration.
- Produces: six live final-exam definitions/questions plus deployed candidate, rules, indexes/functions as required.

- [ ] **Step 1: Write failing publication tests** requiring dry-run by default, explicit `--apply`, backup before writes, exact track/final ids, idempotent upserts, and post-write count/hash verification.
- [ ] **Step 2: Implement `publish.mjs` and `verify-live.mjs`** with no deletion of ordinary banks and no publication when local validation fails.
- [ ] **Step 3: Run local preflight**: final-bank tests, `npm test`, `firebase deploy --only firestore:rules --dry-run` where supported, and publication script without `--apply`.
- [ ] **Step 4: Commit** with `ops: add CNSS final exam publication checks`.
- [ ] **Step 5: Publish all six definitions as draft, run `verify-live.mjs`, then set them live** only after exact counts, hashes, parent tracks, and language links match.
- [ ] **Step 6: Deploy required Firestore rules/indexes/functions and candidate hosting**, then force the service-worker version update through the existing deployment mechanism.
- [ ] **Step 7: Production smoke test** with an active account: start Arabic/French finals, resume after reload, submit, view correction, repeat, confirm credits unchanged, and confirm ordinary exam start still works.
- [ ] **Step 8: Run final `git status`, preserve unrelated backups, and commit any deployment-version metadata** with `release: publish CNSS final exams`.

