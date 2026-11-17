# CNSS Human-Resources Language Revision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Editorially revise all Arabic and French CNSS human-resources questions into realistic Bac+3 professional decisions with committee-style options and corrections.

**Architecture:** Organize the pass around the HR decision lifecycle: planning/organization, recruitment/onboarding, performance/training/compensation, and employee relations/ethics/data. Maintain a question-level ledger and treat generic fairness or automation text as a defect unless tied to the specific decision.

**Tech Stack:** JSON banks, Node.js ESM audits, `node:test`, CNSS semantic and draw verifiers.

**Spec:** `docs/superpowers/specs/2026-11-17-cnss-official-language-fingerprint-design.md`

## Global Constraints

- Preserve 270 questions, 90/90/90 weights, 90 cases, five options, one-to-four answers, IDs, categories, quotas, sources, and truth.
- Each case must identify decision maker, population, criterion/evidence, process, and professional risk when material.
- Generic AI, equality, documentation, or review distractors must be tied to the actual HR decision.
- French is edited independently and professionally.
- Do not publish in this plan.

## Review Focus

- Generic ethics language can look relevant while not answering the HR decision; topic-specific audit must reject it.
- A selection or appraisal criterion may be reliable but invalid for the job; options and explanations must preserve the distinction.
- Equal treatment must not erase relevant differences, and equity must not authorize undocumented favoritism.
- Personal-data safeguards must match purpose, access, retention, correction, and audit needs without inventing legal claims.
- French HR terminology may shift an operational procedure into a legal obligation; counterpart review must catch the change.

---

### Task 1: HR Editorial Gate and Review Ledger

**Files:**
- Modify: `scripts/audit-official-authoring-fingerprint.mjs`
- Modify: `test/cnss-official-authoring-fingerprint.test.mjs`
- Create: `scratchpad/cnss-240/hr-editorial-ledger.mjs`
- Create: `scratchpad/cnss-240/reports/cnss-hr-editorial-review.json`

**Interfaces:**
- Produces: HR-specific generic-distractor, case-component, and bilingual terminology reports plus 270 ledger entries.

- [ ] **Step 1: Add failing tests** for untethered fairness/automation/documentation options, missing case components, French calques, and incomplete ledger coverage.
- [ ] **Step 2: Run the fingerprint test** and confirm it fails on current unreviewed content.
- [ ] **Step 3: Implement HR audit classifiers** for decision maker, population, criterion/evidence, process, and risk.
- [ ] **Step 4: Generate the initial ledger** with no completed editorial flags.
- [ ] **Step 5: Commit** the gate and ledger scaffolding.

### Task 2: Revise Planning/Organization and Recruitment/Onboarding Arabic

**Files:**
- Modify: `scratchpad/cnss-240/cnss-gestionnaire-rh-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-hr-editorial-review.json`

**Interfaces:**
- Produces: reviewed Arabic questions for the first two HR decision stages.

- [ ] **Step 1: Inventory both category groups** and classify template, syntax, distractor, case, explanation, and source defects.
- [ ] **Step 2: Revise planning/organization items** around workload, competencies, timing, roles, authority, and evidence.
- [ ] **Step 3: Revise recruitment/onboarding items** around announced criteria, job analysis, validity/reliability, documented selection, and integration follow-up.
- [ ] **Step 4: Rewrite explanations** to apply the professional rule to the file and reject the nearest plausible alternative.
- [ ] **Step 5: Complete ledger entries and run Arabic HR tests.**
- [ ] **Step 6: Commit** the first Arabic batch.

### Task 3: Revise Performance/Training/Compensation and Relations/Ethics/Data Arabic

**Files:**
- Modify: `scratchpad/cnss-240/cnss-gestionnaire-rh-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-hr-editorial-review.json`

**Interfaces:**
- Produces: fully reviewed Arabic HR bank.

- [ ] **Step 1: Audit the remaining category groups** for generic safeguards not tied to the decision.
- [ ] **Step 2: Revise performance/training/compensation questions** around objectives, evidence, feedback, needs, effectiveness, internal consistency, and documented exceptions.
- [ ] **Step 3: Revise relations/ethics/data questions** around grievance independence, confidentiality, neutrality, relevant differences, purpose, access, retention, correction, and audit.
- [ ] **Step 4: Complete explanations and all Arabic ledger fields.**
- [ ] **Step 5: Run semantic, repetition, structure, and 2,000-draw verification.**
- [ ] **Step 6: Commit** the completed Arabic bank.

### Task 4: Independently Edit the Full French HR Bank

**Files:**
- Modify: `scratchpad/cnss-240/cnss-gestionnaire-rh-fr-official-style-candidate.json`
- Modify: `scratchpad/cnss-240/reports/cnss-hr-editorial-review.json`

**Interfaces:**
- Produces: idiomatic French HR counterpart with preserved professional meaning and truth.

- [ ] **Step 1: Enable failing French checks** for calques, terminology drift, generic wrappers, and modal divergence.
- [ ] **Step 2: Edit French by the four HR decision stages** using professional HR terminology.
- [ ] **Step 3: Compare every counterpart** for criterion, evidence, process, risk, modality, and key truth; mark ledger French review.
- [ ] **Step 4: Resolve all parity, syntax, and semantic audit failures.**
- [ ] **Step 5: Run both localized banks through 2,000 draws and targeted tests.**
- [ ] **Step 6: Commit** the French completion.

### Task 5: Final HR Acceptance Review

**Files:**
- Modify: `scratchpad/cnss-240/reports/cnss-hr-editorial-review.json`
- Test: `test/cnss-hr-quality.test.mjs`
- Test: `test/cnss-official-authoring-fingerprint.test.mjs`

**Interfaces:**
- Produces: accepted, unpublished HR pair and completed review record.

- [ ] **Step 1: Review a stratified bilingual sample** from every category and weight.
- [ ] **Step 2: Verify each sampled case's decision maker, evidence, process, and risk** and inspect the closest distractor.
- [ ] **Step 3: Run targeted HR/fingerprint tests, verifier, and `git diff --check`; expect zero failures.**
- [ ] **Step 4: Confirm all 270 ledger entries are complete and no generic safeguard remains detached from its HR decision.**
- [ ] **Step 5: Commit** final acceptance artifacts.
