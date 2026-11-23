import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRevisionPdfSheet } from '../functions/revision-pdf-core.js';
import { buildRevisionPdfHtml } from '../functions/revision-pdf-template.js';
import { inspectRevisionPdf, renderRevisionPdf } from '../functions/revision-pdf-renderer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'output', 'pdf');
const PILOTS = [
  {
    input: 'scratchpad/cnss-references/output/cnss-cadre-economique.json',
    output: 'cnss-cadre-economique-ar.pdf', language: 'ar', trackName: 'إطار اقتصادي — CNSS',
  },
  {
    input: 'scratchpad/cnss-references/output/cnss-cadre-economique-fr.json',
    output: 'cnss-cadre-economique-fr.pdf', language: 'fr', trackName: 'Cadre économiste — CNSS',
  },
  {
    input: 'scratchpad/cnss-references/output/cnss-cadre-juridique.json',
    output: 'cnss-cadre-juridique-ar.pdf', language: 'ar', trackName: 'إطار قانوني — CNSS',
  },
  {
    input: 'scratchpad/cnss-references/output/cnss-cadre-juridique-fr.json',
    output: 'cnss-cadre-juridique-fr.pdf', language: 'fr', trackName: 'Cadre juriste — CNSS',
  },
  {
    input: 'scratchpad/cnss-references/output/cnss-gestionnaire-rh.json',
    output: 'cnss-gestionnaire-rh-ar.pdf', language: 'ar', trackName: 'مسير موارد بشرية — CNSS',
  },
  {
    input: 'scratchpad/cnss-references/output/cnss-gestionnaire-rh-fr.json',
    output: 'cnss-gestionnaire-rh-fr.pdf', language: 'fr', trackName: 'Gestionnaire RH — CNSS',
  },
  {
    input: 'scratchpad/french-four/mufattish-asaar.json',
    output: 'mufattish-asaar-ar.pdf', language: 'ar', trackName: 'مفتش أسعار',
  },
  {
    input: 'scratchpad/french-four/inspecteur-prix-fr.json',
    output: 'inspecteur-prix-fr.pdf', language: 'fr', trackName: 'Inspecteur des prix',
  },
];

await mkdir(OUTPUT, { recursive: true });
for (const pilot of PILOTS) {
  const document = JSON.parse(await readFile(path.join(ROOT, pilot.input), 'utf8'));
  const raw = document.revision ?? document;
  const sheet = validateRevisionPdfSheet({ ...raw, language: pilot.language, pdfEnabled: true });
  if (!sheet) throw new Error(`Invalid pilot sheet: ${pilot.input}`);
  const html = buildRevisionPdfHtml({
    sheet,
    trackName: pilot.trackName,
    language: pilot.language,
    phone: '31794724',
    generatedLabel: '16-11-2026',
  });
  const pdf = await renderRevisionPdf({ html });
  const inspected = await inspectRevisionPdf(pdf);
  const outputPath = path.join(OUTPUT, pilot.output);
  await writeFile(outputPath, pdf);
  console.log(JSON.stringify({ outputPath, bytes: pdf.length, pages: inspected.pageCount }));
}
