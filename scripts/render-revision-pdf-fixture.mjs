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
    input: 'scratchpad/cnss-references/output/cnss-gestionnaire-rh.json',
    output: 'cnss-gestionnaire-rh-pilot-ar.pdf', language: 'ar', trackName: 'مسير موارد بشرية — CNSS',
  },
  {
    input: 'scratchpad/cnss-references/output/cnss-gestionnaire-rh-fr.json',
    output: 'cnss-gestionnaire-rh-pilot-fr.pdf', language: 'fr', trackName: 'Gestionnaire RH — CNSS',
  },
];

await mkdir(OUTPUT, { recursive: true });
for (const pilot of PILOTS) {
  const raw = JSON.parse(await readFile(path.join(ROOT, pilot.input), 'utf8'));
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
