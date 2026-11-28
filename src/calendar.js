// Kalender: beliebig viele iCal-/ICS-Feeds (Google, Nextcloud, iCloud, Outlook …)
// plus lokale Termine/Geburtstage aus der Admin-Oberfläche.
import ical from 'node-ical';

import crypto from 'node:crypto';

// Pro Feed: geparste Daten, Prüfsumme, ETag/Last-Modified für bedingte Abrufe und Status
const feeds = new Map();
export const DEFAULT_REFRESH_MIN = 2;

const normUrl = (u) => u.trim().replace(/^webcal:\/\//i, 'https://');
const maxAgeOf = (cfg) => Math.max(1, Number(cfg.refreshMinutes) || DEFAULT_REFRESH_MIN) * 60 * 1000;

/** Holt einen Feed, wenn er älter als maxAge ist. Liefert { data, changed }. */
async function fetchIcs(rawUrl, maxAge, force = false) {
  const url = normUrl(rawUrl);
  const f = feeds.get(url) || {};
  if (!force && f.data && Date.now() - f.t < maxAge) return { data: f.data, changed: false };
  try {
    const headers = { 'User-Agent': 'FrameSPIRE/0.1', 'Cache-Control': 'no-cache', Pragma: 'no-cache' };
    if (f.etag && !force) headers['If-None-Match'] = f.etag;
    if (f.lastModified && !force) headers['If-Modified-Since'] = f.lastModified;
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers });
    if (r.status === 304 && f.data) {
      feeds.set(url, { ...f, t: Date.now(), syncedAt: Date.now(), error: null });
      return { data: f.data, changed: false };
    }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const body = await r.text();
    const hash = crypto.createHash('sha1').update(body).digest('hex');
    const changed = !!f.hash && f.hash !== hash;
    const data = hash === f.hash ? f.data : ical.sync.parseICS(body);
    feeds.set(url, {
      data, hash, t: Date.now(), syncedAt: Date.now(), error: null,
      changedAt: changed || !f.hash ? Date.now() : f.changedAt,
      etag: r.headers.get('etag'), lastModified: r.headers.get('last-modified'),
    });
    return { data, changed };
  } catch (e) {
    feeds.set(url, { ...f, t: f.data ? f.t : 0, error: e.message, failedAt: Date.now() });
    if (f.data) return { data: f.data, changed: false };
    throw e;
  }
}

const activeSources = (cfg) => (cfg.icsUrls || []).filter((s) => s?.url && s.enabled !== false);

/** Aktualisiert alle Feeds (fällige oder erzwungen). true, wenn sich ein Kalender geändert hat. */
export async function refreshFeeds(cfg, { force = false } = {}) {
  const results = await Promise.allSettled(activeSources(cfg).map((s) => fetchIcs(s.url, maxAgeOf(cfg), force)));
  return results.some((r) => r.status === 'fulfilled' && r.value.changed);
}

export function feedStatus(cfg) {
  return activeSources(cfg).map((s) => {
    const f = feeds.get(normUrl(s.url)) || {};
    return { name: s.name || 'Kalender', syncedAt: f.syncedAt || null, changedAt: f.changedAt || null, error: f.error || null };
  });
}

/** Kürzel für den Kreis: eigenes Kürzel oder Anfangsbuchstabe des Namens. */
export const shortOf = (src) => String(src?.short || '').trim().slice(0, 2) || (String(src?.name || '').trim().charAt(0) || '?').toUpperCase();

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
          location: text(location) || undefined, color: src.color || null, source: src.name || 'Kalender', short: shortOf(src),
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

function expandLocal(list, from, to, out, sources = []) {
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
        ...personOf(le, sources), icon: le.icon || (le.yearly ? '🎂' : null),
      });
    }
  }
}

/** Eigene Termine einer Person (= Kalender-Abo mit diesem Namen) zuordnen. */
function personOf(le, sources) {
  const src = le.person && sources.find((s) => s.name === le.person);
  if (src) return { color: src.color || null, source: src.name, short: shortOf(src) };
  return { color: le.color || null, source: 'Lokal', short: null };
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
    try { expand((await fetchIcs(src.url, maxAgeOf(cfg))).data, from, to, src, events); }
    catch (e) { errors.push({ source: src.name || src.url, error: e.message }); }
  }));
  expandLocal(cfg.localEvents, from, to, events, cfg.icsUrls || []);
  events.sort((a, b) => new Date(a.start) - new Date(b.start) || (b.allDay - a.allDay));
  return { from: from.toISOString(), to: to.toISOString(), events, errors };
}
