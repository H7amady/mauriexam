import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONT_AR_PATH = path.join(HERE, 'node_modules', '@fontsource', 'noto-sans-arabic', 'files', 'noto-sans-arabic-arabic-400-normal.woff2');
const FONT_LATIN_PATH = path.join(HERE, 'node_modules', '@fontsource', 'noto-sans', 'files', 'noto-sans-latin-400-normal.woff2');

// Fontsource 5.3.0 packages bundle Noto Sans / Noto Sans Arabic under the
// SIL Open Font License 1.1. Sources: https://fontsource.org/fonts/noto-sans
// and https://fontsource.org/fonts/noto-sans-arabic.
function fontCss() {
  const ar = readFileSync(FONT_AR_PATH).toString('base64');
  const latin = readFileSync(FONT_LATIN_PATH).toString('base64');
  return `<style>
@font-face { font-family: "Noto Sans Arabic"; src: url(data:font/woff2;base64,${ar}) format("woff2"); font-style: normal; font-weight: 400; }
@font-face { font-family: "Noto Sans"; src: url(data:font/woff2;base64,${latin}) format("woff2"); font-style: normal; font-weight: 400; }
</style>`;
}

function localBrowserPath() {
  if (process.platform !== 'win32') return null;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  return candidates.find((candidate) => {
    try { readFileSync(candidate); return true; } catch { return false; }
  }) ?? null;
}

export async function renderRevisionPdf({ html, launchOptions = {} }) {
  const executablePath = launchOptions.executablePath
    ?? localBrowserPath()
    ?? await chromium.executablePath();
  const browser = await puppeteer.launch({
    executablePath,
    args: launchOptions.args ?? chromium.args,
    headless: true,
    defaultViewport: { width: 1240, height: 1754, deviceScaleFactor: 1 },
    ...launchOptions,
  });
  let page;
  try {
    page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', (request) => request.abort());
    const documentHtml = html.replace('</head>', `${fontCss()}</head>`);
    await page.setContent(documentHtml, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    const bytes = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: '<div style="width:100%;font-size:8px;color:#607089;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
    return Buffer.from(bytes);
  } finally {
    if (page) await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

export async function inspectRevisionPdf(buffer) {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return { pageCount: result.total ?? result.pages?.length ?? 0, text: result.text ?? '' };
  } finally {
    await parser.destroy();
  }
}
