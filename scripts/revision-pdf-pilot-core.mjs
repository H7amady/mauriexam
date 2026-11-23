export const REVISION_PDF_PILOT_TRACKS = Object.freeze({
  'cnss-cadre-economique': 'ar',
  'cnss-cadre-economique-fr': 'fr',
  'cnss-cadre-juridique': 'ar',
  'cnss-cadre-juridique-fr': 'fr',
  'cnss-gestionnaire-rh': 'ar',
  'cnss-gestionnaire-rh-fr': 'fr',
  'mufattish-asaar': 'ar',
  'inspecteur-prix-fr': 'fr',
});

export function buildPilotChange({ trackId, track, sheet, enable }) {
  const language = REVISION_PDF_PILOT_TRACKS[trackId];
  if (!language) throw new Error('track-not-in-pilot-allowlist');
  if (!track || !sheet) throw new Error('track-or-sheet-not-found');
  if (enable && track.published !== true) throw new Error('track-not-published');
  if (!sheet.title || !Array.isArray(sheet.sections) || sheet.sections.length === 0) throw new Error('invalid-revision-sheet');
  return {
    trackPatch: { revisionPdfEnabled: enable },
    sheetPatch: { pdfEnabled: enable, language },
  };
}
