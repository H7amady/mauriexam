import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPilotChange, REVISION_PDF_PILOT_TRACKS } from '../scripts/revision-pdf-pilot-core.mjs';

const track = { published: true };
const sheet = { title: 'Guide', sections: [{ category: 'A', bullets: ['B'] }] };

test('pilot allowlist contains CNSS tracks and both price-inspector languages', () => {
  assert.deepEqual(Object.keys(REVISION_PDF_PILOT_TRACKS).sort(), [
    'cnss-cadre-economique', 'cnss-cadre-economique-fr',
    'cnss-cadre-juridique', 'cnss-cadre-juridique-fr',
    'cnss-gestionnaire-rh', 'cnss-gestionnaire-rh-fr',
    'inspecteur-prix-fr', 'mufattish-asaar',
  ]);
});

test('enable and disable patches are symmetric and language-safe', () => {
  assert.deepEqual(buildPilotChange({ trackId: 'cnss-gestionnaire-rh', track, sheet, enable: true }), {
    trackPatch: { revisionPdfEnabled: true }, sheetPatch: { pdfEnabled: true, language: 'ar' },
  });
  assert.deepEqual(buildPilotChange({ trackId: 'cnss-gestionnaire-rh-fr', track, sheet, enable: false }), {
    trackPatch: { revisionPdfEnabled: false }, sheetPatch: { pdfEnabled: false, language: 'fr' },
  });
});

test('refuses unknown, unpublished, missing, or invalid pilot content', () => {
  assert.throws(() => buildPilotChange({ trackId: 'other', track, sheet, enable: true }), /allowlist/);
  assert.throws(() => buildPilotChange({ trackId: 'cnss-gestionnaire-rh', track: { published: false }, sheet, enable: true }), /not-published/);
  assert.throws(() => buildPilotChange({ trackId: 'cnss-gestionnaire-rh', track, sheet: null, enable: true }), /not-found/);
  assert.throws(() => buildPilotChange({ trackId: 'cnss-gestionnaire-rh', track, sheet: { title: 'x', sections: [] }, enable: true }), /invalid/);
});

test('operator command is dry-run unless --apply is explicit', () => {
  const script = readFileSync(new URL('../scripts/enable-revision-pdf.mjs', import.meta.url), 'utf8');
  assert.match(script, /const apply = args\.includes\('--apply'\)/);
  assert.match(script, /mode: apply \? 'apply' : 'dry-run'/);
  assert.match(script, /revision-pdf-pilot-\$\{Date\.now\(\)\}\.json/);
});
