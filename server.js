import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { initStore, getConfig, updateConfig, touch, onChange, getVersion, newId, deepMerge, MEDIA_DIR, DATA_DIR } from './src/store.js';
import {
  listFolders, listFolderNames, listMedia, folderPath, folderExists, safeName, safeFileName,
  mediaType, uniqueFileName, HttpError,
} from './src/media.js';
import { resolveActive, weekPreview } from './src/schedule.js';
import { getWeather, geocode } from './src/weather.js';
import { getEvents } from './src/calendar.js';
import { requireAdmin, authEnabled } from './src/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 200);
const pkg = JSON.parse(await fs.readFile(path.join(__dirname, 'package.json'), 'utf8'));

await initStore();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// ---------------------------------------------------------------- Live-Updates (SSE)
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
onChange((version) => broadcast('update', { version }));
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25_000).unref();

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

// ---------------------------------------------------------------- Öffentliche Routen (Anzeige)
app.get('/healthz', (req, res) => res.json({ ok: true, version: pkg.version }));

app.get('/api/display', async (req, res) => {
  const cfg = getConfig();
  const active = resolveActive(cfg, await listFolderNames());
  const media = active.folder ? await listMedia(active.folder) : [];
  const { icsUrls, ...calendar } = cfg.widgets.calendar; // Feed-URLs bleiben serverseitig
  res.json({
    version: getVersion(),
    active: { folder: active.folder, reason: active.reason, ruleId: active.rule?.id ?? null },
    media,
    config: { slideshow: cfg.slideshow, display: cfg.display, widgets: { ...cfg.widgets, calendar } },
  });
});

app.get('/api/weather', async (req, res) => res.json(await getWeather(getConfig().widgets.weather)));
app.get('/api/calendar', async (req, res) => res.json(await getEvents(getConfig().widgets.calendar)));

app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
    Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(`retry: 5000\nevent: hello\ndata: ${JSON.stringify({ version: getVersion() })}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

app.use('/media', express.static(MEDIA_DIR, { maxAge: '1h', dotfiles: 'ignore' }));

// ---------------------------------------------------------------- Verwaltung (API)
const admin = express.Router();
admin.use(requireAdmin);

admin.get('/config', (req, res) => res.json(getConfig()));

admin.patch('/config', async (req, res) => {
  const patch = {};
  for (const key of ['slideshow', 'schedule', 'widgets', 'display']) {
    if (req.body && key in req.body) patch[key] = req.body[key];
  }
  // IDs für neue Regeln/Termine vergeben
  for (const r of patch.schedule?.rules ?? []) r.id ||= newId();
  for (const e of patch.widgets?.calendar?.localEvents ?? []) e.id ||= newId();
  res.json(await updateConfig((c) => deepMerge(c, patch)));
});

admin.get('/status', async (req, res) => {
  const cfg = getConfig();
  const folders = await listFolders();
  const active = resolveActive(cfg, folders.map((f) => f.name));
  res.json({
    version: pkg.version, displays: clients.size, auth: authEnabled, dataDir: DATA_DIR,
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
  res.json({ ok: true, displays: clients.size });
});

admin.get('/geocode', async (req, res) => {
  const q = String(req.query.q || '').trim();
  res.json(q.length < 2 ? [] : await geocode(q));
});

// ---- Ordner
admin.get('/folders', async (req, res) => res.json(await listFolders()));

admin.post('/folders', async (req, res) => {
  const name = safeName(req.body?.name);
  if (!name) throw new HttpError(400, 'Ungültiger Ordnername (keine / \\ : * ? " < > |)');
  if (await folderExists(name)) throw new HttpError(409, 'Ordner existiert bereits');
  await fs.mkdir(folderPath(name));
  touch();
  res.status(201).json({ name });
});

admin.patch('/folders/:name', async (req, res) => {
  const from = req.params.name;
  const to = safeName(req.body?.name);
  if (!(await folderExists(from))) throw new HttpError(404, 'Ordner nicht gefunden');
  if (!to) throw new HttpError(400, 'Ungültiger Ordnername');
  if (to !== from && (await folderExists(to))) throw new HttpError(409, 'Zielname existiert bereits');
  await fs.rename(folderPath(from), folderPath(to));
  await updateConfig((c) => {
    if (c.schedule.defaultFolder === from) c.schedule.defaultFolder = to;
    if (c.schedule.override === from) c.schedule.override = to;
    for (const r of c.schedule.rules) if (r.folder === from) r.folder = to;
  });
  res.json({ name: to });
});

admin.delete('/folders/:name', async (req, res) => {
  const name = req.params.name;
  if (!(await folderExists(name))) throw new HttpError(404, 'Ordner nicht gefunden');
  await fs.rm(folderPath(name), { recursive: true, force: true });
  await updateConfig((c) => { if (c.schedule.override === name) c.schedule.override = null; });
  res.json({ ok: true });
});

// ---- Medien
admin.get('/folders/:name/media', async (req, res) => {
  if (!(await folderExists(req.params.name))) throw new HttpError(404, 'Ordner nicht gefunden');
  res.json(await listMedia(req.params.name));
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

admin.post('/folders/:name/upload', async (req, res, next) => {
  if (!(await folderExists(req.params.name))) throw new HttpError(404, 'Ordner nicht gefunden');
  next();
}, upload.array('files'), (req, res) => {
  touch();
  res.json({ uploaded: (req.files || []).map((f) => f.filename), rejected: req.rejected || [] });
});

admin.delete('/folders/:name/media/:file', async (req, res) => {
  const dir = folderPath(req.params.name);
  const file = path.join(dir, path.basename(req.params.file));
  if (!file.startsWith(dir + path.sep)) throw new HttpError(400, 'Ungültiger Dateiname');
  await fs.rm(file);
  touch();
  res.json({ ok: true });
});

app.use('/api/admin', admin);

// ---------------------------------------------------------------- Statische Oberflächen
app.use('/admin', requireAdmin, express.static(path.join(__dirname, 'public/admin')));
app.use('/', express.static(path.join(__dirname, 'public/display')));

// ---------------------------------------------------------------- Fehler
app.use((err, req, res, next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : err.code === 'ENOENT' ? 404 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? `Datei zu groß (max. ${MAX_UPLOAD_MB} MB)` : err.message;
  res.status(status).json({ error: message || 'Interner Fehler' });
});

app.listen(PORT, () => {
  console.log(`WallFrame ${pkg.version} läuft auf Port ${PORT}`);
  console.log(`  Anzeige:    http://localhost:${PORT}/`);
  console.log(`  Verwaltung: http://localhost:${PORT}/admin/${authEnabled ? '  (passwortgeschützt)' : ''}`);
  console.log(`  Daten:      ${DATA_DIR}`);
});
