# CNASS Agent d’affiliation Preparation Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish separate Arabic and French educational preparation tracks for Agent d’affiliation — CNASS, each with an in-depth learning reference and a verified 120-question training bank.

**Architecture:** Reuse MauriExam’s existing Track, question-bank, chapter-review and revision-sheet flows. Author primary-source-backed Arabic content first, validate it offline, then create a meaning-equivalent French adaptation and validate both before any production publication. No new free-response engine is introduced; written and interview preparation live in structured revision-sheet sections.

**Tech Stack:** Node.js ESM scripts, Firebase Admin SDK/Firestore, JSON content artifacts, existing MauriExam bank importer/verifier and revision-sheet publisher.

**Spec:** `docs/superpowers/specs/2026-10-16-cnass-preparation-packages-design.md`

## Global Constraints

- Product wording is “برنامج التحضير لوظيفة وكيل انتساب — CNASS” / “Programme de préparation au poste d’Agent d’affiliation — CNASS”.
- Never describe the product as an official simulation or claim that the 2026 selection uses QCM.
- State that the official 2026 selection format is unconfirmed, MauriExam is not affiliated with CNASS, and topic appearance is not guaranteed.
- Create separate tracks: `cnass-agent-affiliation-ar` and `cnass-agent-affiliation-fr`.
- Each track contains exactly 120 approved questions across six chapters, including at least 24 substantial practical situations.
- Each bank uses five options, varied correct-answer counts, shuffled source positions and internal 40/40/40 weights for platform compatibility only.
- Each revision sheet contains real teaching material, an explained glossary, distinction cards, 15–20 written prompts with answer outlines and 20 interview questions with evaluation criteria.
- Arabic and French are parallel adaptations, not literal translations; facts, difficulty, intent and correct answers remain equivalent.
- CNSS content and questions are not source material for CNASS.
- Primary official CNASS sources override secondary sources and older official material when current procedures conflict.
- Production writes are backup-first and occur only after offline validation and explicit final review.

## Review Focus

- A current CNASS page conflicts with an older brochure: retain the current rule, record both dates and flag the superseded statement in the source matrix.
- A role duty is inferred only from the title: label it as a preparation assumption and exclude it from factual recall questions until a job description confirms it.
- French text is grammatically valid but changes the correct answer or legal meaning: equivalence QA must fail the pair.
- A “case” is only a direct question wrapped in a name: case-count QA must require a decision, evidence conflict or procedural sequence.
- A package passes bank QA but its revision sheet contains headlines rather than instruction: reference QA must enforce substantive bullets, sources, written-answer outlines and interview criteria.

---

### Task 1: Build the official source dossier and evidence matrix

**Files:**
- Create: `references/source-material/cnass-agent-affiliation/README.md`
- Create: `references/source-material/cnass-agent-affiliation/source-matrix.json`
- Create: `references/source-material/cnass-agent-affiliation/official/` (downloaded official PDFs or saved source extracts)
- Test: `test/cnass-package.test.mjs`

**Interfaces:**
- Consumes: official CNASS regulation, service, membership, contribution, provider, office, agent and documentation pages.
- Produces: `source-matrix.json` entries shaped as `{ id, title, url, publisher, publishedOrUpdated, accessed, authority, supports, notes }` and stable source IDs used by both language artifacts.

- [ ] **Step 1: Write the failing source-dossier test**

Add `test/cnass-package.test.mjs` asserting that the matrix has at least eight official CNASS sources; every entry has a HTTPS URL, access date and non-empty `supports`; at least one source covers each of institution, membership, contributions, access to care, conventioning, territorial service and the governing regulation; and no CNSS source appears.

- [ ] **Step 2: Run the source-dossier test and verify RED**

Run: `node --test test/cnass-package.test.mjs`

Expected: FAIL because `source-matrix.json` does not exist.

- [ ] **Step 3: Collect and document the official source dossier**

Save authoritative material under `official/`, write provenance and conflict-resolution rules in `README.md`, and populate `source-matrix.json`. Record the retrieval date and distinguish current service pages from historical recruitment evidence.

- [ ] **Step 4: Run the source-dossier test and verify GREEN**

Run: `node --test test/cnass-package.test.mjs`

Expected: PASS for the source-dossier assertions.

- [ ] **Step 5: Commit the source dossier**

```bash
git add references/source-material/cnass-agent-affiliation test/cnass-package.test.mjs
git commit -m "docs: collect CNASS affiliation sources"
```

### Task 2: Add a package-specific offline quality gate

**Files:**
- Create: `scripts/verify-cnass-preparation-package.mjs`
- Modify: `test/cnass-package.test.mjs`

**Interfaces:**
- Consumes: `verifyCnassPackage({ bank, sheet, language, sourceMatrix })` inputs loaded from JSON.
- Produces: an exported validator returning `{ failures: string[], metrics: object }` and a CLI accepting `<bankFile> <sheetFile> <language> <sourceMatrixFile> [counterpartBankFile]` with nonzero exit on failure.

- [ ] **Step 1: Write failing validator behavior tests**

Test literal fixtures for: missing uncertainty disclaimer; 119 questions; fewer than six chapters; fewer than 24 decision-bearing cases; absent source IDs; missing written/interview sections; exactly translated French with an altered correct-answer set; and a valid minimal structural fixture. Assert the specific failure class, not source text.

- [ ] **Step 2: Run the validator tests and verify RED**

Run: `node --test test/cnass-package.test.mjs`

Expected: FAIL because the validator module/export does not exist.

- [ ] **Step 3: Implement the package validator**

Export `verifyCnassPackage({ bank, sheet, language, sourceMatrix, counterpartBank = null })`. Validate exact counts, six named chapters, five options, 40/40/40 weights, practical-case metadata, source IDs, disclaimer flags, written prompt/interview counts, substantive section content and optional cross-language identity/correct-answer equivalence.

- [ ] **Step 4: Run tests and verify GREEN**

Run: `node --test test/cnass-package.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit the quality gate**

```bash
git add scripts/verify-cnass-preparation-package.mjs test/cnass-package.test.mjs
git commit -m "test: gate CNASS preparation packages"
```

### Task 3: Author the Arabic learning reference

**Files:**
- Create: `scratchpad/cnass-agent-affiliation-ar-revision.json`
- Modify: `test/cnass-package.test.mjs`

**Interfaces:**
- Consumes: Task 1 source IDs and the six Arabic chapters fixed by the spec.
- Produces: a revision-sheet JSON accepted by `validateRevisionSheet` and Task 2’s package validator.

- [ ] **Step 1: Add failing Arabic-reference assertions**

Assert six substantive instructional chapters; explained glossary entries; distinction cards; 15–20 written prompts each with an answer outline; exactly 20 interview questions each with strong-answer criteria and common mistakes; official-format disclaimer; and source IDs resolving through the source matrix.

- [ ] **Step 2: Run the Arabic-reference tests and verify RED**

Run: `node --test test/cnass-package.test.mjs`

Expected: FAIL because the Arabic revision artifact is missing.

- [ ] **Step 3: Author the Arabic revision sheet**

Cover institution/insurance fundamentals, eligible populations and membership modes, file verification/data entry, field affiliation and communication, contribution/renewal/card follow-up, and confidentiality/traceability/fraud/escalation. Teach procedures and concepts with examples; do not use study-advice-only bullets.

- [ ] **Step 4: Validate the reference**

Run: `node --test test/cnass-package.test.mjs`

Run: `node -e "import('./candidate-app/public/revision-core.js').then(({validateRevisionSheet})=>{const fs=require('fs');const x=JSON.parse(fs.readFileSync('scratchpad/cnass-agent-affiliation-ar-revision.json'));if(!validateRevisionSheet(x))process.exit(1)})"`

Expected: both commands exit 0.

- [ ] **Step 5: Commit the Arabic reference**

```bash
git add scratchpad/cnass-agent-affiliation-ar-revision.json test/cnass-package.test.mjs
git commit -m "content: add Arabic CNASS affiliation reference"
```

### Task 4: Author and verify the Arabic 120-question bank

**Files:**
- Create: `scratchpad/cnass-agent-affiliation-ar-bank.json`
- Modify: `test/cnass-package.test.mjs`

**Interfaces:**
- Consumes: Arabic reference, source matrix and six chapter names from Task 3.
- Produces: import-compatible bank JSON with stable question IDs, `caseStudy` and `sourceIds` metadata.

- [ ] **Step 1: Add failing Arabic-bank assertions**

Assert exactly 120 unique IDs; six chapters; at least 24 decision-bearing cases; 40 questions per weight; five meaningful options; 1–4 correct answers with no dominant fixed pattern; every institutional/procedural question linked to a source ID; and no wording claiming the bank reproduces the official exam.

- [ ] **Step 2: Run the Arabic-bank tests and verify RED**

Run: `node --test test/cnass-package.test.mjs`

Expected: FAIL because the Arabic bank is missing.

- [ ] **Step 3: Author the Arabic bank**

Allocate 20 questions per chapter. Use direct knowledge checks, procedural sequencing, document/evidence discrimination and substantial workplace cases. Keep distractors professionally plausible and explanations rigorous; do not transfer questions from CNSS or unrelated banks.

- [ ] **Step 4: Run offline quality gates**

Run: `node --test test/cnass-package.test.mjs`

Run: `node scripts/verify-cnass-preparation-package.mjs scratchpad/cnass-agent-affiliation-ar-bank.json scratchpad/cnass-agent-affiliation-ar-revision.json ar references/source-material/cnass-agent-affiliation/source-matrix.json`

Expected: both commands pass with 120 questions, six chapters, at least 24 cases and 40/40/40 weights.

- [ ] **Step 5: Commit the Arabic bank**

```bash
git add scratchpad/cnass-agent-affiliation-ar-bank.json test/cnass-package.test.mjs
git commit -m "content: add Arabic CNASS affiliation bank"
```

### Task 5: Stage the Arabic track and run live-draw verification locally

**Files:**
- Create: `scripts/stage-cnass-agent-affiliation.mjs`
- Modify: `test/cnass-package.test.mjs`

**Interfaces:**
- Consumes: Task 3/4 Arabic artifacts.
- Produces: idempotent staging for `cnass-agent-affiliation-ar`, with `published: false`, `trialEnabled: false`, 60-question quotas of 10 per chapter, internal `bank-proportional` weight policy and matching hidden draw config. Its `--verify --draws=N` mode reads without mutation and runs N real draws.

- [ ] **Step 1: Add failing staging-plan tests**

Test the pure plan builder with literal expectations for track ID/name/language, six quotas totaling 60, unpublished state, disabled trial, uncertainty disclaimer metadata and hidden config parity. Include a test rejecting a missing or 59-total quota map.

- [ ] **Step 2: Run tests and verify RED**

Run: `node --test test/cnass-package.test.mjs`

Expected: FAIL because the staging plan builder is missing.

- [ ] **Step 3: Implement idempotent emulator-first staging**

Export `buildTrackPlan(language, bank)` and make the CLI require `--apply`. Reuse existing import schema conventions, preserve stable question IDs, create/update `trackConfigs`, and keep the Track unpublished.

- [ ] **Step 4: Stage against emulators and verify draws**

In terminal 1 run: `npm run emulators`

In terminal 2 run: `node scripts/stage-cnass-agent-affiliation.mjs ar scratchpad/cnass-agent-affiliation-ar-bank.json scratchpad/cnass-agent-affiliation-ar-revision.json --apply`

Then run: `node scripts/verify-question-bank.mjs cnass-agent-affiliation-ar`

Then run: `node scripts/stage-cnass-agent-affiliation.mjs ar scratchpad/cnass-agent-affiliation-ar-bank.json scratchpad/cnass-agent-affiliation-ar-revision.json --verify --draws=200`

Expected: staging is idempotent; all 200 draws succeed; bank QA reports no exploitable fixed pattern.

- [ ] **Step 5: Commit staging support**

```bash
git add scripts/stage-cnass-agent-affiliation.mjs test/cnass-package.test.mjs
git commit -m "feat: stage CNASS affiliation tracks"
```

### Task 6: Produce the French learning reference and bank

**Files:**
- Create: `scratchpad/cnass-agent-affiliation-fr-revision.json`
- Create: `scratchpad/cnass-agent-affiliation-fr-bank.json`
- Modify: `test/cnass-package.test.mjs`

**Interfaces:**
- Consumes: reviewed Arabic artifacts, shared source IDs and official French CNASS sources.
- Produces: French artifacts with stable counterpart IDs and identical answer/weight/case/source semantics.

- [ ] **Step 1: Add failing cross-language equivalence tests**

Assert 120 one-to-one question counterparts; matching chapter allocation, weights, correct option IDs, case flags and source IDs; non-empty natural French stems/options/explanations; six French teaching chapters; 15–20 written prompts and 20 interview questions.

- [ ] **Step 2: Run equivalence tests and verify RED**

Run: `node --test test/cnass-package.test.mjs`

Expected: FAIL because French artifacts are absent.

- [ ] **Step 3: Author the French adaptation**

Adapt concepts into professional Mauritanian French. Preserve semantics while correcting expressions that would be unnatural as literal Arabic translations. Use official French terminology from CNASS sources.

- [ ] **Step 4: Run French and paired quality gates**

Run: `node --test test/cnass-package.test.mjs`

Run: `node scripts/verify-cnass-preparation-package.mjs scratchpad/cnass-agent-affiliation-fr-bank.json scratchpad/cnass-agent-affiliation-fr-revision.json fr references/source-material/cnass-agent-affiliation/source-matrix.json scratchpad/cnass-agent-affiliation-ar-bank.json`

Then run: `node -e "import('./candidate-app/public/revision-core.js').then(({validateRevisionSheet})=>{const fs=require('fs');const x=JSON.parse(fs.readFileSync('scratchpad/cnass-agent-affiliation-fr-revision.json'));if(!validateRevisionSheet(x))process.exit(1)})"`

Expected: all checks pass; no semantic divergence is reported.

- [ ] **Step 5: Commit the French package**

```bash
git add scratchpad/cnass-agent-affiliation-fr-bank.json scratchpad/cnass-agent-affiliation-fr-revision.json test/cnass-package.test.mjs
git commit -m "content: add French CNASS affiliation package"
```

### Task 7: Stage both production tracks without publishing

**Files:**
- Modify: `scripts/stage-cnass-agent-affiliation.mjs`
- Create: `scratchpad/backups/cnass-agent-affiliation-<timestamp>.json` (generated, not committed)

**Interfaces:**
- Consumes: both validated language packages.
- Produces: production Firestore draft tracks, questions, hidden configs and revision sheets with `published: false` and `trialEnabled: false`.

- [ ] **Step 1: Run all offline tests immediately before writing**

Run: `node --test test/cnass-package.test.mjs`

Run both package-validator CLI commands.

Expected: zero failures.

- [ ] **Step 2: Generate and inspect a production dry-run plan**

Run the staging script without `--apply` for both languages. Confirm exact IDs, 120 questions each, 20 questions per chapter, 40/40/40 weights, 60-total quotas and unpublished flags.

- [ ] **Step 3: Apply backup-first production staging**

Run with credentials and `--apply`. The script must save any existing target documents/questions/revision sheets/configs before mutation and refuse to touch similarly named CNSS tracks.

- [ ] **Step 4: Verify production draft state**

Run: `node scripts/verify-question-bank.mjs cnass-agent-affiliation-ar`

Run: `node scripts/verify-question-bank.mjs cnass-agent-affiliation-fr`

Run: `node scripts/stage-cnass-agent-affiliation.mjs ar scratchpad/cnass-agent-affiliation-ar-bank.json scratchpad/cnass-agent-affiliation-ar-revision.json --verify --draws=200`

Run: `node scripts/stage-cnass-agent-affiliation.mjs fr scratchpad/cnass-agent-affiliation-fr-bank.json scratchpad/cnass-agent-affiliation-fr-revision.json --verify --draws=200`

Expected: both complete packages are present and inaccessible to candidates.

- [ ] **Step 5: Commit any final staging-script corrections**

```bash
git add scripts/stage-cnass-agent-affiliation.mjs test/cnass-package.test.mjs
git commit -m "fix: harden CNASS affiliation staging"
```

### Task 8: Final editorial gate and controlled publication

**Files:**
- Modify only if review finds defects: the four package JSON artifacts.
- Generated backup: `scratchpad/backups/cnass-agent-affiliation-publication-<timestamp>.json`

**Interfaces:**
- Consumes: production drafts that passed Task 7.
- Produces: two live tracks only after explicit operator approval, with the agreed candidate-facing disclaimer and sellable learning references.

- [ ] **Step 1: Review every Arabic question and answer semantically**

Check stem/option logic, correct sets, explanations, source support, case realism, level, clues, ambiguous negatives and meta-authoring artifacts. Record zero unresolved findings.

- [ ] **Step 2: Review every French counterpart and cross-language pair**

Check professional French, terminology, semantic equivalence and identical scoring intent. Record zero unresolved findings.

- [ ] **Step 3: Run the complete final verification**

Run the package tests, both package validators, both live-bank verifiers, 500 randomized draws per track and Firestore readback of revision sheets/configs.

Expected: zero failures; each track is still unpublished at this point.

- [ ] **Step 4: Obtain explicit operator approval to publish**

Present counts, chapters, case share, written/interview content, source coverage and any remaining uncertainty. Do not publish based only on completing the files.

- [ ] **Step 5: Publish and verify candidate visibility**

Backup the two Track documents, set `published: true`, and set `trialEnabled` only to the operator-approved value. Verify through the candidate UI that each language shows the correct chapters and revision sheet and can start a real draw.

- [ ] **Step 6: Commit final content corrections and publication audit**

```bash
git add scratchpad/cnass-agent-affiliation-*-bank.json scratchpad/cnass-agent-affiliation-*-revision.json test/cnass-package.test.mjs scripts/stage-cnass-agent-affiliation.mjs
git commit -m "content: finalize CNASS affiliation preparation"
```
