const candidates = {
  'تمييز البرقية عن المذكرة': {
    others: { a:77, b:63, d:74, e:66 },
    correctLetter: 'c',
    text: "البرقية تُستخدم في الحالات المستعجلة التي تستوجب تصرفًا فوريًا لا يحتمل التأخير",
  },
  'اختيار الوثيقة المناسبة: المحضر': {
    others: { b:68, c:65, d:64, e:68 },
    correctLetter: 'a',
    text: "محضر يوثق أسماء الحاضرين ومجريات الاجتماع والقرارات التي اتُّخذت فيه",
  },
  'خطأ صيغة العنونة': {
    others: { a:60, b:64, d:62, e:60 },
    correctLetter: 'c',
    text: "استخدام عبارات مخاطبة لا تراعي رتبة المخاطَب ومكانته الإدارية",
  },
  'تمييز التقرير عن المحضر': {
    others: { a:60, b:64, c:67, e:64 },
    correctLetter: 'd',
    text: "التقرير يتضمن تحليلاً وتقييمًا ورأي محرره خلافًا لسرد المحضر",
  },
  'بنية المراسلة: الترويسة': {
    others: { a:49, b:58, c:49, d:54 },
    correctLetter: 'e',
    text: "توقيع المسؤول المخوّل بإصدار مضمون المراسلة النهائي",
  },
  'عناصر بيان التوقيع': {
    others: { a:52, c:67, d:58, e:53 },
    correctLetter: 'b',
    text: "تأشيرة مصلحة غير معنية بالموضوع تُدرَج ضمن بيان التوقيع",
  },
  'التحقق قبل إرسال المراسلة': {
    others: { a:47, b:59, c:54, e:62 },
    correctLetter: 'd',
    text: "ترقيم فقرات المتن برقم مستقل تسهيلًا للإحالة إليها لاحقًا",
  },
};

for (const [topic, { others, correctLetter, text }] of Object.entries(candidates)) {
  const len = text.length;
  const all = { ...others, [correctLetter]: len };
  const sorted = Object.entries(all).sort((a, b) => a[1] - b[1]);
  const rank = sorted.findIndex(([k]) => k === correctLetter) + 1;
  console.log(`${topic}: new "${correctLetter}" len=${len}, rank=${rank}/5`, sorted);
}
