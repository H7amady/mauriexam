# Personalized Revision PDF Design

Date: 2026-11-16

## Purpose

MauriExam will let an actively subscribed candidate download a polished study guide for the candidate's exam track. The guide complements the existing online revision sheet and works offline after download. It must not expose the question bank, correct-answer keys, attempt history, or private authoring data.

The first production pilot is the Arabic and French pair for `cnss-gestionnaire-rh`. The same pipeline will later support every track that has a valid published revision sheet.

## Product Experience

- The revision page shows a `Download revision guide (PDF)` action only after a valid revision sheet has loaded for an authenticated candidate with an active, unexpired activation for that track.
- The language of the PDF follows the revision-sheet track currently open. Arabic and French guides are separate artifacts.
- Selecting the action requests a personalized PDF and then downloads it through a short-lived URL.
- The candidate sees progress, a retryable error state, and no duplicate request while generation is in progress.
- The downloaded file remains readable offline and receives a stable, descriptive filename.
- Free-trial and unsubscribed users cannot request or download the guide.

## Guide Content

The generator consumes only the validated `trackRevisionSheets/{trackId}` document plus safe track metadata. It renders:

1. Cover with MauriExam branding, track name, guide language, and update date.
2. A short use-and-scope notice.
3. Every revision section and its learning bullets.
4. Essential glossary terms and definitions.
5. Frequently confused distinctions and their examples.
6. Written prompts and interview preparation only when those arrays are present for that track.
7. Human-readable official-source labels and URLs.

The PDF never reads the `questions` collection and never contains questions, answer keys, option feedback, or unpublished notes.

## Personalization and Deterrence

- Every page carries a light diagonal watermark containing `MauriExam - <candidate phone> - personal copy` in the document language.
- The footer repeats a shorter candidate identifier, track name, page number, and generation date.
- The cover explains that the file is licensed to one subscriber and may not be redistributed.
- Personalization is a deterrent, not DRM. The product must not promise that screenshots, printing, or copying are impossible.

## Architecture

### Candidate UI

`candidate-app/public/revision.js` adds the download action after `validateRevisionSheet` succeeds. A small pure helper owns button-state transitions and filename handling so those behaviors can be unit tested without Firebase or the DOM.

The client calls one authenticated callable function with `trackId`. It never supplies the phone number, revision content, storage path, or watermark text; those values are resolved server-side.

### Callable Function

A callable function, provisionally named `createRevisionPdf`, performs the following checks in order:

1. The caller is authenticated and not anonymous.
2. The caller owns the current active device session.
3. The caller has an active, unexpired activation for the requested track.
4. The track exists and is published.
5. `trackRevisionSheets/{trackId}` exists, is published, and passes a server-side schema validator equivalent to the candidate validator.

The function reads the canonical candidate phone from the candidate profile, computes a content-version hash from the revision sheet, and derives a deterministic storage key from candidate UID, track ID, language, and content version.

If a matching generated object already exists, the function returns a fresh short-lived signed URL. Otherwise it renders, validates, uploads, and then returns the URL. Concurrent requests for the same key must converge on the same object rather than creating duplicate files.

### Rendering

The production renderer runs server-side and uses embedded, redistribution-safe Arabic and Latin fonts. It must support right-to-left Arabic shaping, left-to-right French, page wrapping, links, page numbers, and repeated headers/footers.

The renderer produces a PDF byte buffer without writing public files into Hosting. Generated objects live in a private Firebase Storage prefix such as:

`revision-pdfs/{uid}/{trackId}/{contentVersion}.pdf`

The function is the only download authority. Storage rules deny direct listing and unauthenticated reads. Signed URLs expire after a short period, recommended at ten minutes.

### Firestore and Storage Metadata

Generation metadata is stored separately from the revision sheet, under an admin-only collection such as `revisionPdfArtifacts/{artifactId}`. A record contains only operational fields: UID, track ID, language, revision hash, storage path, timestamps, status, page count, and renderer version.

No public download URL is persisted. Regeneration occurs when the revision hash or renderer version changes.

## Layout Requirements

- A4 portrait, print-safe margins, restrained MauriExam blue/green palette.
- Arabic uses correct shaping and right-to-left alignment; French uses left-to-right alignment.
- No clipped text, orphan headings, broken list markers, black glyph boxes, overlapping watermark text, or raw URLs outside the sources section.
- Section headings remain with at least the first content block when pagination permits.
- The watermark remains legible enough to deter sharing but light enough not to reduce study readability.
- A source may wrap across lines but must remain selectable and clickable.

## Error Handling

- `permission-denied`: show that the guide is available to active subscribers.
- `not-found`: show that no downloadable guide is published for this track yet.
- `resource-exhausted`: ask the candidate to retry after a short delay.
- renderer or upload failure: show a generic retry message and log the detailed server error without exposing internals.
- offline: do not attempt generation; explain that the previously downloaded PDF remains available in the device's downloads.

The function rate-limits repeated generation requests per UID and track. Cache hits may be served without consuming the expensive generation quota.

## Testing and Acceptance

### Automated

- Authorization tests cover anonymous, inactive, expired, displaced-session, wrong-track, and active candidates.
- Schema tests reject malformed or answer-bearing revision payloads.
- Unit tests verify deterministic cache keys, content-version invalidation, language selection, safe filenames, and UI states.
- PDF inspection verifies page count, metadata, candidate watermark text, absence of question-bank fields, and extractable source labels.
- Storage tests verify private paths and short-lived download URLs.

### Visual

The pilot PDFs are rendered to page images and reviewed at phone and A4-print scales. Arabic and French are both inspected for shaping, wrapping, spacing, watermark contrast, headers, footers, and section transitions. No pilot is published until the latest render has no visible defect.

### Pilot Acceptance

For both `cnss-gestionnaire-rh` and `cnss-gestionnaire-rh-fr`:

- an eligible candidate can request and download the correct language guide;
- an ineligible candidate cannot access it;
- every page is personalized;
- the file opens offline after download;
- all published revision-sheet sections appear;
- no exam-bank question or answer is present;
- a second request reuses the cached artifact and returns a new expiring URL.

## Rollout

1. Build and visually approve the two `cnss-gestionnaire-rh` pilot PDFs.
2. Enable the download action only for those two tracks.
3. Observe generation errors, latency, and cache reuse.
4. Add an operator script that audits revision-sheet completeness before enabling each additional track.
5. Roll out track by track; do not automatically expose a PDF merely because a revision document exists.

## Out of Scope

- Downloading the question bank or answer keys.
- Public, permanent PDF links.
- Editing PDFs in the browser.
- Strong DRM, print prevention, or screenshot prevention.
- Automatically generating new educational content from question banks at request time.
- Bulk downloadable ZIP packages in the pilot.
