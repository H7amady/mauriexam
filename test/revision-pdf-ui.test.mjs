import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { downloadRevisionPdf, revisionPdfUiState, safeDownloadFilename } from '../candidate-app/public/revision-pdf-core.js';

test('maps loading and stable callable errors to localized UI states', () => {
  assert.deepEqual(revisionPdfUiState('loading'), { labelKey: 'revision.pdfGenerating', disabled: true, retryable: false });
  assert.equal(revisionPdfUiState('error', 'permission-denied').labelKey, 'revision.pdfSubscriberOnly');
  assert.equal(revisionPdfUiState('error', 'resource-exhausted').retryable, true);
  assert.equal(revisionPdfUiState('error', 'offline').labelKey, 'revision.pdfOffline');
});

test('downloads once with the server filename and removes the temporary anchor', async () => {
  let calls = 0;
  let clicked = 0;
  let appended;
  const anchor = { click: () => { clicked += 1; }, remove: () => { anchor.removed = true; } };
  const documentRef = { createElement: () => anchor, body: { appendChild: (node) => { appended = node; } } };
  await downloadRevisionPdf({
    callCreateRevisionPdf: async (data) => { calls += 1; assert.equal(data.trackId, 'track'); return { data: { downloadUrl: 'https://signed.test/file', filename: 'ورقة مراجعة.pdf' } }; },
    trackId: 'track', documentRef, navigatorRef: { onLine: true },
  });
  assert.equal(calls, 1);
  assert.equal(clicked, 1);
  assert.equal(appended, anchor);
  assert.equal(anchor.download, 'ورقة مراجعة.pdf');
  assert.equal(anchor.removed, true);
});

test('blocks offline calls and sanitizes a hostile filename', async () => {
  await assert.rejects(downloadRevisionPdf({ callCreateRevisionPdf: async () => assert.fail(), trackId: 't', documentRef: {}, navigatorRef: { onLine: false } }), { code: 'offline' });
  assert.equal(safeDownloadFilename('../bad.exe'), 'MauriExam-revision.pdf');
});

test('revision page hides the action by default and service worker ships the helper', () => {
  const html = readFileSync(new URL('../candidate-app/public/revision.html', import.meta.url), 'utf8');
  const worker = readFileSync(new URL('../candidate-app/public/sw.js', import.meta.url), 'utf8');
  assert.match(html, /id="revision-pdf-wrap" hidden/);
  assert.match(worker, /revision-pdf-core\.js/);
});
