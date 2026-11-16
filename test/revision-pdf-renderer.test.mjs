import test from 'node:test';
import assert from 'node:assert/strict';

import { buildRevisionPdfHtml } from '../functions/revision-pdf-template.js';
import { inspectRevisionPdf, renderRevisionPdf } from '../functions/revision-pdf-renderer.js';

function longSheet(language) {
  return {
    pdfEnabled: true,
    language,
    title: language === 'ar' ? 'ورقة مراجعة الموارد البشرية' : 'Fiche de révision des ressources humaines',
    subtitle: language === 'ar' ? 'مراجعة شاملة' : 'Révision complète',
    disclaimer: '',
    howToUse: ['اقرأ المحور', 'طبّق القاعدة'],
    glossary: [{ term: 'الانتساب', definition: 'إجراء تسجيل المستفيد في النظام.' }],
    distinctionCards: [], writtenPrompts: [], interviewQuestions: [], sources: [],
    sections: Array.from({ length: 8 }, (_, index) => ({
      category: `${language === 'ar' ? 'المحور' : 'Chapitre'} ${index + 1}`,
      title: '',
      bullets: Array.from({ length: 8 }, (__, bullet) => language === 'ar'
        ? `قاعدة تطبيقية طويلة رقم ${bullet + 1} تشرح علاقة الانتساب بالاشتراك وحقوق المستفيد مع رابط https://cnss.mr/doc/${index + 1}.`
        : `Règle pratique longue ${bullet + 1} sur l’affiliation, les cotisations et les droits du bénéficiaire.`),
      sources: [],
    })),
  };
}

for (const language of ['ar', 'fr']) {
  test(`renders a multi-page ${language} PDF with selectable text`, async () => {
    const sheet = longSheet(language);
    const html = buildRevisionPdfHtml({ sheet, trackName: language === 'ar' ? 'مسير موارد بشرية' : 'Gestionnaire RH', language, phone: '31794724', generatedLabel: '16-11-2026' });
    const pdf = await renderRevisionPdf({ html });
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    const inspected = await inspectRevisionPdf(pdf);
    assert.ok(inspected.pageCount >= 2);
    assert.match(inspected.text, /31794724/);
    assert.match(inspected.text, language === 'ar' ? /https:\/\/cnss\.mr\/doc\/1/ : /Chapitre/);
    assert.doesNotMatch(inspected.text, /correctAnswers|answerKey/);
  });
}
