export function revisionPdfUiState(state, errorCode = '') {
  if (state === 'loading') return { labelKey: 'revision.pdfGenerating', disabled: true, retryable: false };
  if (state === 'success') return { labelKey: 'revision.pdfDownload', disabled: false, retryable: false };
  if (state === 'error') {
    if (errorCode === 'permission-denied' || errorCode === 'unauthenticated') {
      return { labelKey: 'revision.pdfSubscriberOnly', disabled: false, retryable: false };
    }
    if (errorCode === 'not-found' || errorCode === 'failed-precondition') {
      return { labelKey: 'revision.pdfUnavailable', disabled: false, retryable: false };
    }
    if (errorCode === 'resource-exhausted') {
      return { labelKey: 'revision.pdfRetryLater', disabled: false, retryable: true };
    }
    if (errorCode === 'offline') return { labelKey: 'revision.pdfOffline', disabled: false, retryable: true };
    return { labelKey: 'revision.pdfFailed', disabled: false, retryable: true };
  }
  return { labelKey: 'revision.pdfDownload', disabled: false, retryable: false };
}

export function safeDownloadFilename(value) {
  const name = String(value ?? '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-').trim();
  return name.toLowerCase().endsWith('.pdf') ? name : 'MauriExam-revision.pdf';
}

export async function downloadRevisionPdf({ callCreateRevisionPdf, trackId, documentRef, navigatorRef }) {
  if (navigatorRef?.onLine === false) throw Object.assign(new Error('offline'), { code: 'offline' });
  const response = await callCreateRevisionPdf({ trackId });
  const payload = response?.data ?? response;
  if (!payload?.downloadUrl) throw Object.assign(new Error('missing-download-url'), { code: 'internal' });
  const anchor = documentRef.createElement('a');
  anchor.href = payload.downloadUrl;
  anchor.download = safeDownloadFilename(payload.filename);
  anchor.rel = 'noopener';
  anchor.hidden = true;
  documentRef.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
