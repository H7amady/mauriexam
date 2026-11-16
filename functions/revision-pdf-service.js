import {
  RENDERER_VERSION,
  isActiveActivation,
  isCurrentCandidateSession,
  revisionArtifactId,
  revisionContentVersion,
  revisionDownloadFilename,
  revisionStoragePath,
  validatePdfRequest,
  validateRevisionPdfSheet,
} from './revision-pdf-core.js';

function defaultError(code, message) {
  return Object.assign(new Error(message), { code });
}

function anonymousToken(token) {
  return token?.firebase?.sign_in_provider === 'anonymous';
}

const PDF_MAX_RETENTION_MILLIS = 60 * 24 * 60 * 60 * 1000;

function activationExpiryMillis(activation) {
  const value = activation?.accessWindowEnd ?? activation?.expiresAt;
  if (value == null) return null;
  if (Number.isFinite(value)) return Number(value);
  if (value instanceof Date) return value.getTime();
  if (typeof value?.toMillis === 'function') return value.toMillis();
  return null;
}

export function createRevisionPdfService(dependencies) {
  const {
    loadProfile,
    loadActivation,
    loadTrack,
    loadRevisionSheet,
    reserveArtifact,
    renderPdf,
    uploadPdf,
    artifactExists,
    createSignedUrl,
    deleteObsoleteArtifacts,
    markArtifactReady,
    markArtifactFailed,
    nowMillis = Date.now,
    makeError = defaultError,
  } = dependencies;

  return async function createRevisionPdf(request = {}) {
    const uid = request.auth?.uid;
    const token = request.auth?.token ?? {};
    if (!uid) throw makeError('unauthenticated', 'authentication-required');
    if (anonymousToken(token) || token.admin === true) {
      throw makeError('permission-denied', 'candidate-account-required');
    }

    let trackId;
    try {
      ({ trackId } = validatePdfRequest(request.data));
    } catch {
      throw makeError('failed-precondition', 'invalid-track');
    }

    if (token.candidateSession !== true || !Number.isInteger(token.sessionGeneration)) {
      throw makeError('failed-precondition', 'candidate-session-not-established');
    }
    const profile = await loadProfile(uid);
    if (!profile) throw makeError('not-found', 'candidate-profile-not-found');
    if (!isCurrentCandidateSession(token, profile)) {
      throw makeError('permission-denied', 'candidate-session-displaced');
    }

    const now = nowMillis();
    const activation = await loadActivation(uid, trackId);
    if (!isActiveActivation(activation, now)
      || (activation?.trackId && activation.trackId !== trackId)) {
      throw makeError('permission-denied', 'active-track-subscription-required');
    }
    const activationExpiry = activationExpiryMillis(activation);
    const deleteAtMillis = Math.min(
      activationExpiry ?? Number.POSITIVE_INFINITY,
      now + PDF_MAX_RETENTION_MILLIS,
    );

    const track = await loadTrack(trackId);
    if (!track || track.published !== true || track.revisionPdfEnabled !== true) {
      throw makeError('failed-precondition', 'revision-pdf-not-enabled');
    }

    const rawSheet = await loadRevisionSheet(trackId);
    if (!rawSheet) throw makeError('not-found', 'revision-sheet-not-found');
    const sheet = validateRevisionPdfSheet(rawSheet);
    if (!sheet) throw makeError('failed-precondition', 'revision-sheet-not-pdf-ready');
    const trackLanguage = track.language ?? track.locale;
    if (trackLanguage && trackLanguage !== sheet.language) {
      throw makeError('failed-precondition', 'revision-sheet-language-mismatch');
    }

    const contentVersion = revisionContentVersion(sheet, RENDERER_VERSION);
    const artifactId = revisionArtifactId(uid, trackId, contentVersion);
    const storagePath = revisionStoragePath(uid, trackId, contentVersion);
    const filename = revisionDownloadFilename(track.name ?? track.title ?? sheet.title, sheet.language);
    const artifact = await reserveArtifact({
      artifactId,
      uid,
      trackId,
      language: sheet.language,
      contentVersion,
      rendererVersion: RENDERER_VERSION,
      storagePath,
      nowMillis: now,
    });

    if (artifact?.state === 'ready' && await artifactExists(storagePath)) {
      const expiresAtMillis = now + 10 * 60 * 1000;
      return {
        downloadUrl: await createSignedUrl(storagePath, expiresAtMillis),
        filename,
        expiresAtMillis,
        cached: true,
      };
    }
    if (artifact?.state === 'generating') {
      throw makeError('resource-exhausted', 'revision-pdf-generation-in-progress');
    }

    try {
      const buffer = await renderPdf({ sheet, trackName: track.name ?? track.title ?? sheet.title,
        language: sheet.language, phone: String(profile.phone ?? '') });
      await uploadPdf(storagePath, buffer, filename, deleteAtMillis);
      await markArtifactReady({ artifactId, storagePath, size: buffer.length, updatedAtMillis: nowMillis() });
      if (deleteObsoleteArtifacts) {
        await deleteObsoleteArtifacts({ uid, trackId, keepStoragePath: storagePath, deleteAtMillis });
      }
      const expiresAtMillis = nowMillis() + 10 * 60 * 1000;
      return {
        downloadUrl: await createSignedUrl(storagePath, expiresAtMillis),
        filename,
        expiresAtMillis,
        cached: false,
      };
    } catch (error) {
      await markArtifactFailed({ artifactId, failureCode: error?.code ?? 'render-failed', updatedAtMillis: nowMillis() });
      throw error;
    }
  };
}
