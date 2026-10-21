const candidates = {
  'تمييز البرقية عن المذكرة': {
    others: { a:77, b:63, d:74, e:66 },
    correctLetter: 'c',
    variants: [
      "البرقية تُستخدم في الحالات المستعجلة التي تستوجب تصرفًا فوريًا لا تأخير فيه",
      "البرقية تُستخدم في الحالات المستعجلة التي تستوجب تصرفًا فوريًا غير قابل للتأجيل",
      "البرقية تُستخدم في الحالات المستعجلة التي تستوجب تصرفًا فوريًا حتمًا",
    ],
  },
  'اختيار الوثيقة المناسبة: المحضر': {
    others: { b:68, c:65, d:64, e:68 },
    correctLetter: 'a',
    variants: [
      "محضر يوثق أسماء الحاضرين ومجريات الاجتماع والقرارات المتخذة",
      "محضر يوثق الحاضرين ومجريات الاجتماع والقرارات المتخذة فيه",
      "محضر يوثق أسماء الحاضرين والقرارات المتخذة في الاجتماع",
    ],
  },
};

for (const [topic, { others, correctLetter, variants }] of Object.entries(candidates)) {
  console.log(`\n${topic}:`);
  for (const text of variants) {
    const len = text.length;
    const all = { ...others, [correctLetter]: len };
    const sorted = Object.entries(all).sort((a, b) => a[1] - b[1]);
    const rank = sorted.findIndex(([k]) => k === correctLetter) + 1;
    console.log(`  len=${len} rank=${rank}/5 :: "${text}"`, sorted);
  }
}
