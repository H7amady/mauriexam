const TIME_ZONE = 'Africa/Nouakchott';

function dateParts(now) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}

export function todayInMauritania(now = new Date()) {
  const { year, month, day } = dateParts(now);
  return `${year}-${month}-${day}`;
}

export function currentMonthInMauritania(now = new Date()) {
  const { year, month } = dateParts(now);
  return `${year}-${month}`;
}

export function buildLeaderboardRequest({ trackId, periodType, day, month, limit }) {
  return {
    trackId,
    periodType,
    period: periodType === 'month' ? month : day,
    limit: Number(limit),
  };
}

function compactScore(value) {
  return Number(Number(value).toFixed(2)).toString();
}

function periodLabel(result) {
  if (result.periodType === 'month') {
    const [year, month] = result.period.split('-').map(Number);
    const monthName = new Intl.DateTimeFormat('ar-MR', { month: 'long', timeZone: TIME_ZONE })
      .format(new Date(Date.UTC(year, month - 1, 1)));
    return { heading: `أفضل نتائج شهر ${monthName} ${year}`, display: `${monthName} ${year}` };
  }
  const [year, month, day] = result.period.split('-');
  return { heading: 'أفضل نتائج اليوم', display: `${day}/${month}/${year}` };
}

export function formatLeaderboardMessage(result) {
  const label = periodLabel(result);
  const header = `🏆 ${label.heading} — ${result.trackName}\nالفترة: ${label.display}`;
  if (!Array.isArray(result.entries) || result.entries.length === 0) {
    return `${header}\n\nلا توجد نتائج مؤهلة في هذه الفترة.`;
  }
  const rows = result.entries.map((entry) => (
    `${entry.rank}. ${entry.phone} — ${compactScore(entry.scoreOutOf20)}/20`
  ));
  return `${header}\n${rows.join('\n')}\n\nمبروك للمتصدرين، وبالتوفيق للجميع 🌟`;
}
