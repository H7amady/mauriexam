# CNSS Legal Language Revision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Editorially revise all Arabic and French CNSS legal questions to reproduce the committee's legal drafting voice while preserving Mauritanian legal scope, sources, and answer truth.

**Architecture:** Review questions by legal function rather than by length: source/qualification, jurisdiction, evidence, procedure, effect, deadline, and remedy. Arabic and French pass independently, with a shared question-level ledger and final bilingual proposition check.

**Tech Stack:** JSON banks, Node.js ESM audits, `node:test`, semantic option detector, CNSS draw verifier.

**Spec:** `docs/superpowers/specs/2026-11-17-cnss-official-language-fingerprint-design.md`

## Global Constraints

- Preserve 270 questions, 90/90/90 weights, 90 cases, five options, one-to-four answers, IDs, categories, quotas, sources, and truth.
- Do not turn every 3-point item into a long case; close doctrinal discrimination may carry difficulty.
- Do not import tax-law content or clerk-exam content.
- French must use idiomatic legal terminology and preserve scope and modality.
- Do not publish in this plan.

## Review Focus

- A change from `may` to `must` or from condition to consequence silently changes truth; bilingual modal checks must catch it.
- A real rule from another branch of law is a distractor only when the explanation states why scope fails.
- Jurisdiction, admissibility, evidence, procedure, and merits must not be conflated.
- A case must identify enough actor/document/action context to qualify it without invented facts.
- Source-backed uncertainty must remain explicit rather than being resolved through confident prose.

---

### Task 1: Legal Editorial Gate and Review Ledger

**Files:**
- Modify: `scripts/audit-official-authoring-fingerprint.mjs`
- Modify: `test/cnss-official-authoring-fingerprint.test.mjs`
- Create: `scratchpad/cnss-240/legal-editorial-ledger.mjs`
- Create: `scratchpad/cnss-240/reports/cnss-legal-editorial-review.json`

**Interfaces:**
- Produces: legal-function flags and 270 question-level review records.

- [ ] **Step 1: Add failing tests** for legal modal divergence, generic cross-topic distractors, unexplained scope failures, and incomplete ledger coverage.
- [ ] **Step 2: Run the fingerprint test** and confirm failures identify unreviewed questions.
- [ ] **Step 3: Implement legal audit classifiers** for authority, source, procedure, evidence, effect, deadline, and remedy language.
- [ ] **Step 4: Generate the unreviewed ledger** and rerun tests.
- [ ] **Step 5: Commit** the gate and ledger.

### Task 2: Revise General/Labour/Social-Security Arabic

**Files:**
- Modify: `scratchpad/cnss-240/cnss-cadre-juridique-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-legal-editorial-review.json`

**Interfaces:**
- Produces: reviewed Arabic questions for foundations, labour relations, and CNSS law.

- [ ] **Step 1: Inventory and classify every question** in the three categories by legal function and defect type.
- [ ] **Step 2: Revise stems** to state a precise distinction or concrete disputed act without pedagogical commentary.
- [ ] **Step 3: Revise options** into materially distinct rules, conditions, procedures, effects, exceptions, or remedies.
- [ ] **Step 4: Rewrite explanations** to identify source/qualification, apply facts, and reject the nearest distractor.
- [ ] **Step 5: Complete ledger fields and run Arabic legal semantic tests.**
- [ ] **Step 6: Commit** the first Arabic batch.

### Task 3: Revise Contracts/Companies, Public Law/Litigation, and Logic Arabic

**Files:**
- Modify: `scratchpad/cnss-240/cnss-cadre-juridique-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-legal-editorial-review.json`

**Interfaces:**
- Produces: fully reviewed Arabic legal bank.

- [ ] **Step 1: Classify remaining questions** and flag any proposition unsupported by the cited source.
- [ ] **Step 2: Revise private/public law cases** with actor, instrument, disputed act, evidence, and requested consequence.
- [ ] **Step 3: Revise logic/arithmetic items** so they test professional reasoning and manageable calculations rather than legal trivia.
- [ ] **Step 4: Complete explanations and ledger** while preserving keys.
- [ ] **Step 5: Run semantic, repetition, structural, and 2,000-draw checks.**
- [ ] **Step 6: Commit** the completed Arabic bank.

### Task 4: Independently Edit the Full French Legal Bank

**Files:**
- Modify: `scratchpad/cnss-240/cnss-cadre-juridique-fr-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-legal-editorial-review.json`

**Interfaces:**
- Produces: idiomatic French legal counterpart with matched truth and modality.

- [ ] **Step 1: Enable failing checks** for calques, modal changes, Arabic leakage, and legal-function divergence.
- [ ] **Step 2: Edit all six French categories** using source-consistent terminology.
- [ ] **Step 3: Compare each option's scope, condition, modality, authority, and effect** with Arabic; mark ledger review.
- [ ] **Step 4: Run bilingual parity and semantic duplicate tests** and resolve all IDs.
- [ ] **Step 5: Run both-bank draw verification.**
- [ ] **Step 6: Commit** the French completion.

### Task 5: Final Legal Acceptance Review

**Files:**
- Modify: `scratchpad/cnss-240/reports/cnss-legal-editorial-review.json`
- Test: `test/cnss-semantic-options.test.mjs`
- Test: `test/cnss-official-authoring-fingerprint.test.mjs`

**Interfaces:**
- Produces: accepted, unpublished legal pair and completed review record.

- [ ] **Step 1: Review a stratified bilingual sample** from every category and weight.
- [ ] **Step 2: Verify source fit and nearest-distractor explanations** for the sample.
- [ ] **Step 3: Run all targeted legal/fingerprint tests, the verifier, and `git diff --check`; expect zero failures.**
- [ ] **Step 4: Confirm all 270 ledger entries are complete with no unresolved legal uncertainty hidden in prose.**
- [ ] **Step 5: Commit** final acceptance artifacts.
