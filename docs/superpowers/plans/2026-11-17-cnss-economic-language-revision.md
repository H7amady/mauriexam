# CNSS Economic Language Revision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Editorially revise all 270 Arabic and 270 French CNSS economic questions so their language and option construction match the official committee authoring fingerprint while preserving economic truth and bank structure.

**Architecture:** Treat Arabic as the semantic master but edit French independently for idiomatic professional language. Work category-by-category, record question-level review decisions, and reject each batch at the existing structural/semantic boundary before it can be accepted.

**Tech Stack:** JSON question banks, Node.js ESM audit/build scripts, `node:test`, existing CNSS draw and semantic verifiers.

**Spec:** `docs/superpowers/specs/2026-11-17-cnss-official-language-fingerprint-design.md`

## Global Constraints

- Preserve exactly 270 questions, 90/90/90 weights, 90 cases, five options, one-to-four correct answers, category inventory, quotas, IDs, sources, and key truth.
- Do not copy tax content; use the official tax exam only as an authoring-method reference.
- French is independently edited, not mechanically translated.
- Do not publish as part of this plan.
- Do not manufacture uniqueness by adding wrappers around repeated propositions.

## Review Focus

- A fluent but false option must remain unkeyed after stylistic revision; parity tests pin keys and option identity.
- A numerical case must preserve its base, period, unit, and economic interpretation; the category review records these checks.
- A French sentence may be idiomatic while silently changing scope; bilingual proposition review must reject it.
- A concise valid question must not be inflated with irrelevant facts; the manual ledger records whether every case fact is material.
- Repeated definitions across weights must test different cognition rather than differ only in their opening phrase; tier tests and batch review enforce this.

---

### Task 1: Make the Editorial Gate Measure Committee Voice

**Files:**
- Modify: `scripts/audit-official-authoring-fingerprint.mjs`
- Modify: `test/cnss-official-authoring-fingerprint.test.mjs`
- Create: `scratchpad/cnss-240/economic-editorial-ledger.mjs`
- Create: `scratchpad/cnss-240/reports/cnss-economic-editorial-review.json`

**Interfaces:**
- Produces: `auditBank(bank, lang)` with template, syntax, stem-echo, case-anchor, and tier reports.
- Produces: ledger entries `{ questionId, category, arReviewed, frReviewed, keyVerified, sourceVerified, notes }`.

- [ ] **Step 1: Add failing economic tests** asserting zero known wrappers, zero dependent option fragments, no stem echoes above 2%, and a ledger entry for every Arabic question.
- [ ] **Step 2: Run** `node --test --test-concurrency=1 test/cnss-official-authoring-fingerprint.test.mjs` and confirm the new assertions fail on unreviewed ledger state.
- [ ] **Step 3: Implement focused audit helpers** for incomplete syntax, generic distractor reuse across unrelated topics, and Arabic/French ledger completeness.
- [ ] **Step 4: Generate the initial 270-entry ledger** without marking any editorial decision complete.
- [ ] **Step 5: Run the test again** and confirm only content-review assertions remain failing.
- [ ] **Step 6: Commit** gate and ledger scaffolding.

### Task 2: Revise Macro/Micro and Public-Finance Arabic

**Files:**
- Modify: `scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-economic-editorial-review.json`

**Interfaces:**
- Consumes: Task 1 audit and ledger schema.
- Produces: reviewed Arabic questions for `الاقتصاد الكلي والجزئي` and `المالية العامة والنقود`.

- [ ] **Step 1: Run the audit filtered to both categories** and save failing IDs in the ledger notes.
- [ ] **Step 2: Revise every stem and option** so direct questions test definitions, analytical questions test conditions/distinctions, and cases test material economic facts.
- [ ] **Step 3: Verify each changed option's truth** against its existing source and preserve `correctAnswers` unless the proposition itself is corrected with documented justification.
- [ ] **Step 4: Mark Arabic review/key/source fields** for all questions in both categories.
- [ ] **Step 5: Run** economic structural, fingerprint, and draw verification; expect all Arabic gates for these categories to pass.
- [ ] **Step 6: Commit** the two-category Arabic batch.

### Task 3: Revise Accounting/Quantitative and Social/Governance Arabic

**Files:**
- Modify: `scratchpad/cnss-240/cnss-cadre-economique-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-economic-editorial-review.json`

**Interfaces:**
- Produces: fully reviewed Arabic economic bank.

- [ ] **Step 1: Audit the remaining four categories** and classify issues as stem, option, key, explanation, or source.
- [ ] **Step 2: Revise accounting and quantitative questions** while preserving bases, units, periods, denominators, and causal limits.
- [ ] **Step 3: Revise social-protection and governance questions** around coverage, equity, sustainability, targeting, controls, baselines, and evaluation design.
- [ ] **Step 4: Rewrite explanations** to state method, material fact, accepted conclusion, and plausible rejection.
- [ ] **Step 5: Complete all Arabic ledger fields** and run the full Arabic verifier and 2,000-draw simulation.
- [ ] **Step 6: Commit** the completed Arabic bank.

### Task 4: Independently Edit the Full French Economic Bank

**Files:**
- Modify: `scratchpad/cnss-240/cnss-cadre-economique-fr-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-economic-editorial-review.json`

**Interfaces:**
- Consumes: final Arabic propositions and stable identity/key structure.
- Produces: idiomatic French counterparts with unchanged truth.

- [ ] **Step 1: Add/enable failing French checks** for calques, Arabic leakage, repeated wrappers, dependent syntax, and proposition divergence.
- [ ] **Step 2: Edit French by the same six categories** using professional economic terminology from the existing sources.
- [ ] **Step 3: Compare each counterpart** for proposition scope, negation, condition, unit, period, and key truth; mark ledger French review.
- [ ] **Step 4: Run bilingual parity and language tests** and resolve every flagged ID without changing Arabic merely to fit French.
- [ ] **Step 5: Run 2,000 draws on both localized banks** and the complete economic test set.
- [ ] **Step 6: Commit** the French completion.

### Task 5: Final Economic Acceptance Review

**Files:**
- Modify: `scratchpad/cnss-240/reports/cnss-economic-editorial-review.json`
- Test: `test/cnss-economic-quality.test.mjs`
- Test: `test/cnss-official-authoring-fingerprint.test.mjs`

**Interfaces:**
- Produces: accepted, unpublished economic pair and complete review record.

- [ ] **Step 1: Draw a stratified sample** covering every category and weight in both languages.
- [ ] **Step 2: Manually review the sample** for committee voice, material facts, plausible distractors, rigorous correction, and source fit.
- [ ] **Step 3: Run** targeted economic tests, semantic verification, `verify-cnss-240.mjs`, and `git diff --check`; expect zero failures.
- [ ] **Step 4: Confirm the ledger has 270 fully reviewed entries** and no unresolved notes.
- [ ] **Step 5: Commit** the accepted unpublished pair and final review record.
