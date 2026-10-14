# Protected Track Chapters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move chapter names and draw quotas out of public Track documents, preserve every exam flow for authorized candidates, and publish the 120-question CNSS legal bank with no trial.

**Architecture:** Public `tracks/{trackId}` documents remain the catalog; protected `trackConfigs/{trackId}` documents become the single source for `categoryQuotas` and `weightDrawPolicy`. Paid exam/review clients load the protected config after activation, while the trial Cloud Function reads it through Admin SDK. A staged migration copies and verifies all configs before removing the public fields.

**Tech Stack:** Firebase Firestore rules, Firebase Web SDK 12, Firebase Admin SDK 14, callable Cloud Functions, Node.js test runner, Firebase Hosting.

**Spec:** `docs/superpowers/specs/2026-10-14-protected-track-chapters-design.md`

## Global Constraints

- Unsubscribed, anonymous, pending, inactive, and expired users must not read chapter metadata.
- Active and in-progress candidates may read only their activated Track config.
- Exhausted candidates retain access while their access window remains valid.
- Public trial UI never renders chapters; trial drawing remains server-side.
- No fallback draw may silently ignore missing quotas.
- Existing live Tracks must keep their current quotas and weight policies exactly.
- Publish `cnss-cadre-juridique` only after migration succeeds; set `trialEnabled=false`.
- CNSS bank invariants: 120 approved questions, 40/40/40 bank weights, 60-question draw, 20/20/20 draw weights.

## Review Focus

- An activation with a live `inProgressAttemptId` but exhausted credits must still resume and read its config.
- A user activated for Track A must be denied `trackConfigs/B`.
- A config missing during a new start must fail before credit consumption or Attempt creation.
- Cached public trial data created before deployment must not retain or render chapter names.
- Migration must not delete public quotas until every protected config matches its source exactly.

---

### Task 1: Protected configuration rules

**Files:**
- Modify: `firestore.rules`
- Test: `test/track-config-access.test.mjs`

**Interfaces:**
- Produces: Firestore path `trackConfigs/{trackId}` readable by admin or an eligible candidate for the same Track.
- Produces: Rules helper `canReadTrackConfig(candidateUid, trackId)` composed from activation state, expiry, and in-progress state.

- [ ] **Step 1: Write failing rules tests**

Cover unauthenticated, anonymous, no activation, wrong Track, pending, inactive, expired, active, exhausted-with-live-window, and in-progress activation reads. Assert candidate writes fail and admin reads/writes succeed.

- [ ] **Step 2: Run the focused test and confirm denial of the not-yet-defined path**

Run: `node --test --test-concurrency=1 test/track-config-access.test.mjs`

Expected: active-candidate/admin success assertions fail.

- [ ] **Step 3: Add the rules helper and `match /trackConfigs/{trackId}`**

Keep `tracks` catalog rules unchanged. Allow candidate read only when signed in, non-anonymous, and the same Track activation is active and unexpired, or owns a valid in-progress pointer. Allow writes only for admin.

- [ ] **Step 4: Run rules tests**

Run: `node --test --test-concurrency=1 test/track-config-access.test.mjs test/activation.test.mjs test/private-track.test.mjs`

Expected: all pass.

- [ ] **Step 5: Commit Task 1**

Commit message: `feat: protect track chapter configuration`

### Task 2: Shared client config loader and paid exam draw

**Files:**
- Create: `candidate-app/public/track-config.js`
- Modify: `candidate-app/public/exam-core.js`
- Test: `test/exam.test.mjs`

**Interfaces:**
- Produces: `loadTrackConfig(db, trackId, { allowLegacyFallback = false }) -> Promise<{categoryQuotas: Record<string, number>, weightDrawPolicy?: object}>`.
- Consumes: `trackConfigs/{trackId}` access from Task 1.

- [ ] **Step 1: Add failing tests for protected config loading**

Assert a fresh paid attempt uses quotas/policy from `trackConfigs`, ignores conflicting public fields, and throws `StartAttemptError('no-quota-configured')` before Attempt creation/credit decrement when config is absent.

- [ ] **Step 2: Run focused tests**

Run: `node --test --test-concurrency=1 test/exam.test.mjs`

Expected: protected-config scenarios fail.

- [ ] **Step 3: Implement `loadTrackConfig` and use it in `startOrResumeAttempt`**

Load public Track metadata and protected config before querying/drawing. Preserve the resume fast path so an existing Attempt does not redraw. Pass protected quotas and policy to `drawQuestions`.

- [ ] **Step 4: Run exam and coverage tests**

Run: `node --test --test-concurrency=1 test/exam.test.mjs test/bank-coverage.test.mjs`

Expected: all pass.

- [ ] **Step 5: Commit Task 2**

Commit message: `feat: load protected draw configuration`

### Task 3: Subscriber-only chapter UI and private review flow

**Files:**
- Modify: `candidate-app/public/status.js`
- Modify: `candidate-app/public/review.js`
- Modify: `candidate-app/public/index.html`
- Modify: `candidate-app/public/sw.js`
- Test: `test/activation.test.mjs`
- Test: `test/offline-browser.test.mjs`

**Interfaces:**
- Consumes: `loadTrackConfig` from Task 2.
- Produces: `renderActivation` fetches and renders chapters only for eligible activation states.
- Produces: review chapter picker sourced from protected config.

- [ ] **Step 1: Add failing UI/data-flow tests**

Assert trial-detail rendering contains no chapter list, active/in-progress/exhausted-valid cards may render protected chapters, expired/pending cards do not, and review reads the protected source.

- [ ] **Step 2: Run focused tests**

Run: `node --test --test-concurrency=1 test/activation.test.mjs test/offline-browser.test.mjs`

Expected: public chapter-render assertions fail.

- [ ] **Step 3: Remove public trial chapter rendering**

Delete the `renderChapters(mapCategoryQuotasToChapters(track.categoryQuotas))` branch from `buildTrialDetailCard`; keep Track name and sample/trial CTAs unchanged. Bump the trial cache key so stale cached quota maps are discarded.

- [ ] **Step 4: Load protected chapters only inside eligible activation cards**

Fetch config after classification permits access, render names without quota numbers, and fail closed to no chapter list if the config read fails. Do not block start/resume actions solely because informational chapter rendering failed.

- [ ] **Step 5: Move review category discovery to protected config**

Use `loadTrackConfig`; preserve the current active/non-expired gate and no-credit behavior.

- [ ] **Step 6: Update service-worker cache version and run tests**

Run: `node --test --test-concurrency=1 test/activation.test.mjs test/offline.test.mjs test/offline-browser.test.mjs test/revision.test.mjs`

Expected: all pass.

- [ ] **Step 7: Commit Task 3**

Commit message: `feat: hide chapters from unsubscribed users`

### Task 4: Trial Function and publishing scripts

**Files:**
- Modify: `functions/index.js`
- Modify: `scripts/import-question-bank.mjs`
- Modify: `scripts/seed-questions.mjs`
- Modify: `scripts/seed-emulator.mjs`
- Test: `test/trial-policy.test.mjs`
- Test: `test/private-track.test.mjs`

**Interfaces:**
- Produces: trial draw reads `trackConfigs/{trackId}` through Admin SDK.
- Produces: imports write public catalog fields to `tracks` and protected fields to `trackConfigs`.

- [ ] **Step 1: Add failing Function/import tests**

Assert `startTrial` draws from protected config when the public Track has no quotas; missing/invalid protected config returns `failed-precondition`; imported public Track fields exclude quotas.

- [ ] **Step 2: Run focused tests**

Run: `node --test --test-concurrency=1 test/trial-policy.test.mjs test/private-track.test.mjs`

Expected: protected-source scenarios fail.

- [ ] **Step 3: Change `startTrial` to read protected config**

Fetch `trackConfigs/{trackId}` after validating public Track eligibility. Pass protected quotas/policy to `drawQuestions`; never include config in the callable response.

- [ ] **Step 4: Split importer/seed writes**

Write `categoryQuotas` and `weightDrawPolicy` to `trackConfigs`; write only catalog metadata to `tracks`. Preserve whole-map replacement semantics.

- [ ] **Step 5: Run Function and publication tests**

Run: `node --test --test-concurrency=1 test/trial-policy.test.mjs test/private-track.test.mjs test/clerk-publication.test.mjs`

Expected: all pass.

- [ ] **Step 6: Commit Task 4**

Commit message: `feat: keep trial draw configuration private`

### Task 5: Safe all-Track migration

**Files:**
- Create: `scripts/migrate-track-configs.mjs`
- Test: `test/track-config-migration.test.mjs`

**Interfaces:**
- Produces: dry-run default and explicit `--apply` migration.
- Produces: JSON backup under `scratchpad/track-config-migration/` before destructive field removal.

- [ ] **Step 1: Write failing migration-unit tests**

Test plan generation, exact map equality, refusal when a Track lacks valid quotas, idempotent protected writes, and refusal to strip public fields unless every Track verifies.

- [ ] **Step 2: Run migration test**

Run: `node --test --test-concurrency=1 test/track-config-migration.test.mjs`

Expected: fail because migration module does not exist.

- [ ] **Step 3: Implement dry-run and apply phases**

Export pure `buildMigrationPlan(tracks, configs)` for tests. CLI dry-run lists create/update/mismatch counts. `--apply` first backs up, writes configs in batches, rereads and compares, then removes public `categoryQuotas`/`weightDrawPolicy` only after universal success.

- [ ] **Step 4: Run migration and full local tests**

Run: `node --test --test-concurrency=1 test/track-config-migration.test.mjs`

Expected: pass.

- [ ] **Step 5: Commit Task 5**

Commit message: `feat: migrate track configs out of public catalog`

### Task 6: CNSS importer and release verification

**Files:**
- Create: `scripts/publish-cnss-legal-bank.mjs`
- Modify: `scratchpad/cnss-legal-2026/verify.mjs`
- Test: `test/cnss-legal-publication.test.mjs`

**Interfaces:**
- Consumes: `scratchpad/cnss-legal-2026/candidate.json`.
- Produces: live `tracks/cnss-cadre-juridique`, `trackConfigs/cnss-cadre-juridique`, and 120 approved question documents.

- [ ] **Step 1: Add failing publication contract test**

Assert exact Track ID/name, `published=true`, `trialEnabled=false`, no public quotas, protected quotas sum to 60, 120 approved questions, 40/40/40 bank weights, and repeated draws produce 60 with 20/20/20.

- [ ] **Step 2: Run focused test**

Run: `node --test --test-concurrency=1 test/cnss-legal-publication.test.mjs`

Expected: fail because publisher does not exist.

- [ ] **Step 3: Implement dry-run/apply publisher**

Default to dry-run. Require `--apply` plus real-project credential resolution. Back up any existing Track/questions/config, write protected config and questions, then publish Track last so partial content never appears live.

- [ ] **Step 4: Run complete local verification**

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 5: Commit Task 6**

Commit message: `feat: prepare CNSS legal bank release`

### Task 7: Production rollout and live audit

**Files:**
- Modify only generated backup/audit files under `scratchpad/track-config-migration/` and `scratchpad/cnss-legal-2026/`.

**Interfaces:**
- Consumes: Tasks 1–6 artifacts.
- Produces: deployed rules/hosting/functions, migrated Track configs, and live CNSS legal bank.

- [ ] **Step 1: Run production migration dry-run**

Run the migration script without `--apply`; require zero invalid/missing configurations and record totals.

- [ ] **Step 2: Deploy additive rules/functions/hosting**

Deploy code that can read protected configs before removing public fields.

- [ ] **Step 3: Apply migration and verify parity**

Run migration with `--apply`; require every protected config to equal its backed-up public source and every public Track to be stripped only after parity.

- [ ] **Step 4: Publish CNSS legal bank**

Run publisher with `--apply`; verify Track is published, trial is false, 120 approved questions exist, weights are 40/40/40, and 500 live-data draws satisfy quotas/weights.

- [ ] **Step 5: Deploy final hosting/rules state and smoke-test roles**

Verify public visitor and unsubscribed account cannot obtain chapters, subscribed account can see them and start/review, existing trials still start, and CNSS legal attempts draw correctly.

- [ ] **Step 6: Run final regression suite and commit audit artifacts**

Run: `npm test`

Expected: all tests pass.

Commit message: `chore: verify protected chapter rollout`

