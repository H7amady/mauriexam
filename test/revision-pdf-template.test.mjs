import test from 'node:test';
import assert from 'node:assert/strict';

import { buildRevisionPdfHtml } from '../functions/revision-pdf-template.js';

const base = {
  pdfEnabled: true,
  language: 'ar',
  title: 'ورقة المراجعة',
  subtitle: 'تحضير مركز',
  disclaimer: 'لا تغني عن النص الرسمي',
  updatedLabel: 'نوفمبر 2026',
  howToUse: ['اقرأ ثم طبّق'],
  glossary: [{ term: 'الانتساب', definition: 'تسجيل المستفيد' }],
  distinctionCards: [{ pair: 'الاشتراك / الانتساب', rule: 'فرّق بينهما', example: 'مثال' }],
  writtenPrompts: [{ prompt: 'حرر مذكرة', outline: ['مقدمة', 'خاتمة'] }],
  interviewQuestions: [{ question: 'كيف تستقبل المستفيد؟', criteria: ['وضوح'], commonMistakes: ['المقاطعة'] }],
  sections: [{ category: 'القانون', title: 'الأساس', bullets: ['قاعدة'], sources: [{ label: 'مصدر', url: 'https://example.mr/a?x=1&y=2' }] }],
  sources: [{ label: 'إعلان رسمي', url: 'https://example.mr/official' }],
};

test('builds localized RTL Arabic and LTR French documents', () => {
  const ar = buildRevisionPdfHtml({ sheet: base, trackName: 'مسير موارد بشرية', language: 'ar', phone: '31794724', generatedLabel: '16 نوفمبر 2026' });
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  assert.match(ar, /ورقة المراجعة/);
  assert.match(ar, /31794724/);
  assert.match(ar, /نوفمبر 2026/);
  assert.match(ar, /فهرس المحتوى/);
  assert.match(ar, /القانون/);
  assert.match(ar, /قاموس أساسي/);
  assert.match(ar, /الاشتراك \/ الانتساب/);
  assert.match(ar, /حرر مذكرة/);
  assert.match(ar, /كيف تستقبل المستفيد؟/);
  assert.match(ar, /https:\/\/example\.mr\/a\?x=1&amp;y=2/);

  const fr = buildRevisionPdfHtml({ sheet: { ...base, language: 'fr', title: 'Fiche de révision' }, trackName: 'Gestionnaire RH', language: 'fr', phone: '31794724', generatedLabel: '16 novembre 2026' });
  assert.match(fr, /<html lang="fr" dir="ltr">/);
  assert.match(fr, /Guide personnalisé/);
  assert.match(fr, /Glossaire essentiel/);
  assert.match(fr, /Sommaire/);
});

test('escapes hostile content in every interpolated field', () => {
  const hostile = '<script>alert(1)</script><img src=x onerror=alert(1)><style>body{display:none}</style>';
  const html = buildRevisionPdfHtml({
    sheet: {
      ...base,
      title: hostile,
      sections: [{ category: hostile, title: hostile, bullets: [hostile], sources: [{ label: hostile, url: 'https://example.mr/?q=<x>' }] }],
    },
    trackName: hostile,
    language: 'ar',
    phone: hostile,
    generatedLabel: hostile,
  });
  assert.doesNotMatch(html, /<script>|<img|<style>body/);
  assert.doesNotMatch(html, /<img[^>]+onerror=/i);
  assert.match(html, /&lt;script&gt;/);
  assert.equal((html.match(/<a /g) ?? []).length, 5);
});

test('contains print-safe A4 pagination, watermark and table of contents', () => {
  const html = buildRevisionPdfHtml({ sheet: base, trackName: 'مسار', language: 'ar', phone: '31794724', generatedLabel: 'اليوم' });
  assert.match(html, /@page\s*\{[^}]*size:\s*A4/is);
  assert.match(html, /class="watermark"/);
  assert.match(html, /position:\s*fixed/);
  assert.match(html, /break-inside:\s*avoid/);
  assert.doesNotMatch(html, /counter\(page\)/);
  assert.doesNotMatch(html, /class="page-footer"/);
  assert.match(html, /class="card toc"/);
});
