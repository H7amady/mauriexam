# CNSS Final Exams Design

Date: 2026-11-19

## Objective

Add a distinct **Final Exam** experience to each of the six current CNSS tracks:

- Cadre économique — Arabic and French
- Cadre juridique — Arabic and French
- Gestionnaire des ressources humaines — Arabic and French

The final exam is a last-day predictive simulation. It is not a random draw from the existing bank. Each language/track receives a newly authored, fixed set of 60 questions selected to represent the closest defensible prediction of the official exam.

## Candidate Experience

- A subscribed candidate sees a separate `الامتحان النهائي` / `Examen final` action on the matching track card.
- Unsubscribed visitors and trial users cannot open or preview the final exam.
- The exam has 60 questions and a 120-minute timer.
- Candidates may repeat it without limit.
- Every repeat uses the same 60-question set, while shuffling question order and option order independently per attempt.
- An interrupted in-progress attempt resumes instead of starting a duplicate attempt.
- Completed attempts remain visible in attempt history and results.
- Final-exam attempts are clearly labelled and are not confused with ordinary simulations, chapter reviews, or trials.

## Content Contract

Each final exam must satisfy all shared engine rules:

- exactly 60 questions;
- exactly five options per question;
- one to four correct options, with no disclosed correct-answer count;
- 20 questions weighted 1.2, 20 weighted 1.8, and 20 weighted 3.0;
- per-box partial scoring through the existing clamped scoring engine;
- correct-option positions distributed across a–e without an exploitable source pattern;
- a varied correct-answer-count distribution across n=1/2/3/4;
- a meaningful mix of precise direct questions, analytical questions, and professional cases;
- calculations limited to short one- or two-step operations that do not require a calculator.

All 60 questions are authored from scratch. Existing bank questions may inform coverage gaps but must not be copied or mechanically rewritten.

## Predictive Authoring Method

The content will combine:

1. The official CNSS announcement and role/speciality requirements.
2. Mauritanian CNSS legal, institutional, and operational sources.
3. The language and construction fingerprint extracted from the supplied official Bac+5 economics/statistics and audit/control exams.
4. The patterns already confirmed from other official digital examinations: multi-select proposition testing, contextual qualifiers, credible neighbouring distractors, and longer professional scenarios.
5. Bac+3 calibration: preserve official-style reasoning and option quality without importing specialist Bac+5 econometrics, audit, or finance depth that exceeds the target level.

The Arabic and French versions are parallel final exams for their corresponding tracks. French content must be professionally authored in French, not exposed as Arabic text or as literal machine translation.

## Track Emphasis

### Cadre économique

Prioritize applied economics, public finance and money, basic accounting and financial analysis, data interpretation, social-protection economics and CNSS operations, governance, and programme evaluation. The final selection should favour interpretation and decision-making over advanced econometric derivations.

### Cadre juridique

Prioritize legal foundations, labour law and professional relations, social security and CNSS applications, obligations/contracts and relevant commercial law, administrative legality and disputes, confidentiality, data protection, ethics, and legal reasoning. Standalone generic arithmetic is excluded; any numeric reasoning must arise naturally inside a legal or social-security case.

### Gestionnaire des ressources humaines

Prioritize workforce planning, recruitment and onboarding, performance/training/career management, payroll and social declarations, labour law and occupational safety, professional relations, ethics, data, HR information systems, and workplace communication.

## Data Model

Final exams are stored separately from the ordinary approved question banks. A final-exam definition contains:

- a stable final-exam id;
- the parent track id;
- language;
- display name;
- status (`draft` or `live`);
- fixed question ids and full approved question payloads;
- question count and duration;
- version and publication timestamp.

Attempts use the existing `attempts` collection with an explicit `attemptKind: "final_exam"` and `finalExamId`. The normal `trackId` remains present for access checks, history, and reporting. Each new completed repeat creates a new attempt; only an existing in-progress final attempt is resumed.

## Access and Start Flow

Starting a final exam must:

1. authenticate the candidate and enforce the existing single-device session;
2. verify an active subscription/activation for the parent track;
3. load the live final-exam definition;
4. resume the candidate's matching in-progress final attempt when one exists;
5. otherwise create a new attempt from all 60 fixed questions;
6. shuffle question and option presentation without changing stable ids;
7. preserve the existing timer, offline snapshot, submission, scoring, and result flows.

The ordinary exam start flow and its unseen/wrong-question prioritization remain unchanged.

## Results and Reporting

- Results identify the attempt as `الامتحان النهائي` / `Examen final`.
- Final attempts use the normal detailed correction and score calculation.
- They are eligible for the official-exam leaderboard because they are full 60-question, 120-minute exams, but the leaderboard must allow ordinary and final exam results to be distinguished or filtered to prevent an accidental mixed comparison.
- Chapter-review and trial attempts remain excluded.

## Validation

Before publication, automated checks must verify:

- 60 questions and 20/20/20 weights for every final exam;
- five unique options and one to four correct answers per question;
- option ids, question ids, language fields, explanations, and sources are present;
- correct-position and n-distribution anti-pattern checks pass;
- no duplicate or near-duplicate stems within the final set or against its matching live bank;
- fixed-set start/resume/repeat behavior works;
- access is denied without an active parent-track subscription;
- Arabic and French labels, direction, questions, explanations, and results render correctly;
- existing ordinary simulations, reviews, trials, offline recovery, and leaderboard tests remain green.

## Release Sequence

1. Implement and test the final-exam data and attempt flow.
2. Author and validate the three Arabic final exams.
3. Author and validate the three French counterparts.
4. Publish definitions as draft and run production-safe verification.
5. Set all six final exams live and deploy the candidate application.
6. Verify one subscribed account can start, finish, review, and repeat a final exam without affecting ordinary attempts.

## Explicit Non-Goals

- No final exam for non-CNSS tracks in this release.
- No trial version of a final exam.
- No adaptive or personalized final-exam draw.
- No reuse of the ordinary 270-question banks as the final set.
- No attempt limit.

