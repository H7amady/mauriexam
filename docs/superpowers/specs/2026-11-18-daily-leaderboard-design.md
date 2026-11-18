# Daily Exam Leaderboard — Design Specification

## Purpose

Give the MauriExam administrator a reliable, fast way to extract the top three or five students for one Track on one calendar day and copy a ready-to-send WhatsApp message. The feature is motivational; it does not alter grades, attempts, access, or candidate-facing pages.

## Agreed Product Behavior

- The administrator chooses a published Track, a date, and a result limit of 3 or 5.
- The default date is today in Mauritania.
- Only completed, full official-simulation attempts count: exactly 60 drawn questions and a 120-minute time limit.
- Free trials, chapter-review attempts, samples, short practice sessions, and any attempt with a different question count or time limit do not count.
- Each candidate appears at most once, using that candidate's highest score for the selected Track and day.
- A candidate's other completed attempts that day are counted and shown as context but do not create additional leaderboard entries.
- Entries are ordered by best `score.scaledOutOf20` descending. Equal scores are ordered by the earlier submission time of the score-producing attempt, then by phone number for deterministic output.
- The visible identity is the candidate's full phone number. No name, alias, or masking is required.
- The administrator can select either the top 3 or top 5.
- The result is never posted automatically. The administrator reviews it and explicitly copies a formatted message for WhatsApp.

## User Interface

Add a new collapsible section to the existing admin console titled `أفضل نتائج اليوم`.

Controls:

1. Track selector populated from the existing Track catalog.
2. Date input defaulting to the current date in `Africa/Nouakchott`.
3. Limit selector with `أفضل 3` and `أفضل 5`.
4. `استخراج النتائج` button.
5. Loading, empty, and error states in Arabic.

Result table columns:

- rank;
- full phone number;
- best score out of 20;
- submission time in Mauritania;
- number of qualifying completed attempts by that candidate on that day.

The section also includes a `نسخ رسالة واتساب` button that is disabled until a result exists. The copied message contains the Track name, selected date, ranked phone numbers and scores, followed by a short congratulatory line. It does not include internal candidate IDs, attempt IDs, or attempt counts.

## Server-Side Boundary

Add an admin-only callable Cloud Function, `getDailyLeaderboard`. The browser sends:

```js
{ trackId: string, date: 'YYYY-MM-DD', limit: 3 | 5 }
```

The function must reject unauthenticated and non-admin callers before reading attempt or candidate data. It validates the Track and date, converts the selected Mauritania calendar day into the UTC half-open interval `[start, end)`, and queries completed attempts for that Track in that interval.

Mauritania currently uses UTC year-round, but date conversion must use the explicit `Africa/Nouakchott` time zone rather than relying on the server or browser's local zone.

Qualifying attempt rules:

- `status === 'completed'`;
- `trackId` exactly matches the request;
- `submittedAt` falls within the selected day;
- `score.scaledOutOf20` is a finite number;
- `isTrial !== true`;
- `isChapterReview !== true`;
- `questions` is an array containing exactly 60 questions;
- `timeLimitMinutes === 120`.

These are server-side eligibility checks, not UI labels. An attempt cannot enter the leaderboard merely because its Track is published or because its score is out of 20: it must have the full official-simulation shape stored on the attempt itself.

The function groups attempts by `candidateUid`, retains the best attempt for each candidate, counts all qualifying attempts for that candidate, loads the candidate phone from `candidates/{uid}`, drops entries whose candidate profile or phone is missing, sorts them, and returns only the requested number.

Response shape:

```js
{
  trackId,
  trackName,
  date,
  generatedAt,
  entries: [{ rank, phone, score, submittedAt, attemptCount }]
}
```

No answer data, question data, or full attempt documents are returned.

## Query and Indexing

The function queries `attempts` by `trackId`, `status`, and a `submittedAt` range. Add the required Firestore composite index to `firestore.indexes.json` if it is not already present. Candidate phone lookups are server-side document reads after aggregation.

For the current business scale, reading one Track/day of attempts is acceptable and avoids introducing a persistent ranking collection. If daily traffic later becomes large, a scheduled aggregate can replace the query without changing the admin UI contract.

## Fairness and Edge Cases

- Repeated attempts cannot occupy several leaderboard positions.
- A later lower score does not replace an earlier higher score.
- If the same candidate reaches the same best score more than once, the earliest occurrence is retained.
- Tied candidates remain separate entries; the deterministic order is earliest submission, then phone. Display ranks remain sequential `1, 2, 3...` for easy WhatsApp sharing.
- An empty day returns an empty list, not an error.
- In-progress, locally cached, malformed, trial, sample, chapter-review, short-practice, non-60-question, and non-120-minute attempts are ignored.
- The function trusts only persisted server data and never accepts a score or phone from the caller.

## Security and Privacy

- Callable access requires the existing Firebase `admin` custom claim.
- Full phone numbers are displayed because the operator confirmed that members already know each other within the relevant WhatsApp group.
- Results are not published to a public collection and are not exposed to candidates.
- The clipboard action occurs only after an explicit admin click.

## Testing

Pure unit tests cover:

- date-window validation;
- exclusion of trials, chapter reviews, samples, incomplete attempts, malformed scores, non-60-question attempts, non-120-minute attempts, and other Tracks/dates;
- best-attempt-per-candidate reduction;
- tie ordering;
- 3/5 limiting;
- missing-phone handling;
- WhatsApp message formatting.

Callable-service tests cover admin authorization and input validation with injected dependencies. Admin UI tests cover request construction, empty/error states, rendering, and copied message text. A production smoke check confirms the deployed callable returns an empty or populated response without leaking attempt payloads.

## Out of Scope

- automatic WhatsApp sending;
- public or candidate-facing rankings;
- weekly/monthly/all-time leaderboards;
- names, nicknames, badges, prizes, or opt-in profile settings;
- changing the scoring engine or attempt model.
