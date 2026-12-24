import express from 'express';
import { WebSocketServer } from 'ws';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { initStore, getConfig, updateConfig, touch, onChange, getVersion, newId, deepMerge, DATA_DIR } from './src/store.js';
import {
  listFolders, listFolderNames, listMedia, folderPath, filePath, folderExists, safeName, safeFileName,
  mediaType, uniqueFileName, clearMediaCache, HttpError,
} from './src/media.js';
import {
  applyStorage, testStorage, storageStatus, startStorageWatchdog, isReadOnly, fixOwner, SMB_VERSIONS,
} from './src/storage.js';
import { resolveActive, weekPreview } from './src/schedule.js';
import { getWeather, geocode } from './src/weather.js';
import { getEvents, refreshFeeds, feedStatus } from './src/calendar.js';
import { initFaces, faceStatus, setManualFocus, renameFolderFocus, resetAutoFocus } from './src/faces.js';
import { thumbnail } from './src/thumbs.js';
import * as updater from './src/updater.js';
import {
  initRadio, allStations, stationById, favoriteStations, nowPlayingOf, searchDirectory, streamStation, checkStation, radioStatus,
} from './src/radio.js';
import {
  initAuth, requireAdmin, requireDisplay, canViewDisplay, sameOrigin, securityHeaders, sessionOf, login, setup, clearSession,
  setupRequired, passwordFromEnv, getUsername, getDisplayAccess, getDisplayKey, changePassword,
  logoutAllAdmins, setDisplayAccess, regenerateDisplayKey,
} from './src/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8060);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 200);
const pkg = JSON.parse(await fs.readFile(path.join(__dirname, 'package.json'), 'utf8'));

await initStore();
await initAuth();
await initFaces(() => touch()); // neue Fokuspunkte → Anzeigen aktualisieren
try { await applyStorage(); } catch (e) { console.warn('[speicher] Start ohne Bilder-Speicher:', e.message); }

const app = express();
app.disable('x-powered-by');
// Reverse-Proxy (Nginx Proxy Manager, Traefik, Caddy …): X-Forwarded-* aus dem lokalen Netz vertrauen,
// damit HTTPS erkannt wird (Secure-Cookies) und die echte Client-IP für den Sperr-Schutz zählt.
const TRUST_PROXY = process.env.TRUST_PROXY ?? 'loopback, linklocal, uniquelocal';
app.set('trust proxy', TRUST_PROXY === 'false' ? false : TRUST_PROXY === 'true' ? true : TRUST_PROXY);
app.use(securityHeaders);
app.use(express.json({ limit: '1mb' }));
app.use(sameOrigin);

// ---------------------------------------------------------------- Live-Updates (SSE)
// Anzeigen verbinden sich per WebSocket (zählt nicht zur 6-Verbindungen-Grenze des Browsers);
// Server-Sent Events bleiben als Rückfall, falls ein Proxy keine WebSockets durchlässt.
const clients = new Set();     // SSE
const sockets = new Set();     // WebSocket
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
  const json = JSON.stringify({ event, data });
  for (const ws of sockets) if (ws.readyState === 1) ws.send(json);
}
const displayCount = () => clients.size + sockets.size;
onChange(() => clearMediaCache());
onChange((version) => broadcast('update', { version }));
startStorageWatchdog(touch);
initRadio({ titleChanged: (id, title) => broadcast('radio', { id, title }) });
updater.startUpdateChecks((s) => {
  console.log(`[update] Neue Version verfügbar: ${s.latest.sha.slice(0, 7)} – ${s.latest.message}`);
  broadcast('update-available', { sha: s.latest.sha });
});
setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
  for (const ws of sockets) { if (ws.alive === false) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 25_000).unref();

// Zeitplan-Wächter: wechselt der aktive Ordner (Uhrzeit/Wochentag), werden alle Anzeigen benachrichtigt.
let lastActive;
setInterval(async () => {
  try {
    const { folder } = resolveActive(getConfig(), await listFolderNames());
    if (lastActive !== undefined && folder !== lastActive) {
      console.log(`[zeitplan] Wechsel: ${lastActive ?? '–'} → ${folder ?? '–'}`);
      touch();
    }
    lastActive = folder;
  } catch (e) { console.warn('[zeitplan]', e.message); }
}, 15_000).unref();

// Kalender-Wächter: prüft die Abos im eingestellten Takt und schickt Änderungen sofort an die Anzeigen.
setInterval(async () => {
  const cal = getConfig().widgets.calendar;
  if (!cal.enabled || !cal.icsUrls?.length) return;
  try {
    if (await refreshFeeds(cal)) {
      console.log('[kalender] Änderung erkannt – Anzeigen werden aktualisiert');
      broadcast('calendar', {});
    }
  } catch (e) { console.warn('[kalender]', e.message); }
}, 30_000).unref();

// ---------------------------------------------------------------- Anzeige (Geräte-Link, Anmeldung oder offen)
const display = express.Router();
display.use(requireDisplay);
app.get('/healthz', (req, res) => res.json({ ok: true, version: pkg.version, sha: updater.current.sha }));

// ---------------------------------------------------------------- Anmeldung (öffentlich)
app.use('/login', express.static(path.join(__dirname, 'public/login')));

app.get('/api/auth/state', (req, res) => {
  const s = sessionOf(req, res);
  res.json({ setupRequired: setupRequired(), role: s?.role ?? null, user: s?.role === 'admin' ? getUsername() : null });
});
app.post('/api/auth/login', async (req, res) => {
  const r = await login(req, res, req.body || {});
  res.status(r.ok ? 200 : r.status).json(r);
});
app.post('/api/auth/setup', async (req, res) => {
  const r = await setup(req, res, req.body || {});
  res.status(r.ok ? 200 : r.status).json(r);
});
app.post('/api/auth/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

// ---------------------------------------------------------------- Verwaltung (Oberfläche)
app.use('/admin', requireAdmin, express.static(path.join(__dirname, 'public/admin')));

display.get('/api/display', async (req, res) => {
  const cfg = getConfig();
  const active = resolveActive(cfg, await listFolderNames());
  const media = active.folder ? await listMedia(active.folder) : [];
  const { icsUrls, ...calendar } = cfg.widgets.calendar; // Feed-URLs bleiben serverseitig
  const { custom, ...radioCfg } = cfg.widgets.radio;
  const radio = { ...radioCfg, stations: favoriteStations(cfg.widgets.radio), title: nowPlayingOf(radioCfg.current) };
  res.json({
    version: getVersion(),
    active: { folder: active.folder, reason: active.reason, ruleId: active.rule?.id ?? null },
    storage: { ok: storageStatus().ok, error: storageStatus().error, mode: storageStatus().mode },
    media,
    config: { slideshow: cfg.slideshow, display: cfg.display, widgets: { ...cfg.widgets, calendar, radio } },
  });
});

display.get('/api/weather', async (req, res) => res.json(await getWeather(getConfig().widgets.weather)));
display.get('/api/calendar', async (req, res) => res.json(await getEvents(getConfig().widgets.calendar)));

display.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
    Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(`retry: 5000\nevent: hello\ndata: ${JSON.stringify({ version: getVersion() })}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

// ---- Radio (für Anzeigen und Verwaltung)
display.get('/api/radio/stream/:id', async (req, res) => {
  const station = stationById(getConfig().widgets.radio, req.params.id);
  if (!station) throw new HttpError(404, 'Sender nicht gefunden');
  await streamStation(station, req, res, String(req.query.c || '').slice(0, 40));
});
display.get('/api/radio/now', (req, res) => {
  const r = getConfig().widgets.radio;
  res.json({ id: r.current, playing: r.playing, title: nowPlayingOf(r.current) });
});
/** Bedienung vom Widget (Touch) oder aus der Verwaltung – gilt für alle Anzeigen. */
display.post('/api/radio/control', async (req, res) => {
  const { action, id, volume } = req.body || {};
  const cfg = getConfig().widgets.radio;
  const favs = favoriteStations(cfg);
  if (action === 'select' && !stationById(cfg, id)) throw new HttpError(404, 'Sender nicht gefunden');
  await updateConfig((c) => {
    const r = c.widgets.radio;
    const step = (d) => {
      if (!favs.length) return;
      const i = favs.findIndex((s) => s.id === r.current);
      r.current = favs[(i + d + favs.length) % favs.length].id;
      r.playing = true;
    };
    switch (action) {
      case 'play': r.playing = true; break;
      case 'pause': case 'stop': r.playing = false; break;
      case 'toggle': r.playing = !r.playing; break;
      case 'next': step(1); break;
      case 'prev': step(-1); break;
      case 'select': r.current = id; r.playing = true; break;
      case 'volume': r.volume = Math.min(1, Math.max(0, Number(volume) || 0)); break;
      default: throw new HttpError(400, 'Unbekannte Aktion');
    }
  });
  const r = getConfig().widgets.radio;
  res.json({ current: r.current, playing: r.playing, volume: r.volume, title: nowPlayingOf(r.current) });
});

display.get('/thumb/:folder/*file', async (req, res, next) => {
  const full = filePath(req.params.folder, [].concat(req.params.file).join('/'));
  if (mediaType(full) !== 'image') throw new HttpError(404, 'Nicht gefunden');
  try {
    res.sendFile(await thumbnail(full, Number(req.query.w) || 400), { maxAge: '7d' });
  } catch (e) {
    if (e.code === 'ENOENT') throw new HttpError(404, 'Nicht gefunden');
    res.sendFile(full, { maxAge: '1h' }); // Format, das sharp nicht kann → Original
  }
});

display.get('/media/:folder/*file', (req, res, next) => {
  const full = filePath(req.params.folder, [].concat(req.params.file).join('/'));
  if (!mediaType(full)) throw new HttpError(404, 'Nicht gefunden');
  res.sendFile(full, { maxAge: '1h' }, (err) => err && next(err.code === 'ENOENT' ? new HttpError(404, 'Nicht gefunden') : err));
});

// ---------------------------------------------------------------- Verwaltung (API)
const admin = express.Router();
admin.use(requireAdmin);

// SMB-Passwort verlässt den Server nie
function publicConfig(cfg) {
  const c = structuredClone(cfg);
  c.storage.smb.passwordSet = !!c.storage.smb.password;
  c.storage.smb.password = '';
  return c;
}
const requireWritable = (req, res, next) => {
  if (isReadOnly()) throw new HttpError(403, 'Der Speicher ist auf „nur lesen“ gestellt.');
  next();
};

admin.get('/config', (req, res) => res.json(publicConfig(getConfig())));

admin.patch('/config', async (req, res) => {
  const patch = {};
  for (const key of ['slideshow', 'schedule', 'widgets', 'display']) {
    if (req.body && key in req.body) patch[key] = req.body[key];
  }
  // IDs für neue Regeln/Termine vergeben
  for (const r of patch.schedule?.rules ?? []) r.id ||= newId();
  for (const e of patch.widgets?.calendar?.localEvents ?? []) e.id ||= newId();
  res.json(publicConfig(await updateConfig((c) => deepMerge(c, patch))));
});

admin.get('/status', async (req, res) => {
  const cfg = getConfig();
  const folders = await listFolders();
  const active = resolveActive(cfg, folders.map((f) => f.name));
  res.json({
    version: pkg.version, sha: updater.current.sha, update: updater.status().available,
    displays: displayCount(), auth: true, user: getUsername(), dataDir: DATA_DIR,
    storage: storageStatus(), readOnly: isReadOnly(),
    active: { folder: active.folder, reason: active.reason, rule: active.rule ?? null },
    folders, serverTime: new Date().toISOString(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
});

admin.get('/schedule/preview', async (req, res) => res.json(weekPreview(getConfig(), await listFolderNames())));

admin.post('/override', async (req, res) => {
  const folder = req.body?.folder ?? null;
  if (folder !== null && !(await folderExists(folder))) throw new HttpError(404, 'Ordner nicht gefunden');
  await updateConfig((c) => { c.schedule.override = folder; });
  res.json({ ok: true, override: folder });
});

admin.post('/command', (req, res) => {
  const action = req.body?.action;
  if (!['next', 'prev', 'reload'].includes(action)) throw new HttpError(400, 'Unbekannter Befehl');
  broadcast('command', { action });
  res.json({ ok: true, displays: displayCount() });
});

admin.get('/calendar/status', (req, res) => res.json(feedStatus(getConfig().widgets.calendar)));

admin.post('/calendar/sync', async (req, res) => {
  const cal = getConfig().widgets.calendar;
  await refreshFeeds(cal, { force: true });
  broadcast('calendar', {});
  const data = await getEvents(cal);
  res.json({ feeds: feedStatus(cal), events: data.events.length, errors: data.errors });
});

admin.get('/geocode', async (req, res) => {
  const q = String(req.query.q || '').trim();
  res.json(q.length < 2 ? [] : await geocode(q));
});

// ---- Fokuspunkte (Gesichter)
admin.get('/faces', (req, res) => res.json(faceStatus()));
admin.post('/faces/reset', async (req, res) => { await resetAutoFocus(); touch(); res.json(faceStatus()); });
admin.post('/focus', async (req, res) => {
  const { folder, name, x, y, reset, fit } = req.body || {};
  if (!(await folderExists(folder))) throw new HttpError(404, 'Ordner nicht gefunden');
  filePath(folder, name); // Pfad prüfen
  if (fit !== undefined && !['auto', 'fill', 'full'].includes(fit)) throw new HttpError(400, 'Ungültige Darstellung');
  await setManualFocus(folder, name, { x, y, fit, resetPoint: !!reset });
  touch();
  const item = (await listMedia(folder, { fresh: true })).find((m) => m.name === name);
  res.json({ ok: true, focus: item?.focus ?? null });
});

// ---- Radio (Verwaltung)
admin.get('/radio/catalog', (req, res) => {
  const r = getConfig().widgets.radio;
  res.json(allStations(r).map(({ url, search, ...s }) => ({ ...s, hasUrl: !!url, favorite: r.favorites.includes(s.id) })));
});
admin.get('/radio/search', async (req, res) => {
  const { q = '', state = '', tag = '' } = req.query;
  if (String(q).trim().length < 2 && !state && !tag) return res.json([]);
  res.json(await searchDirectory({ q: String(q).trim(), state: String(state), tag: String(tag) }));
});
admin.get('/radio/status', (req, res) => res.json(radioStatus()));
admin.post('/radio/check', async (req, res) => {
  const r = getConfig().widgets.radio;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 40) : r.favorites;
  const stations = ids.map((id) => stationById(r, id)).filter(Boolean);
  const results = [];
  for (let i = 0; i < stations.length; i += 6) results.push(...await Promise.all(stations.slice(i, i + 6).map(checkStation)));
  res.json(results);
});

// ---- Update
admin.get('/update', (req, res) => res.json(updater.status()));
admin.post('/update/check', async (req, res) => res.json(await updater.check()));
admin.post('/update/apply', async (req, res) => {
  res.json(await updater.apply());
});
admin.post('/backup', async (req, res) => res.json({ file: await updater.backupSettings() }));

// ---- Zugang & Sicherheit
const displayLink = (req) => `${req.protocol}://${req.host}/?key=${getDisplayKey()}`;
const securityInfo = (req) => ({
  username: getUsername(), passwordFromEnv: passwordFromEnv(), displayAccess: getDisplayAccess(),
  displayLink: displayLink(req), https: req.secure, trustProxy: TRUST_PROXY,
});
admin.get('/security', (req, res) => res.json(securityInfo(req)));
admin.post('/security/password', async (req, res) => {
  const r = await changePassword(req.body || {});
  if (!r.ok) throw new HttpError(r.status, r.error);
  await logoutAllAdmins(req, res); // neue Sitzung für dieses Gerät
  res.json({ ok: true });
});
admin.post('/security/logout-all', async (req, res) => { await logoutAllAdmins(req, res); res.json({ ok: true }); });
admin.post('/security/display-access', async (req, res) => {
  await setDisplayAccess(req.body?.mode);
  res.json(securityInfo(req));
});
admin.post('/security/display-key', async (req, res) => {
  await regenerateDisplayKey();
  broadcast('command', { action: 'reload' }); // Geräte mit altem Link landen auf der Anmeldeseite
  res.json(securityInfo(req));
});

// ---- Speicherort
function buildStorage(body = {}) {
  const cur = getConfig().storage;
  const mode = ['local', 'smb', 'path'].includes(body.mode) ? body.mode : cur.mode;
  const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
  const smbIn = body.smb || {};
  const smb = {
    host: str(smbIn.host ?? cur.smb.host), share: str(smbIn.share ?? cur.smb.share), path: str(smbIn.path ?? cur.smb.path),
    username: str(smbIn.username ?? cur.smb.username, 120), domain: str(smbIn.domain ?? cur.smb.domain, 120),
    version: SMB_VERSIONS.includes(smbIn.version) ? smbIn.version : cur.smb.version,
    // leeres Passwortfeld = bisheriges behalten; clearPassword = bewusst entfernen
    password: smbIn.clearPassword ? '' : (smbIn.password ? String(smbIn.password) : cur.smb.password),
  };
  return {
    mode, smb,
    readOnly: body.readOnly ?? cur.readOnly,
    recursive: body.recursive ?? cur.recursive,
    path: str(body.path ?? cur.path) || '/mnt/network',
  };
}

admin.get('/storage', (req, res) => {
  res.json({ config: publicConfig(getConfig()).storage, status: storageStatus(), root: process.getuid?.() === 0 });
});

admin.post('/storage/test', async (req, res) => res.json(await testStorage(buildStorage(req.body))));

admin.post('/storage', async (req, res) => {
  const next = buildStorage(req.body);
  try {
    await applyStorage({ ...getConfig(), storage: next });
  } catch (e) {
    await applyStorage().catch(() => {}); // vorherigen Speicher wiederherstellen
    throw new HttpError(400, e.message);
  }
  await updateConfig((c) => { c.storage = next; });
  console.log(`[speicher] ${storageStatus().label}`);
  res.json({ ok: true, status: storageStatus() });
});

// ---- Ordner
admin.get('/folders', async (req, res) => res.json(await listFolders()));

admin.post('/folders', requireWritable, async (req, res) => {
  const name = safeName(req.body?.name);
  if (!name) throw new HttpError(400, 'Ungültiger Ordnername (keine / \\ : * ? " < > |)');
  if (await folderExists(name)) throw new HttpError(409, 'Ordner existiert bereits');
  await fs.mkdir(folderPath(name));
  await fixOwner(folderPath(name));
  touch();
  res.status(201).json({ name });
});

admin.patch('/folders/:name', requireWritable, async (req, res) => {
  const from = req.params.name;
  const to = safeName(req.body?.name);
  if (!(await folderExists(from))) throw new HttpError(404, 'Ordner nicht gefunden');
  if (!to) throw new HttpError(400, 'Ungültiger Ordnername');
  if (to !== from && (await folderExists(to))) throw new HttpError(409, 'Zielname existiert bereits');
  await fs.rename(folderPath(from), folderPath(to));
  await renameFolderFocus(from, to);
  await updateConfig((c) => {
    if (c.schedule.defaultFolder === from) c.schedule.defaultFolder = to;
    if (c.schedule.override === from) c.schedule.override = to;
    for (const r of c.schedule.rules) if (r.folder === from) r.folder = to;
  });
  res.json({ name: to });
});

admin.delete('/folders/:name', requireWritable, async (req, res) => {
  const name = req.params.name;
  if (!(await folderExists(name))) throw new HttpError(404, 'Ordner nicht gefunden');
  await fs.rm(folderPath(name), { recursive: true, force: true });
  await updateConfig((c) => { if (c.schedule.override === name) c.schedule.override = null; });
  res.json({ ok: true });
});

// ---- Medien
admin.get('/folders/:name/media', async (req, res) => {
  if (!(await folderExists(req.params.name))) throw new HttpError(404, 'Ordner nicht gefunden');
  res.json(await listMedia(req.params.name, { fresh: true }));
});

const upload = multer({
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 500 },
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, folderPath(req.params.name)),
    filename: async (req, file, cb) => {
      try {
        let name = file.originalname;
        const utf8 = Buffer.from(name, 'latin1').toString('utf8'); // busboy liefert latin1
        if (!utf8.includes('�')) name = utf8;
        cb(null, await uniqueFileName(folderPath(req.params.name), safeFileName(name)));
      } catch (e) { cb(e); }
    },
  }),
  fileFilter: (req, file, cb) => {
    const ok = !!mediaType(file.originalname);
    if (!ok) (req.rejected ||= []).push(file.originalname);
    cb(null, ok);
  },
});

admin.post('/folders/:name/upload', requireWritable, async (req, res, next) => {
  if (!(await folderExists(req.params.name))) throw new HttpError(404, 'Ordner nicht gefunden');
  next();
}, upload.array('files'), async (req, res) => {
  for (const f of req.files || []) await fixOwner(f.path);
  listMedia(req.params.name, { fresh: true }).catch(() => {}); // Gesichtserkennung sofort einreihen
  touch();
  res.json({ uploaded: (req.files || []).map((f) => f.filename), rejected: req.rejected || [] });
});

admin.delete('/folders/:name/media/*file', requireWritable, async (req, res) => {
  const file = filePath(req.params.name, [].concat(req.params.file).join('/'));
  if (!mediaType(file)) throw new HttpError(400, 'Keine Mediendatei');
  await fs.rm(file);
  touch();
  res.json({ ok: true });
});

app.use('/api/admin', admin);
app.use(display);
app.use('/', requireDisplay, express.static(path.join(__dirname, 'public/display')));

// ---------------------------------------------------------------- Fehler
app.use((err, req, res, next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : err.code === 'ENOENT' ? 404 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? `Datei zu groß (max. ${MAX_UPLOAD_MB} MB)` : err.message;
  res.status(status).json({ error: message || 'Interner Fehler' });
});

const server = app.listen(PORT, () => {
  console.log(`FrameSPIRE ${pkg.version} (${updater.current.sha.slice(0, 7)}) läuft auf Port ${PORT}`);
  console.log(`  Anzeige:    http://localhost:${PORT}/`);
  console.log(`  Verwaltung: http://localhost:${PORT}/admin/`);
  console.log(`  Daten:      ${DATA_DIR}`);
  console.log(`  Bilder:     ${storageStatus().label}${storageStatus().ok ? '' : ' – FEHLER: ' + storageStatus().error}`);
});

// ---------------------------------------------------------------- WebSocket für Live-Updates der Anzeigen
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (url.pathname !== '/api/ws' || !canViewDisplay(req) || (origin && new URL(origin).host !== String(host).split(',')[0].trim())) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('close', () => sockets.delete(ws));
    ws.on('error', () => sockets.delete(ws));
    sockets.add(ws);
    ws.send(JSON.stringify({ event: 'hello', data: { version: getVersion() } }));
  });
});
