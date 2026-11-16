function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function list(items) {
  return items?.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '';
}

function sources(items, label) {
  if (!items?.length) return '';
  return `<div class="sources"><strong>${escapeHtml(label)}</strong><ul>${items.map((item) => (
    `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></li>`
  )).join('')}</ul></div>`;
}

const COPY = {
  ar: {
    personalized: 'دليل مراجعة شخصي', generated: 'تاريخ الإنشاء', owner: 'مخصص للحساب',
    usage: 'كيف تستخدم هذه الورقة؟', glossary: 'قاموس أساسي', distinctions: 'فروق مهمة',
    written: 'تمارين كتابية', interview: 'أسئلة مقابلة', outline: 'عناصر الإجابة',
    criteria: 'معايير الإجابة', mistakes: 'أخطاء شائعة', sources: 'المصادر',
    notice: 'هذه النسخة مخصصة لصاحب الحساب. يمنع إعادة بيعها أو نشرها.', page: 'الصفحة',
  },
  fr: {
    personalized: 'Guide personnalisé', generated: 'Date de génération', owner: 'Réservé au compte',
    usage: 'Comment utiliser cette fiche ?', glossary: 'Glossaire essentiel', distinctions: 'Distinctions importantes',
    written: 'Exercices écrits', interview: "Questions d’entretien", outline: 'Éléments de réponse',
    criteria: 'Critères de réponse', mistakes: 'Erreurs fréquentes', sources: 'Sources',
    notice: 'Cette copie est personnelle. Sa revente ou sa diffusion est interdite.', page: 'Page',
  },
};

export function buildRevisionPdfHtml({ sheet, trackName, language, phone, generatedLabel }) {
  const lang = language === 'fr' ? 'fr' : 'ar';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const t = COPY[lang];
  const sectionHtml = sheet.sections.map((section) => `
    <section class="card content-section">
      <h2>${escapeHtml(section.title || section.category)}</h2>
      ${section.title ? `<p class="eyebrow">${escapeHtml(section.category)}</p>` : ''}
      ${list(section.bullets)}
      ${sources(section.sources, t.sources)}
    </section>`).join('');
  const glossaryHtml = sheet.glossary?.length ? `<section class="card"><h2>${t.glossary}</h2>${sheet.glossary.map((item) => (
    `<dl><dt>${escapeHtml(item.term)}</dt><dd>${escapeHtml(item.definition)}</dd></dl>`
  )).join('')}</section>` : '';
  const distinctionHtml = sheet.distinctionCards?.length ? `<section class="card"><h2>${t.distinctions}</h2>${sheet.distinctionCards.map((item) => (
    `<article class="avoid"><h3>${escapeHtml(item.pair)}</h3><p>${escapeHtml(item.rule)}</p>${item.example ? `<p class="example">${escapeHtml(item.example)}</p>` : ''}</article>`
  )).join('')}</section>` : '';
  const writtenHtml = sheet.writtenPrompts?.length ? `<section class="card"><h2>${t.written}</h2>${sheet.writtenPrompts.map((item) => (
    `<article class="avoid"><h3>${escapeHtml(item.prompt)}</h3><strong>${t.outline}</strong>${list(item.outline)}</article>`
  )).join('')}</section>` : '';
  const interviewHtml = sheet.interviewQuestions?.length ? `<section class="card"><h2>${t.interview}</h2>${sheet.interviewQuestions.map((item) => (
    `<article class="avoid"><h3>${escapeHtml(item.question)}</h3><strong>${t.criteria}</strong>${list(item.criteria)}${item.commonMistakes?.length ? `<strong>${t.mistakes}</strong>${list(item.commonMistakes)}` : ''}</article>`
  )).join('')}</section>` : '';

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head><meta charset="utf-8"><style>
@page { size: A4 portrait; margin: 20mm 16mm 18mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #13233d; font-family: "Noto Sans Arabic", "Noto Sans", sans-serif; font-size: 11.5pt; line-height: 1.75; }
a { color: #145fbe; overflow-wrap: anywhere; }
h1, h2, h3 { color: #0f4fa8; line-height: 1.35; break-after: avoid; }
h1 { font-size: 25pt; margin: 10mm 0 3mm; } h2 { font-size: 16pt; border-bottom: 1px solid #d9e4f4; padding-bottom: 2mm; }
h3 { font-size: 12.5pt; } ul { padding-inline-start: 7mm; } li { margin: 1.2mm 0; }
.cover { min-height: 225mm; display: flex; flex-direction: column; justify-content: center; text-align: center; break-after: page; }
.brand { color: #1872ca; font-size: 18pt; font-weight: 800; }.track { font-size: 15pt; }.meta { margin: 8mm auto; max-width: 145mm; }
.notice { background: #fff5d9; border: 1px solid #edcf79; padding: 4mm; border-radius: 3mm; }
.card { margin: 0 0 7mm; padding: 5mm; border: 1px solid #d7e1ef; border-radius: 3mm; break-inside: avoid; background: #fff; }
.content-section { break-inside: auto; }.avoid, dl, .sources li { break-inside: avoid; }.eyebrow { color: #59708d; font-weight: 700; }
dt { font-weight: 800; color: #0f4fa8; } dd { margin-inline-start: 0; margin-bottom: 3mm; }.example { color: #425c78; }
.watermark { position: fixed; inset: 38% -15%; z-index: -1; transform: rotate(-30deg); text-align: center; font-size: 30pt; color: rgba(20,95,190,.075); font-weight: 800; }
.page-header { position: fixed; top: -14mm; inset-inline: 0; color: #4b6380; font-size: 8.5pt; border-bottom: 1px solid #dce5f1; }
.page-footer { position: fixed; bottom: -12mm; inset-inline: 0; color: #4b6380; font-size: 8.5pt; text-align: center; }
.page-footer .page-number::after { content: counter(page); }
</style></head>
<body>
<div class="watermark">${escapeHtml(phone)} · MauriExam</div>
<header class="page-header">MauriExam · ${escapeHtml(trackName)}</header>
<footer class="page-footer">${t.page} <span class="page-number"></span> · ${escapeHtml(phone)}</footer>
<main>
  <section class="cover"><div class="brand">MauriExam</div><p>${t.personalized}</p><h1>${escapeHtml(sheet.title)}</h1>
  ${sheet.subtitle ? `<p class="track">${escapeHtml(sheet.subtitle)}</p>` : ''}<p class="track">${escapeHtml(trackName)}</p>
  <div class="meta"><p><strong>${t.owner}:</strong> ${escapeHtml(phone)}</p><p><strong>${t.generated}:</strong> ${escapeHtml(generatedLabel)}</p>
  <p class="notice">${escapeHtml(sheet.disclaimer || t.notice)}</p></div></section>
  ${sheet.howToUse?.length ? `<section class="card"><h2>${t.usage}</h2>${list(sheet.howToUse)}</section>` : ''}
  ${glossaryHtml}${distinctionHtml}${sectionHtml}${writtenHtml}${interviewHtml}${sources(sheet.sources, t.sources)}
</main></body></html>`;
}
