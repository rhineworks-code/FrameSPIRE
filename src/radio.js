// Internetradio: Sender auflösen, Stream durchreichen (gleiche Herkunft → klappt auch unter HTTPS),
// Songtitel aus den ICY-Metadaten lesen, Sendersuche über radio-browser.info.
import http from 'node:http';
import https from 'node:https';
import { Transform } from 'node:stream';
import { PRESETS } from './radio-stations.js';

const UA = 'FrameSPIRE/0.1 (+https://github.com)';
const DIRECTORY_HOSTS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info', 'nl1.api.radio-browser.info', 'at1.api.radio-browser.info'];
const RESOLVE_TTL = 12 * 3600e3;

const resolved = new Map();   // Sender-ID → { url, via, at }
const nowPlaying = new Map(); // Sender-ID → { title, at }
let onTitle = () => {};

export function initRadio({ titleChanged }) { onTitle = titleChanged; }

// ------------------------------------------------------------------ Senderkatalog
export function allStations(cfg) {
  const custom = (cfg.custom || []).map((s) => ({ ...s, group: 'Eigene Sender', custom: true }));
  return [...PRESETS, ...custom];
}

export function stationById(cfg, id) {
  return allStations(cfg).find((s) => s.id === id) || null;
}

/** Sender für das Widget (Favoriten in eingestellter Reihenfolge). */
export function favoriteStations(cfg) {
  const all = allStations(cfg);
  return (cfg.favorites || []).map((id) => all.find((s) => s.id === id)).filter(Boolean)
    .map(({ id, name, short, color, genre, favicon }) => ({ id, name, short, color, genre, favicon: favicon || null }));
}

export const nowPlayingOf = (id) => nowPlaying.get(id)?.title || null;

// ------------------------------------------------------------------ HTTP-Hilfen
function request(url, { headers = {}, timeout = 10000, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error('Ungültige Adresse')); }
    if (!['http:', 'https:'].includes(u.protocol)) return reject(new Error('Nur http/https wird unterstützt'));
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.get(u, { headers: { 'User-Agent': UA, ...headers }, timeout, insecureHTTPParser: true }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(request(new URL(res.headers.location, u).toString(), { headers, timeout, redirects: redirects - 1 }));
      }
      res.finalUrl = u.toString();
      res.request = req;
      resolve(res);
    });
    req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung')));
    req.on('error', reject);
  });
}

async function readText(res, max = 64 * 1024) {
  let size = 0; const parts = [];
  for await (const c of res) { parts.push(c); size += c.length; if (size > max) break; }
  res.destroy();
  return Buffer.concat(parts).toString('utf8');
}

const isPlaylist = (url, type = '') => /mpegurl|scpls|x-scpls|audio\/x-pn-realaudio/i.test(type) || /\.(m3u8?|pls)(\?|$)/i.test(url);
const isAudio = (type = '') => /^(audio\/|application\/ogg|video\/mp2t|application\/octet-stream)/i.test(type);

/** Öffnet einen Audiostream; folgt .m3u/.pls-Playlisten. HLS wird nicht unterstützt. */
async function openAudio(url, headers = {}, depth = 0) {
  const res = await request(url, { headers });
  const type = res.headers['content-type'] || '';
  if (res.statusCode >= 400) { res.resume(); throw new Error(`HTTP ${res.statusCode}`); }
  if (isPlaylist(res.finalUrl, type) && depth < 2) {
    const text = await readText(res);
    if (/#EXT-X-/i.test(text)) throw new Error('HLS-Streams werden nicht unterstützt');
    const next = text.match(/^\s*File\d+\s*=\s*(\S+)/im)?.[1] || text.split(/\r?\n/).map((l) => l.trim()).find((l) => /^https?:\/\//i.test(l));
    if (!next) throw new Error('Playlist ohne Stream-Adresse');
    return openAudio(next, headers, depth + 1);
  }
  if (!isAudio(type) && type) { res.resume(); throw new Error(`Kein Audio (${type.split(';')[0]})`); }
  return res;
}

// ------------------------------------------------------------------ Senderverzeichnis
async function directory(path, params) {
  const qs = new URLSearchParams(params).toString();
  let lastErr;
  for (const host of DIRECTORY_HOSTS) {
    try {
      const r = await fetch(`https://${host}${path}?${qs}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { lastErr = e; }
  }
  throw new Error(`Senderverzeichnis nicht erreichbar (${lastErr?.message})`);
}

const playable = (s) => s.url_resolved && !s.hls && /^(MP3|AAC|AAC\+|OGG|OPUS)$/i.test(s.codec || 'MP3');

export async function searchDirectory({ q, state, tag }) {
  const params = { hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '40' };
  if (q) params.name = q;
  if (state) params.state = state;
  if (tag) params.tag = tag;
  const list = await directory('/json/stations/search', params);
  return list.filter(playable).map((s) => ({
    uuid: s.stationuuid, name: s.name.trim(), url: s.url_resolved, favicon: s.favicon || null,
    country: s.countrycode, state: s.state, codec: s.codec, bitrate: s.bitrate, tags: (s.tags || '').split(',').filter(Boolean).slice(0, 4),
  }));
}

async function directoryLookup(station) {
  if (!station.search) return null;
  const list = await directory('/json/stations/search', { name: station.search, hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '10' });
  const exact = list.filter(playable);
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9äöü]/g, '');
  return (exact.find((s) => norm(s.name) === norm(station.search)) || exact[0])?.url_resolved || null;
}

/** Liefert eine funktionierende Stream-Antwort; fällt bei Bedarf auf das Senderverzeichnis zurück. */
async function openStation(station, headers) {
  const cached = resolved.get(station.id);
  const candidates = [];
  if (cached && Date.now() - cached.at < (cached.via === 'Verzeichnis' ? 30 * 60e3 : RESOLVE_TTL)) candidates.push(cached);
  if (station.url && cached?.url !== station.url) candidates.push({ url: station.url, via: 'direkt' });
  const errors = [];
  for (const c of candidates) {
    try {
      const res = await openAudio(c.url, headers);
      resolved.set(station.id, { url: c.url, via: c.via, at: Date.now() });
      return res;
    } catch (e) { errors.push(`Stream: ${e.message}`); }
  }
  if (station.search) {
    try {
      const url = await directoryLookup(station);
      if (!url) throw new Error('kein passender Eintrag');
      const res = await openAudio(url, headers);
      resolved.set(station.id, { url, via: 'Verzeichnis', at: Date.now() });
      console.log(`[radio] ${station.name}: neue Adresse aus dem Senderverzeichnis`);
      return res;
    } catch (e) { errors.push(`Ersatzsuche: ${e.message}`); }
  }
  throw new Error(errors.join(' · ') || 'Keine Stream-Adresse');
}

// ------------------------------------------------------------------ ICY-Metadaten
/** Entfernt die eingebetteten Metadaten-Blöcke aus dem Audiostrom und meldet Titeländerungen. */
class IcyStrip extends Transform {
  constructor(metaint, onMeta) {
    super();
    this.metaint = metaint; this.onMeta = onMeta;
    this.state = 'audio'; this.left = metaint; this.meta = [];
  }
  _transform(chunk, enc, cb) {
    let i = 0;
    while (i < chunk.length) {
      if (this.state === 'audio') {
        const n = Math.min(this.left, chunk.length - i);
        this.push(chunk.subarray(i, i + n));
        i += n; this.left -= n;
        if (!this.left) this.state = 'len';
      } else if (this.state === 'len') {
        this.left = chunk[i++] * 16;
        if (this.left) { this.state = 'meta'; this.meta = []; } else { this.state = 'audio'; this.left = this.metaint; }
      } else {
        const n = Math.min(this.left, chunk.length - i);
        this.meta.push(chunk.subarray(i, i + n));
        i += n; this.left -= n;
        if (!this.left) {
          const raw = Buffer.concat(this.meta);
          let text = raw.toString('utf8');
          if (text.includes('�')) text = raw.toString('latin1');
          const m = text.match(/StreamTitle='(.*?)';/s);
          if (m) this.onMeta(m[1].trim());
          this.state = 'audio'; this.left = this.metaint;
        }
      }
    }
    cb();
  }
}

const cleanTitle = (t, station) => {
  if (!t) return null;
  const s = t.replace(/\s+/g, ' ').trim();
  if (!s || s === '-' || s.toLowerCase() === station.name.toLowerCase()) return null;
  return s;
};

// ------------------------------------------------------------------ Verteiler (eine Verbindung pro Sender)
// Egal wie viele Bilderrahmen, Tabs oder Bildschirmschoner zuhören: zum Sender gibt es nur EINE Verbindung.
// Viele parallele Verbindungen von derselben IP sperren manche Sender (z. B. ARD-Streams) sonst irgendwann.
const hubs = new Map();          // Sender-ID → Hub
const clientsById = new Map();   // Geräte-/Seiten-ID → laufende Antwort (eine Wiedergabe pro Seite)
const events = [];               // letzte Ereignisse für die Diagnose
const STALL_MS = 15_000;         // so lange ohne Daten → Verbindung neu aufbauen
const IDLE_MS = 8_000;           // Verbindung nach dem letzten Hörer noch kurz offen halten (schneller Wiederstart)
const MAX_BUFFER = 4 * 1024 * 1024;
const SHAREABLE = /^audio\/(mpeg|mp3|aac|aacp|x-aac)$/i; // Formate, bei denen man mitten im Strom einsteigen kann

function logEvent(station, text, level = 'info') {
  events.unshift({ at: Date.now(), station: station?.name || '–', text, level });
  events.length = Math.min(events.length, 30);
  (level === 'warn' ? console.warn : console.log)(`[radio] ${station?.name || ''}: ${text}`);
}

function killHub(h, why) {
  if (h.dead) return;
  h.dead = true;
  clearTimeout(h.idleTimer);
  if (hubs.get(h.station.id) === h) hubs.delete(h.station.id);
  h.request?.destroy();
  h.upstream?.destroy();
  for (const c of h.clients) c.end();
  h.clients.clear();
  if (why) logEvent(h.station, `Verbindung beendet (${why})`, why.startsWith('keine Hörer') ? 'info' : 'warn');
}

function openHub(station, { register = true } = {}) {
  const h = { station, clients: new Set(), dead: false, type: null, upstream: null, opened: Date.now(), lastData: Date.now(), bytes: 0, exclusive: false };
  if (register) hubs.set(station.id, h);
  h.ready = (async () => {
    const up = await openStation(station, { 'Icy-MetaData': '1' });
    if (h.dead) { up.destroy(); throw new Error('abgebrochen'); }
    h.upstream = up;
    h.type = (up.headers['content-type'] || 'audio/mpeg').split(';')[0].trim();
    h.exclusive = !SHAREABLE.test(h.type);
    const metaint = Number(up.headers['icy-metaint']) || 0;
    const body = metaint > 0 ? up.pipe(new IcyStrip(metaint, (raw) => {
      const title = cleanTitle(raw, station);
      if (title !== (nowPlaying.get(station.id)?.title ?? null)) {
        nowPlaying.set(station.id, { title, at: Date.now() });
        onTitle(station.id, title);
      }
    })) : up;
    body.on('data', (chunk) => {
      h.lastData = Date.now();
      h.bytes += chunk.length;
      for (const c of h.clients) {
        if (c.writableLength > MAX_BUFFER) { c.destroy(); continue; } // Gerät liest nicht mehr mit
        c.write(chunk);
      }
    });
    body.on('end', () => killHub(h, 'Sender hat den Stream beendet'));
    body.on('error', (e) => killHub(h, e.message));
    up.on('error', (e) => killHub(h, e.message));
    up.on('close', () => killHub(h, 'Verbindung zum Sender getrennt'));
    logEvent(station, `verbunden (${h.type}${metaint ? ', mit Songtitel' : ''})`);
  })();
  h.ready.catch((e) => { if (!h.dead) { logEvent(station, `nicht erreichbar: ${e.message}`, 'warn'); killHub(h); } });
  return h;
}

function releaseClient(h, res) {
  h.clients.delete(res);
  if (!h.clients.size && !h.dead) {
    clearTimeout(h.idleTimer);
    h.idleTimer = setTimeout(() => !h.clients.size && killHub(h, 'keine Hörer mehr'), IDLE_MS);
  }
}

// Hängende Verbindungen erkennen (Sender schickt nichts mehr) → schließen, die Anzeigen verbinden sich neu
setInterval(() => {
  for (const h of hubs.values()) if (h.upstream && Date.now() - h.lastData > STALL_MS) killHub(h, `seit ${STALL_MS / 1000} s keine Daten`);
}, 5000).unref();

/** Express-Handler: reicht den Stream des Senders an den Browser durch. */
export async function streamStation(station, req, res, clientId) {
  // Schließt die Seite die Verbindung, solange noch verbunden wird, darf nichts offen bleiben
  let closed = false;
  let hub = null;
  res.on('close', () => { closed = true; if (hub) releaseClient(hub, res); if (clientsById.get(clientId) === res) clientsById.delete(clientId); });

  // Eine Wiedergabe pro Seite: eine ältere Verbindung derselben Seite beenden
  if (clientId) {
    const prev = clientsById.get(clientId);
    if (prev && prev !== res) prev.end();
    clientsById.set(clientId, res);
  }

  let h = hubs.get(station.id);
  if (!h || h.dead) h = openHub(station);
  try {
    await h.ready;
  } catch (e) {
    if (closed) return;
    return res.status(502).json({ error: `${station.name} ist gerade nicht erreichbar: ${e.message}` });
  }
  // Formate, bei denen man nicht mittendrin einsteigen kann (z. B. Ogg): eigene Verbindung
  if (h.exclusive && h.clients.size) {
    h = openHub(station, { register: false });
    try { await h.ready; } catch (e) { if (!closed) res.status(502).json({ error: e.message }); return; }
  }
  if (closed || h.dead) return;
  hub = h;
  clearTimeout(h.idleTimer);
  res.writeHead(200, { 'Content-Type': h.type || 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  h.clients.add(res);
}

/** Für die Diagnose in der Verwaltung. */
export function radioStatus() {
  return {
    connections: [...hubs.values()].filter((h) => !h.dead).map((h) => ({
      station: h.station.name, listeners: h.clients.size, type: h.type, since: h.opened,
      kbit: h.upstream ? Math.round((h.bytes * 8) / Math.max(1, Date.now() - h.opened)) : null,
      lastData: h.lastData, connecting: !h.upstream,
    })),
    events: events.slice(0, 15),
  };
}

/** Prüft Sender (für die Verwaltung): erreichbar? über welche Adresse? */
export async function checkStation(station) {
  const t = Date.now();
  try {
    const res = await openStation(station, {});
    const type = (res.headers['content-type'] || '').split(';')[0];
    res.destroy();
    const r = resolved.get(station.id);
    return { id: station.id, ok: true, via: r?.via || 'direkt', type, ms: Date.now() - t };
  } catch (e) {
    return { id: station.id, ok: false, error: e.message, ms: Date.now() - t };
  }
}
