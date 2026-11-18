// Ermittelt, welcher Ordner gerade laufen soll.
// Reihenfolge: manuelle Fixierung > erste passende Regel (von oben) > Standardordner.

const toMin = (s) => {
  const [h, m] = String(s || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

const pad = (n) => String(n).padStart(2, '0');
const monthDay = (d) => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Datumsbereich im Format MM-DD, auch über den Jahreswechsel (z. B. 12-20 bis 01-06). */
function inDateRange(date, from, to) {
  if (!from || !to) return true;
  const md = monthDay(date);
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** Prüft eine Regel. Zeitfenster über Mitternacht (22:00–02:00) gehören zum Starttag. */
export function ruleMatches(rule, now) {
  const days = rule.days || [];
  const f = toMin(rule.from || '00:00');
  const t = toMin(rule.to || '00:00');
  const min = now.getHours() * 60 + now.getMinutes();
  const day = now.getDay();

  if (f === t) return days.includes(day) && inDateRange(now, rule.dateFrom, rule.dateTo); // ganzer Tag
  if (f < t) return days.includes(day) && min >= f && min < t && inDateRange(now, rule.dateFrom, rule.dateTo);

  // über Mitternacht
  if (min >= f) return days.includes(day) && inDateRange(now, rule.dateFrom, rule.dateTo);
  if (min < t) {
    const prev = new Date(now); prev.setDate(prev.getDate() - 1);
    return days.includes((day + 6) % 7) && inDateRange(prev, rule.dateFrom, rule.dateTo);
  }
  return false;
}

export function resolveActive(config, folderNames, now = new Date()) {
  const s = config.schedule;
  const exists = (n) => n && folderNames.includes(n);
  if (exists(s.override)) return { folder: s.override, reason: 'override' };
  for (const rule of s.rules || []) {
    if (rule.enabled === false || !exists(rule.folder)) continue;
    if (ruleMatches(rule, now)) return { folder: rule.folder, reason: 'rule', rule };
  }
  if (exists(s.defaultFolder)) return { folder: s.defaultFolder, reason: 'default' };
  return { folder: folderNames[0] ?? null, reason: 'fallback' };
}

/** Wochenvorschau (Mo–So der aktuellen Woche) in 15-Minuten-Schritten. */
export function weekPreview(config, folderNames, ref = new Date()) {
  const cfg = { ...config, schedule: { ...config.schedule, override: null } };
  const monday = new Date(ref);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const days = [];
  for (let d = 0; d < 7; d++) {
    const date = new Date(monday); date.setDate(monday.getDate() + d);
    const segments = [];
    for (let m = 0; m < 1440; m += 15) {
      const t = new Date(date); t.setHours(0, m, 0, 0);
      const a = resolveActive(cfg, folderNames, t);
      const last = segments.at(-1);
      if (last && last.folder === a.folder) last.to = m + 15;
      else segments.push({ from: m, to: m + 15, folder: a.folder, reason: a.reason });
    }
    days.push({ date: ymd(date), weekday: date.getDay(), segments });
  }
  return { days };
}
