# CNSS Official-Language Fingerprint Editorial Revision

## Purpose

Revise the Arabic and French question banks for the three CNSS tracks so that their language, question construction, options, and corrections reproduce the authoring method observed in the completed official `Inspecteur des Impôts` exam without importing its tax content.

The three target tracks are:

1. `cnss-cadre-economique` / French counterpart
2. `cnss-cadre-juridique` / French counterpart
3. `cnss-gestionnaire-rh` / French counterpart

The official tax exam is evidence of the committee's authoring voice and reasoning architecture only. Each CNSS bank must retain its own specialty, sources, category scope, and professional context.

## Outcomes

Each revised bank must:

- read like a professionally reviewed Mauritanian Bac+3 competition exam;
- use direct administrative and academic language rather than training-platform commentary;
- distinguish the cognitive role of direct, analytical, and applied questions;
- use complete, independent answer options;
- use plausible distractors that fail for a defensible condition, scope, authority, procedure, or factual reason;
- explain the answer through rule, application, and conclusion;
- preserve the approved bank inventory, answer truth, references, and draw behavior.

## Scope and Invariants

The revision covers all 270 questions in Arabic and all 270 corresponding questions in French for each of the three tracks: 1,620 localized question records in total.

The following invariants must not change:

- 270 questions per localized bank;
- 90 questions at each weight: 1.2, 1.8, and 3.0;
- 90 case-study questions per bank;
- five options per question;
- one to four correct answers;
- stable question identity and Arabic/French counterpart alignment;
- category inventory and 60-question draw quotas;
- primary or authoritative source references;
- substantive truth of every keyed and unkeyed option;
- live publication state until a separate publish command is explicitly requested.

## Official Authoring Fingerprint

### Question stems

Direct questions state the concept or distinction plainly and ask for the applicable propositions. They do not announce the pedagogical objective or repeat the chapter title unnecessarily.

Analytical questions introduce a disagreement, boundary, condition, or competing interpretation. They ask the candidate to separate neighboring concepts or identify the conditions under which a proposition holds.

Applied questions present a concrete file, decision, report, transaction, employment situation, or institutional action. Every material fact must contribute to qualification or exclusion. A case normally contains:

1. a concrete actor and action;
2. relevant facts, figures, documents, or timing;
3. an assertion, decision, omission, or dispute to test;
4. a concise request for the defensible conclusions.

Length alone is not a quality measure. No filler may be added merely to make a case longer.

### Arabic voice

Arabic must use clear professional administrative language. Preferred constructions include terms such as `يترتب`, `يقتضي`, `يخضع`, `يشترط`, `ما لم`, `ضمن حدود`, and `لا يكفي` when they express the actual rule.

The revision must remove recurring authoring commentary such as:

- `عند تطبيق المفهوم على الوقائع المعروضة`;
- `من حيث التعريف الدقيق`;
- `عند التمييز بين تفسيرات`;
- `لضبط النطاق المهني` when used as a repeated wrapper;
- `في موضوع` or `في ملف` when it only repeats the stem rather than applying a fact.

Arabic options must be grammatical standalone propositions. They must not depend on an omitted lead-in, contain unnecessary quotation marks around the topic, or repeat the stem as a prefix.

### French voice

French is edited independently after the Arabic semantic revision. It must be idiomatic professional French, not a word-for-word translation. Administrative and technical terms must follow the terminology of the track's references.

The revision must remove recurring wrappers such as:

- `Au regard de la définition précise...`;
- `Pour distinguer les interprétations...`;
- `Compte tenu du fait...` when it merely copies the stem;
- `Dans le dossier où...` when it adds no legal, economic, or HR function.

French and Arabic may differ syntactically, but must preserve the same proposition, truth value, weight, case status, category, and topic intent.

### Options and distractors

Each set of five options must contain materially distinct propositions. An option may express a rule, condition, authority, procedure, evidence requirement, effect, exception, or limitation.

A strong distractor should be one of the following:

- a real rule applied outside its scope;
- a correct consequence whose necessary condition is absent;
- a confusion between authority, procedure, evidence, and substantive effect;
- an overbroad conclusion from incomplete data;
- a plausible calculation using the wrong base, denominator, period, or classification;
- a professional action that omits documentation, contradiction, review, or another necessary safeguard.

Forbidden distractors include absurd statements, generic claims reusable in unrelated chapters, simple negations with no professional plausibility, and duplicated propositions disguised by framing text.

### Explanations

Every explanation must identify:

1. the controlling concept, rule, or method;
2. the material fact or distinction;
3. why the accepted propositions follow;
4. why the most plausible rejected proposition fails.

Explanations must not reproduce the options as an unexplained list. They must not claim a Mauritanian legal or institutional fact without a matching authoritative reference.

## Track-Specific Application

### Economic track

The language must emphasize assumptions, units, periods, denominators, nominal-versus-real distinctions, causality limits, opportunity costs, budget and monetary transmission, accounting effects, protection-social sustainability, and evaluation design.

Cases should resemble economic notes, financial reports, datasets, budget decisions, accounting treatments, targeting choices, and program evaluations. Difficulty must come from interpreting evidence and competing consequences, not from calculator-dependent arithmetic.

### Legal track

The language must separate source, hierarchy, jurisdiction, qualification, proof, procedure, effect, deadline, and remedy. Cases should identify the actor, instrument, disputed act, documents, and requested legal consequence.

The revision must not make every 3-point item long or convert every direct legal distinction into a case. Legal difficulty may arise from close doctrinal distinctions and several real neighboring rules.

### Human-resources track

The language must reflect actual HR files and decisions: workforce planning, job descriptions, recruitment, assessment, onboarding, training, performance, compensation, employee relations, grievances, ethics, and data governance.

Cases should identify the decision maker, employee or candidate population, criterion, evidence, process, and professional risk. Generic fairness or automation distractors must be tied to the specific HR decision rather than reused unchanged.

## Editorial Workflow

Work proceeds in this order:

1. economic Arabic;
2. economic French;
3. legal Arabic;
4. legal French;
5. HR Arabic;
6. HR French.

For each localized bank:

1. inventory questions by category, topic, weight, and case status;
2. flag templates, stem echoes, incomplete syntax, generic distractors, shallow cases, and explanation gaps;
3. revise the Arabic semantic proposition or French localized proposition question by question;
4. verify option truth and key integrity immediately after each batch;
5. compare counterparts after both localized versions pass independently;
6. run structural, semantic, repetition, distribution, and draw verification;
7. manually review a stratified sample from every category and weight before accepting the bank.

Automated scripts may detect or perform safe mechanical cleanup, but they may not manufacture content uniqueness by adding repeated wrappers. Any automated rewrite that changes a proposition requires a question-level semantic review.

## Quality Gates

Each bank must pass all existing structural and semantic verification plus these editorial gates:

- no known template wrapper remains;
- no option merely echoes the stem;
- no incomplete or dependent option syntax;
- no semantic duplicates inside a question;
- no dominant repeated opening across questions or options;
- no generic distractor set reused across unrelated topics;
- every case contains a concrete factual or disputed anchor;
- all five options remain materially distinct;
- Arabic/French keys and structural metadata remain aligned;
- 2,000 simulated draws satisfy quotas and weight allocation;
- correct-answer positions remain balanced and no fixed guess pattern is exploitable;
- a stratified human review covers every category and every weight tier.

Automated metrics are rejection gates, not proof of editorial quality. Passing them does not replace the stratified manual review.

## Error Handling and Rollback

Edits are made to local reviewed candidates only. Publication is a separate operation.

Before publication:

- create targeted backups of the current live track documents;
- abort if the live source version changed after review;
- abort if either localized counterpart fails;
- abort if an option's truth value cannot be defended from its source;
- retain stable IDs so a rollback can restore the prior pair without affecting attempts or other tracks.

## Acceptance Criteria

The work is complete only when:

- all six localized banks pass the structural, semantic, language, repetition, and draw gates;
- every question has been included in the editorial pass, not only a sample;
- each track has a signed-off stratified review record;
- no known generated-language wrapper remains;
- Arabic and French both read naturally to a professional candidate;
- no content has been copied from the tax exam;
- the final report identifies retained uncertainties separately from confirmed defects;
- publication has not occurred unless separately requested by the operator.
