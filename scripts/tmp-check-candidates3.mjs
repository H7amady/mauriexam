const others = { b:68, c:65, d:64, e:68 };
const variants = [
  "محضر يوثق أسماء الحاضرين ومجريات الاجتماع والقرارات التي اتُّخذت",
  "محضر رسمي يوثق أسماء الحاضرين ومجريات الاجتماع والقرارات المتخذة",
  "محضر يوثق أسماء الحاضرين ومجريات الاجتماع بدقة والقرارات المتخذة",
];
for (const text of variants) {
  const len = text.length;
  const all = { ...others, a: len };
  const sorted = Object.entries(all).sort((x, y) => x[1] - y[1]);
  const rank = sorted.findIndex(([k]) => k === 'a') + 1;
  console.log(`len=${len} rank=${rank}/5 :: "${text}"`, sorted);
}
