# Personalized Revision PDF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an actively subscribed candidate download a private, personalized Arabic or French PDF generated from the published revision sheet for the candidate's exam track.

**Architecture:** A callable Firebase Function validates the current device session, activation, track, and revision sheet, renders a print-safe HTML document through headless Chromium, stores the personalized PDF in a private Cloud Storage path, and returns a ten-minute signed URL. The revision page exposes the action only when the protected sheet explicitly enables PDF download; deterministic artifact keys allow safe cache reuse after the first generation.

**Tech Stack:** Firebase Functions v2 on Node 22, Firebase Admin Firestore and Storage, `puppeteer-core`, `@sparticuz/chromium`, embedded Noto fonts, vanilla browser JavaScript, Node test runner, Firebase emulator rules tests, Poppler visual verification.

**Spec:** `docs/superpowers/specs/2026-11-16-personalized-revision-pdf-design.md`

## Global Constraints

- The pilot is limited to `cnss-gestionnaire-rh` and `cnss-gestionnaire-rh-fr`; no other track is enabled implicitly.
- The PDF consumes only validated `trackRevisionSheets/{trackId}` content and safe track metadata; it must never read or contain question-bank data or answer keys.
- Every page carries the canonical candidate phone watermark plus track, date, and page information.
- Arabic must render right-to-left with correct shaping; French must render left-to-right.
- Generated objects are private under `revision-pdfs/{uid}/{trackId}/{contentVersion}.pdf`; direct client reads and listings are denied.
- Signed download URLs expire after ten minutes and are never persisted.
- A matching candidate/track/content-version/renderer-version artifact is reused; a changed revision sheet or renderer version creates a new artifact.
- The UI action is available only to a non-anonymous candidate with a current device session and an active, unexpired activation.
- Generation metadata contains no download URL and no question-bank content.
- Personalization is a deterrent, not DRM; the UI and PDF must not promise prevention of screenshots, printing, or copying.

## Review Focus

- Arabic content with long bullets and mixed Arabic/Latin URLs must wrap without clipping or reversed source text; Task 4 visual and extraction tests pin this.
- Two concurrent first-time requests for one artifact must not create two render jobs or overwrite a completed artifact; Task 5 transaction tests pin this.
- A candidate whose device session has been displaced after page load must receive `permission-denied`, not a PDF; Task 2 authorization tests pin this.
- A revision sheet updated while an older artifact exists must generate a new storage key and must not serve stale content; Task 1 hash tests and Task 5 cache tests pin this.
- A signed URL or UI filename containing Arabic, French accents, spaces, slashes, or control characters must remain safe and usable; Task 1 filename tests and Task 6 client tests pin this.

---

## File Structure

- `functions/revision-pdf-core.js`: pure validation, canonical hashing, filename, storage-key, activation, and session predicates.
- `functions/revision-pdf-template.js`: escaped localized HTML generation from a validated revision-sheet model.
- `functions/revision-pdf-renderer.js`: Chromium launch, font embedding, HTML-to-PDF rendering, and renderer metadata.
- `functions/revision-pdf-service.js`: Firestore/Storage orchestration, artifact locking, cache reuse, upload, and signed URL creation.
- `functions/index.js`: thin callable export and Admin dependency wiring.
- `functions/assets/fonts/`: Noto Sans Arabic, Noto Sans, and their license files.
- `candidate-app/public/revision-pdf-core.js`: pure client state/error/filename helpers.
- `candidate-app/public/revision.js` and `revision.html`: download action and callable wiring.
- `storage.rules` and `firebase.json`: private generated-object boundary and emulator configuration.
- `scripts/enable-revision-pdf.mjs`: explicit pilot enablement and rollback command.
- `scripts/render-revision-pdf-fixture.mjs`: local pilot rendering for visual QA.
- `test/revision-pdf-*.test.mjs`: pure, service, UI, and rules coverage.

### Task 1: Pure PDF Contract and Revision Versioning

**Files:**
- Create: `functions/revision-pdf-core.js`
- Create: `test/revision-pdf-core.test.mjs`

**Interfaces:**
- Produces: `validatePdfRequest(data) -> {trackId: string}`
- Produces: `validateRevisionPdfSheet(raw) -> RevisionPdfSheet | null`
- Produces: `isCurrentCandidateSession(authToken, profile) -> boolean`
- Produces: `isActiveActivation(activation, nowMillis) -> boolean`
- Produces: `revisionContentVersion(sheet, rendererVersion) -> string`
- Produces: `revisionArtifactId(uid, trackId, contentVersion) -> string`
- Produces: `revisionStoragePath(uid, trackId, contentVersion) -> string`
- Produces: `revisionDownloadFilename(trackName, language) -> string`

- [ ] **Step 1: Write failing contract tests**

Cover valid Arabic/French sheet normalization; rejection of missing title/sections, `pdfEnabled !== true`, unknown language, and any answer-bearing keys (`questions`, `correctAnswers`, `options`, `answerKey`) anywhere in the payload. Assert active/expired/unlimited activation behavior, current/displaced session behavior, deterministic SHA-256 content versions, version changes after content or renderer changes, path isolation by UID, and safe filenames for Arabic/French accents, slashes, control characters, and empty names.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-core.test.mjs`

Expected: FAIL because `functions/revision-pdf-core.js` does not exist.

- [ ] **Step 3: Implement the pure contract**

Use recursive forbidden-key detection before normalization. Canonicalize object keys recursively before hashing so Firestore property order cannot invalidate the cache. Set `RENDERER_VERSION = 'revision-pdf-v1'`. Filenames end in `.pdf`, preserve readable Arabic/Latin letters, replace filesystem separators and control characters, collapse whitespace, and cap the basename at 100 characters.

- [ ] **Step 4: Run the focused test**

Run: `node --test test/revision-pdf-core.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/revision-pdf-core.js test/revision-pdf-core.test.mjs
git commit -m "feat: define revision PDF contract"
```

### Task 2: Authorization and Request Service Boundary

**Files:**
- Create: `functions/revision-pdf-service.js`
- Create: `test/revision-pdf-service.test.mjs`

**Interfaces:**
- Consumes: Task 1 validators and artifact identifiers.
- Produces: `createRevisionPdfService(dependencies) -> async (request) => {downloadUrl, filename, expiresAtMillis, cached}`
- Dependencies include `loadProfile`, `loadActivation`, `loadTrack`, `loadRevisionSheet`, `reserveArtifact`, `renderPdf`, `uploadPdf`, `artifactExists`, `createSignedUrl`, `markArtifactReady`, `markArtifactFailed`, `nowMillis`, and `makeError`.

- [ ] **Step 1: Write failing authorization tests**

Assert denial of unauthenticated, anonymous, admin-only, missing candidate profile, unestablished session, displaced session, missing/inactive/expired/wrong-track activation, unpublished track, disabled PDF track, absent/malformed/unpublished sheet, and mismatched sheet/track language. Assert that valid current-session and unlimited active activations reach the artifact layer. Include the displaced-after-page-load case explicitly.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-service.test.mjs`

Expected: FAIL because the service does not exist.

- [ ] **Step 3: Implement authorization in the service**

Validate in this order: auth, candidate session, activation, published track with `revisionPdfEnabled === true`, then validated sheet with `pdfEnabled === true`. Resolve the phone exclusively from the candidate profile. Map failures to stable callable codes: `unauthenticated`, `permission-denied`, `not-found`, `failed-precondition`, and `resource-exhausted`.

- [ ] **Step 4: Run the focused test**

Run: `node --test test/revision-pdf-service.test.mjs`

Expected: PASS for authorization tests; rendering tests remain skipped until Task 5.

- [ ] **Step 5: Commit**

```bash
git add functions/revision-pdf-service.js test/revision-pdf-service.test.mjs
git commit -m "feat: authorize revision PDF requests"
```

### Task 3: Localized and Escaped Print Template

**Files:**
- Create: `functions/revision-pdf-template.js`
- Create: `test/revision-pdf-template.test.mjs`

**Interfaces:**
- Consumes: Task 1 `RevisionPdfSheet`.
- Produces: `buildRevisionPdfHtml({sheet, trackName, language, phone, generatedLabel}) -> string`

- [ ] **Step 1: Write failing template tests**

Assert Arabic `lang="ar" dir="rtl"`, French `lang="fr" dir="ltr"`, localized cover/disclaimer labels, all sections/glossary/distinctions/optional written/interview content, page CSS, watermark phone, source labels and escaped URLs. Assert hostile HTML in every text field is escaped and cannot create scripts, images, styles, or extra links.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-template.test.mjs`

Expected: FAIL because the template module does not exist.

- [ ] **Step 3: Implement the template**

Keep localization strings inside this focused module. Use print CSS for A4 portrait, 16 mm side margins, page-break controls, selectable clickable source links, a fixed low-opacity diagonal watermark, and fixed header/footer regions. Do not interpolate unescaped revision content into HTML.

- [ ] **Step 4: Run the focused test**

Run: `node --test test/revision-pdf-template.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/revision-pdf-template.js test/revision-pdf-template.test.mjs
git commit -m "feat: render localized revision PDF HTML"
```

### Task 4: Chromium PDF Renderer and Visual Pilot

**Files:**
- Modify: `functions/package.json`
- Create: `functions/revision-pdf-renderer.js`
- Create: `functions/assets/fonts/NotoSansArabic-Regular.woff2`
- Create: `functions/assets/fonts/NotoSans-Regular.woff2`
- Create: `functions/assets/fonts/OFL.txt`
- Create: `scripts/render-revision-pdf-fixture.mjs`
- Create: `test/revision-pdf-renderer.test.mjs`
- Create during verification: `output/pdf/cnss-gestionnaire-rh-pilot-ar.pdf`
- Create during verification: `output/pdf/cnss-gestionnaire-rh-pilot-fr.pdf`

**Interfaces:**
- Consumes: Task 3 HTML.
- Produces: `renderRevisionPdf({html, launchOptions?}) -> Promise<Buffer>`
- Produces: `inspectRevisionPdf(buffer) -> Promise<{pageCount, text}>` for test-only structural checks.

- [ ] **Step 1: Register the PDF artifact operation**

Run exactly once before creating the pilot PDFs:

`node container_tools/mark_artifact_operation_started.mjs --operation-kind create --expected-output-count 2 --output-format pdf`

Expected: successful artifact-operation registration.

- [ ] **Step 2: Add renderer dependencies and licensed font assets**

Add compatible pinned releases of `puppeteer-core` and `@sparticuz/chromium` to `functions/package.json`. Bundle Noto Sans Arabic and Noto Sans WOFF2 assets with the SIL Open Font License; record source URL and exact version in a comment in the renderer.

- [ ] **Step 3: Write failing renderer tests**

Assert a minimal Arabic and French HTML document renders to `%PDF`, produces at least two pages for a long fixture, contains the phone and all section headings in extracted text, and does not contain forbidden question-bank terms from the fixture guard. Include long Arabic bullets and mixed Arabic/Latin URLs.

- [ ] **Step 4: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-renderer.test.mjs`

Expected: FAIL before renderer implementation.

- [ ] **Step 5: Implement Chromium rendering**

Launch bundled Chromium with 1 GiB-compatible settings, wait for `document.fonts.ready`, set the HTML with network access disabled, render backgrounds, and return A4 PDF bytes. Always close the page and browser in `finally` blocks.

- [ ] **Step 6: Run renderer tests**

Run: `node --test test/revision-pdf-renderer.test.mjs`

Expected: PASS.

- [ ] **Step 7: Generate and visually inspect both pilot PDFs**

Run: `node scripts/render-revision-pdf-fixture.mjs`

Then render every page with Poppler into `tmp/pdfs/hr-ar/` and `tmp/pdfs/hr-fr/`. Inspect page images for Arabic shaping, RTL order, French accents, wrapping, watermark contrast, headers, footers, page numbering, source links, orphan headings, and clipping. Iterate until both have zero visible defects; remove temporary page images afterward.

- [ ] **Step 8: Commit**

```bash
git add functions/package.json functions/package-lock.json functions/revision-pdf-renderer.js functions/assets/fonts scripts/render-revision-pdf-fixture.mjs test/revision-pdf-renderer.test.mjs output/pdf/cnss-gestionnaire-rh-pilot-ar.pdf output/pdf/cnss-gestionnaire-rh-pilot-fr.pdf
git commit -m "feat: render revision guides as PDF"
```

### Task 5: Private Artifact Cache, Callable Function, and Storage Rules

**Files:**
- Modify: `functions/revision-pdf-service.js`
- Modify: `functions/index.js`
- Create: `storage.rules`
- Modify: `firebase.json`
- Modify: `firestore.rules`
- Modify: `test/revision-pdf-service.test.mjs`
- Create: `test/revision-pdf-storage-rules.test.mjs`

**Interfaces:**
- Consumes: Tasks 1-4 functions.
- Produces: callable Firebase export `createRevisionPdf` in region `us-central1`, timeout 120 seconds, memory 1 GiB, max instances 5.
- Produces: `revisionPdfArtifacts/{artifactId}` metadata with `uid`, `trackId`, `language`, `contentVersion`, `rendererVersion`, `storagePath`, `status`, `pageCount`, `createdAt`, `updatedAt`, and optional `failureCode`.

- [ ] **Step 1: Extend service tests for locking and cache behavior**

Assert first request reserves one artifact and renders once; concurrent request sees `generating` and receives retryable `resource-exhausted`; ready artifact returns a fresh ten-minute signed URL without rendering; missing storage object repairs stale metadata by regenerating; changed content version uses a new key; render/upload failure marks the artifact failed without persisting a URL; a later retry can recover; and expired/displaced authorization is rechecked before returning a cache hit.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-service.test.mjs`

Expected: FAIL on the new cache and concurrency assertions.

- [ ] **Step 3: Implement artifact orchestration**

Use a Firestore transaction to reserve the deterministic artifact document. Treat a `generating` lease younger than two minutes as in flight; allow recovery after the lease expires. Upload with `contentType: application/pdf`, `cacheControl: private, max-age=0, no-store`, and no Firebase download token. Persist only operational metadata, then create a V4 read URL expiring exactly ten minutes after `nowMillis()`.

- [ ] **Step 4: Wire the callable dependency adapter**

In `functions/index.js`, load candidate profile, activation, track, and revision sheet through Admin Firestore; use Admin Storage for private objects and V4 URLs; use Task 4 renderer. Verify the token's `candidateSession` and `sessionGeneration` against the profile before any cache or artifact access.

- [ ] **Step 5: Write and run storage/rules tests**

Add `storage.rules` denying all client reads, writes, and listings under `revision-pdfs/**`; add admin-only Firestore rules for `revisionPdfArtifacts/**`. Configure the Storage emulator in `firebase.json`. Run: `node --test test/revision-pdf-storage-rules.test.mjs` and the existing revision/session rules tests. Expected: candidates and anonymous users cannot read/list/write artifacts; admin tests pass.

- [ ] **Step 6: Run Functions and full regression tests**

Run: `node --check functions/index.js` and `npm test` from the repository root.

Expected: all tests pass.

- [ ] **Step 7: Commit**

```bash
git add functions/revision-pdf-service.js functions/index.js storage.rules firebase.json firestore.rules test/revision-pdf-service.test.mjs test/revision-pdf-storage-rules.test.mjs
git commit -m "feat: serve private personalized revision PDFs"
```

### Task 6: Candidate Download Experience

**Files:**
- Create: `candidate-app/public/revision-pdf-core.js`
- Modify: `candidate-app/public/revision.html`
- Modify: `candidate-app/public/revision.js`
- Modify: `candidate-app/public/i18n-core.js`
- Modify: `candidate-app/public/sw.js`
- Create: `test/revision-pdf-ui.test.mjs`

**Interfaces:**
- Consumes: callable `createRevisionPdf({trackId})` response.
- Produces: `revisionPdfUiState(state, errorCode?) -> {labelKey, disabled, retryable}`
- Produces: `downloadRevisionPdf({functions, trackId, documentRef}) -> Promise<void>`

- [ ] **Step 1: Write failing client tests**

Assert the action is hidden unless the validated sheet has `pdfEnabled === true`; one click produces one callable request; loading disables duplicate clicks; success creates a same-page download with returned safe filename; permission, not-found, resource-exhausted, offline, and generic failures map to localized messages; retry restores the idle action; displaced-session handling remains owned by the existing session guard. Assert the new client module is included in the service-worker shell release.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-ui.test.mjs`

Expected: FAIL because the UI helper and markup do not exist.

- [ ] **Step 3: Extend revision-sheet validation**

Modify `candidate-app/public/revision-core.js` and `test/revision.test.mjs` so `pdfEnabled` is returned only for the literal boolean `true`, otherwise false. Keep backward compatibility for all existing sheets.

- [ ] **Step 4: Implement the localized download action**

Add the Arabic and French labels for idle, generating, downloading, subscriber-only, unavailable, retry-later, offline, and failed states. Use `httpsCallable(functions, 'createRevisionPdf')`, create a temporary anchor with `download`, remove it after activation, and never cache signed URLs in localStorage.

- [ ] **Step 5: Run focused and regression tests**

Run: `node --test test/revision-pdf-ui.test.mjs test/revision.test.mjs test/revision-session-ui.test.mjs test/i18n.test.mjs test/offline-browser.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add candidate-app/public/revision-pdf-core.js candidate-app/public/revision.html candidate-app/public/revision.js candidate-app/public/revision-core.js candidate-app/public/i18n-core.js candidate-app/public/sw.js test/revision-pdf-ui.test.mjs test/revision.test.mjs
git commit -m "feat: add revision PDF download action"
```

### Task 7: Explicit Pilot Enablement and End-to-End Verification

**Files:**
- Create: `scripts/enable-revision-pdf.mjs`
- Create: `scripts/verify-revision-pdf-pilot.mjs`
- Create: `test/revision-pdf-pilot.test.mjs`
- Modify: `README.md`

**Interfaces:**
- Consumes: published pilot track and revision-sheet documents.
- Produces: `node scripts/enable-revision-pdf.mjs --track <id> --apply` with an automatic JSON backup and a symmetric `--disable` mode.
- Produces: read-only live verifier for pilot flags, private artifact metadata, and callable output.

- [ ] **Step 1: Write failing pilot tests**

Assert the enablement script accepts only existing published tracks with valid revision sheets and languages, defaults to dry run, backs up both track and sheet before mutation, sets `tracks/{id}.revisionPdfEnabled=true` and `trackRevisionSheets/{id}.pdfEnabled=true`, and can disable both flags without deleting artifacts. Assert the initial allowlist contains only the Arabic/French HR pair.

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `node --test test/revision-pdf-pilot.test.mjs`

Expected: FAIL because the scripts do not exist.

- [ ] **Step 3: Implement enablement, rollback, and live verification scripts**

Reuse the existing Firebase Admin credential-loading convention. The verifier must never print signed URLs or candidate phone numbers; report only IDs, flags, artifact status, size, page count, and expiry duration.

- [ ] **Step 4: Run dry-run and full tests**

Run the enablement script without `--apply`, run the focused test, then run `npm test`.

Expected: dry run reports exactly two proposed pilot changes; all tests pass.

- [ ] **Step 5: Verify deployment prerequisites**

Confirm the Functions runtime service account can create V4 signed URLs (`iam.serviceAccounts.signBlob`) and the project has a default Storage bucket. Do not apply IAM changes silently; document the exact one-time command if the permission is absent.

- [ ] **Step 6: Deploy in safe order**

Deploy Storage and Firestore rules, then Functions, then candidate Hosting. Enable the two pilot tracks only after all deployments succeed.

- [ ] **Step 7: Run production smoke tests**

With a dedicated active test candidate, generate Arabic and French guides, verify watermark phone, file names, ten-minute URL expiry, offline opening, cache reuse on the second request, and denial after session displacement. Run `scripts/verify-revision-pdf-pilot.mjs` and save no signed URL or candidate PII in logs.

- [ ] **Step 8: Commit operator documentation**

```bash
git add scripts/enable-revision-pdf.mjs scripts/verify-revision-pdf-pilot.mjs test/revision-pdf-pilot.test.mjs README.md
git commit -m "docs: add revision PDF pilot operations"
```

### Task 8: Final Review and Rollout Gate

**Files:**
- Review only: all files changed in Tasks 1-7

**Interfaces:**
- Consumes: complete pilot implementation.
- Produces: verified pilot release or a rollback to disabled flags.

- [ ] **Step 1: Run complete verification**

Run `npm test`, focused renderer tests, both pilot renders, `pdfinfo`, `pdftotext`, and the live verifier. Expected: all automated checks pass and extracted content contains no question-bank or answer-key fields.

- [ ] **Step 2: Perform visual review of every pilot page**

Render all pages to PNG and inspect at mobile width and A4 print scale. Expected: zero shaping, clipping, overlap, watermark, pagination, header/footer, or source-link defects.

- [ ] **Step 3: Perform security review**

Verify anonymous, expired, inactive, wrong-track, and displaced-session candidates cannot receive a signed URL; direct Storage access is denied; no permanent URL is stored; logs contain no phone number or URL.

- [ ] **Step 4: Decide rollout**

If every gate passes, keep only the two pilot flags enabled. If any production gate fails, run the disable mode for both tracks and retain the existing online revision sheets unchanged.

- [ ] **Step 5: Final commit if review fixes were needed**

Commit only verified fixes with a focused message, then rerun the complete verification set.
