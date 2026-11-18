// Kalender: beliebig viele iCal-/ICS-Feeds (Google, Nextcloud, iCloud, Outlook …)
// plus lokale Termine/Geburtstage aus der Admin-Oberfläche.
import ical from 'node-ical';

const cache = new Map();
const TTL = 10 * 60 * 1000;

async function fetchIcs(rawUrl) {
  const url = rawUrl.trim().replace(/^webcal:\/\//i, 'https://');
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL) return hit.data;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'WallFrame/0.1' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = ical.sync.parseICS(await r.text());
    cache.set(url, { t: Date.now(), data });
    return data;
  } catch (e) {
    if (hit) return hit.data;
    throw e;
  }
}

const text = (v) => (v && typeof v === 'object' ? v.val : v) ?? '';

function expand(data, from, to, src, out) {
  for (const ev of Object.values(data)) {
    if (ev.type !== 'VEVENT' || !ev.start) continue;
    const allDay = ev.datetype === 'date';
    const dur = (ev.end ? +ev.end : +ev.start + (allDay ? 864e5 : 0)) - +ev.start;
    const push = (s, e, summary = ev.summary, location = ev.location) => {
      if (e > from && s < to) {
        out.push({
          title: String(text(summary) || 'Termin'), start: s.toISOString(), end: e.toISOString(), allDay,
          location: text(location) || undefined, color: src.color || null, source: src.name || 'Kalender',
        });
      }
    };

    if (ev.rrule) {
      const dates = ev.rrule.between(new Date(+from - Math.max(dur, 0)), to, true);
      for (const d of dates) {
        const key = d.toISOString().slice(0, 10);
        if (ev.exdate && (ev.exdate[key] || Object.values(ev.exdate).some((x) => +x === +d))) continue;
        const ov = ev.recurrences?.[key];
        if (ov) { push(new Date(ov.start), new Date(ov.end ?? +ov.start + dur), ov.summary, ov.location); continue; }
        const s = allDay ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : d;
        push(s, new Date(+s + dur));
      }
    } else {
      push(new Date(ev.start), new Date(+ev.start + dur));
    }
  }
}

function expandLocal(list, from, to, out) {
  for (const le of list || []) {
    if (!le?.title || !/^\d{4}-\d{2}-\d{2}$/.test(le.date || '')) continue;
    const [y, m, d] = le.date.split('-').map(Number);
    const years = le.yearly
      ? Array.from({ length: to.getFullYear() - from.getFullYear() + 1 }, (_, i) => from.getFullYear() + i)
      : [y];
    for (const yy of years) {
      const allDay = !le.time;
      let s;
      if (allDay) s = new Date(yy, m - 1, d);
      else { const [hh, mm] = le.time.split(':').map(Number); s = new Date(yy, m - 1, d, hh, mm); }
      const e = new Date(+s + (allDay ? 864e5 : 3600e3));
      if (!(e > from && s < to)) continue;
      const title = le.yearly && le.showAge && yy > y ? `${le.title} (${yy - y})` : le.title;
      out.push({
        title, start: s.toISOString(), end: e.toISOString(), allDay,
        color: le.color || null, source: 'Lokal', icon: le.icon || (le.yearly ? '🎂' : null),
      });
    }
  }
}

export async function getEvents(cfg, now = new Date()) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const ahead = new Date(today); ahead.setDate(ahead.getDate() + Math.max(1, Number(cfg.daysAhead) || 7) + 1);
  const from = monthStart;
  const to = ahead > monthEnd ? ahead : monthEnd;

  const events = [];
  const errors = [];
  await Promise.all((cfg.icsUrls || []).filter((s) => s?.url && s.enabled !== false).map(async (src) => {
    try { expand(await fetchIcs(src.url), from, to, src, events); }
    catch (e) { errors.push({ source: src.name || src.url, error: e.message }); }
  }));
  expandLocal(cfg.localEvents, from, to, events);
  events.sort((a, b) => new Date(a.start) - new Date(b.start) || (b.allDay - a.allDay));
  return { from: from.toISOString(), to: to.toISOString(), events, errors };
}
