import { WIDGETS, WIDGET_ORDER } from './widgets.js';
import * as radioPlayer from './radio.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const isPreview = new URLSearchParams(location.search).has('preview');

const S = {
  cfg: null, cfgKey: '', sig: '', folder: undefined,
  order: [], pos: -1, current: null, timer: null, token: 0, widgets: [], focus: {},
};

// ------------------------------------------------------------------ Daten laden
async function load() {
  try {
    const r = await fetch('/api/display', { cache: 'no-store' });
    if (r.status === 401) { location.href = '/login/?next=/'; return; }
    if (!r.ok) throw new Error(r.status);
    apply(await r.json());
    setStatus(null);
  } catch {
    setStatus('Keine Verbindung zum Server …');
  }
}

function apply(d) {
  // Radio-Zustand (Sender, Play/Pause, Lautstärke, Titel) ändert sich oft – das soll keine Widgets neu aufbauen
  const r = d.config.widgets.radio;
  if (r) {
    radioPlayer.sync(r);
    const { current, playing, volume, title, ...stable } = r;
    d = { ...d, config: { ...d.config, widgets: { ...d.config.widgets, radio: stable } } };
  }
  S.storage = d.storage;
  S.focus = Object.fromEntries(d.media.filter((m) => m.focus).map((m) => [m.name, m.focus])); // aktualisiert sich laufend
  refocusCurrent();
  const cfgKey = JSON.stringify(d.config);
  let reshuffle = false;
  if (cfgKey !== S.cfgKey) {
    reshuffle = S.cfg && S.cfg.slideshow.shuffle !== d.config.slideshow.shuffle;
    S.cfg = d.config; S.cfgKey = cfgKey;
    applyDisplay();
    renderWidgets();
  }
  const sig = `${d.storage?.ok}|${d.active.folder}|${d.media.map((m) => `${m.name}:${m.mtime}`).join('|')}`;
  if (sig !== S.sig || reshuffle) {
    const folderChanged = d.active.folder !== S.folder;
    S.sig = sig; S.folder = d.active.folder;
    setPlaylist(d.media, folderChanged || reshuffle);
  }
}

function applyDisplay() {
  const { display, slideshow } = S.cfg;
  document.body.className = document.body.className.replace(/theme-\S+/g, '').trim() + ` theme-${display.theme || 'glass'}`;
  document.documentElement.style.setProperty('--scale', display.widgetScale || 1);
  document.documentElement.style.setProperty('--fade', `${slideshow.transition === 'none' ? 0 : slideshow.transitionDuration}s`);
  checkNight();
}

// ------------------------------------------------------------------ Playlist
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function setPlaylist(media, restart) {
  const currentName = S.order[S.pos]?.name;
  S.order = S.cfg.slideshow.shuffle ? shuffle([...media]) : [...media];
  $('#empty').hidden = media.length > 0;
  const down = S.storage && !S.storage.ok;
  $('#empty-icon').textContent = down ? '📡' : '🖼️';
  $('#empty-title').textContent = down ? 'Bilder-Speicher nicht erreichbar' : 'Noch keine Bilder';
  $('#empty-text').innerHTML = down
    ? `${S.storage.error?.replace(/[<>&]/g, '') || ''}<br>Es wird automatisch erneut versucht.`
    : `Lade Bilder in der Verwaltung hoch:<br><strong>${location.origin}/admin</strong>`;
  if (!media.length) { clearTimeout(S.timer); S.current?.remove(); S.current = null; S.pos = -1; return; }
  const idx = S.order.findIndex((m) => m.name === currentName);
  if (restart || idx < 0 || !S.current) { S.pos = -1; next(); } else S.pos = idx;
}

function next(step = 1) {
  if (!S.order.length) return;
  const wrapped = S.pos + step >= S.order.length;
  if (wrapped && step > 0 && S.cfg.slideshow.shuffle && S.order.length > 2) {
    const last = S.order[S.pos];
    shuffle(S.order);
    if (S.order[0] === last) [S.order[0], S.order[1]] = [S.order[1], S.order[0]];
    S.pos = 0;
  } else {
    S.pos = (S.pos + step + S.order.length) % S.order.length;
  }
  show(S.order[S.pos]);
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Welcher Anteil des Bildes ist bei „Füllen“ sichtbar? */
function visibleFraction(w, h) {
  const s = Math.max(innerWidth / w, innerHeight / h);
  return { x: Math.min(1, innerWidth / (w * s)), y: Math.min(1, innerHeight / (h * s)) };
}

function fitMode(ss, w, h, focus, isImage) {
  // Pro Bild festgelegt (Fokus-Editor) hat Vorrang vor der allgemeinen Einstellung
  if (focus?.fit === 'full') return 'contain';
  if (focus?.fit === 'fill') return 'cover';
  if (ss.fit === 'cover' || ss.fit === 'contain') return ss.fit;
  if (!w || !h) return 'cover';
  const diff = Math.abs(Math.log((w / h) / (innerWidth / innerHeight)));
  if (diff < 0.28) return 'cover';                              // passt ungefähr → füllen
  if (!isImage || ss.portraitFill === false) return 'contain';  // ganz zeigen mit Unschärfe-Rand
  // Würden Gesichter abgeschnitten (z. B. Gruppe übereinander), lieber ganz zeigen
  if (focus?.box && !focus.manual) {
    const v = visibleFraction(w, h);
    if (focus.box.h > v.y * 1.02 || focus.box.w > v.x * 1.02) return 'contain';
  }
  return 'cover';
}

/** Setzt den Bildausschnitt so, dass der Fokuspunkt möglichst mittig liegt. Liefert ihn in Bildschirm-%. */
function placeFocus(fg, w, h, focus) {
  const W = innerWidth, H = innerHeight;
  const s = Math.max(W / w, H / h);
  const rw = w * s, rh = h * s;
  const fx = focus?.x ?? 0.5;
  const fy = focus?.y ?? (h > w ? 0.38 : 0.5); // noch nicht analysiert: Hochkant eher oberes Drittel
  const ox = rw > W + 1 ? clamp(fx * rw - W / 2, 0, rw - W) : 0;
  const oy = rh > H + 1 ? clamp(fy * rh - H / 2, 0, rh - H) : 0;
  fg.style.objectPosition = `${rw > W + 1 ? (ox / (rw - W)) * 100 : 50}% ${rh > H + 1 ? (oy / (rh - H)) * 100 : 50}%`;
  // Wie groß ist der Gesichtsbereich auf dem Bildschirm? Begrenzt den Zoom.
  const box = focus?.box;
  const boxShare = box ? Math.max((box.w * rw) / W, (box.h * rh) / H) : 0;
  return { x: ((fx * rw - ox) / W) * 100, y: ((fy * rh - oy) / H) * 100, maxScale: box ? clamp(0.96 / boxShare, 1, 1.18) : 1.18 };
}

/** Fokus kam erst nach dem Anzeigen an (frisch hochgeladen) → Ausschnitt sanft nachführen. */
function refocusCurrent() {
  const c = S.shown;
  if (!c || c.item.type !== 'image' || !S.cfg) return;
  const raw = S.focus[c.item.name];
  if (!raw || JSON.stringify(raw) === c.focusKey) return;
  c.focusKey = JSON.stringify(raw);
  // Darstellung für dieses Bild geändert (füllen ↔ ganz)? → neu einblenden
  if (fitMode(S.cfg.slideshow, c.w, c.h, raw, true) !== c.mode) { show(c.item); return; }
  if (c.mode !== 'cover' || S.cfg.slideshow.faceFocus === false) return;
  const f = raw;
  const origin = placeFocus(c.fg, c.w, c.h, f);
  if (c.fg.closest('.kb')) c.fg.style.transformOrigin = `${origin.x}% ${origin.y}%`;
}

function kenBurns(el, ss, origin) {
  const r = (a, b) => a + Math.random() * (b - a);
  const max = origin?.maxScale ?? 1.18;
  const s1 = r(1.0, Math.min(1.05, max)), s2 = r(Math.min(1.1, max), max);
  const [a, b] = Math.random() > 0.35 ? [s1, s2] : [s2, s1]; // meist hineinzoomen
  const drift = origin ? 1 : 3; // mit Fokus kaum schwenken, damit Gesichter im Bild bleiben
  if (origin) el.style.transformOrigin = `${origin.x}% ${origin.y}%`;
  el.style.setProperty('--kb-from', `scale(${a}) translate(${r(-drift, drift)}%, ${r(-drift, drift)}%)`);
  el.style.setProperty('--kb-to', `scale(${b}) translate(${r(-drift, drift)}%, ${r(-drift, drift)}%)`);
  el.style.setProperty('--kb-dur', `${ss.interval + ss.transitionDuration * 2}s`);
}

async function show(item) {
  clearTimeout(S.timer);
  const token = ++S.token;
  const ss = S.cfg.slideshow;
  const slide = document.createElement('div');
  slide.className = `slide t-${ss.transition}`;

  let fg;
  if (item.type === 'video') {
    fg = document.createElement('video');
    Object.assign(fg, { muted: true, playsInline: true, autoplay: true, preload: 'auto', src: item.url });
    await new Promise((res) => { fg.onloadeddata = res; fg.onerror = res; setTimeout(res, 8000); });
  } else {
    fg = new Image();
    fg.src = item.url;
    try { await fg.decode(); } catch {
      if (token === S.token) S.timer = setTimeout(() => next(), 500);
      return;
    }
  }
  if (token !== S.token) return;
  fg.className = 'fg';

  const w = fg.naturalWidth || fg.videoWidth, h = fg.naturalHeight || fg.videoHeight;
  const rawFocus = S.focus[item.name] ?? item.focus;
  const focus = ss.faceFocus === false ? (rawFocus?.fit ? { fit: rawFocus.fit } : null) : rawFocus;
  const mode = fitMode(ss, w, h, focus, item.type === 'image');
  slide.classList.add(mode);
  const origin = mode === 'cover' && item.type === 'image' ? placeFocus(fg, w, h, focus) : null;
  S.shown = { item, fg, w, h, mode, focusKey: JSON.stringify(rawFocus ?? null) };
  if (mode === 'contain' && ss.blurBackground && item.type === 'image') {
    const bg = new Image(); bg.src = item.url; bg.className = 'bg'; slide.append(bg);
  }
  slide.append(fg);
  if (ss.kenBurns && mode === 'cover' && item.type === 'image') { slide.classList.add('kb'); kenBurns(fg, ss, focus ? origin : null); }

  stage.append(slide);
  void slide.offsetWidth; // Reflow, damit die Transition greift
  slide.classList.add('visible');

  const old = S.current;
  S.current = slide;
  if (old) {
    old.classList.remove('visible');
    old.classList.add('leaving');
    setTimeout(() => { old.querySelector('video')?.pause(); old.remove(); }, ss.transitionDuration * 1000 + 200);
  }

  if (item.type === 'video') {
    fg.play().catch(() => {});
    fg.onended = () => token === S.token && next();
    const dur = Number.isFinite(fg.duration) && fg.duration > 0 ? fg.duration + 2 : ss.interval * 3;
    S.timer = setTimeout(() => next(), dur * 1000);
  } else {
    S.timer = setTimeout(() => next(), ss.interval * 1000);
  }

  const upcoming = S.order[(S.pos + 1) % S.order.length];
  if (upcoming?.type === 'image') { const p = new Image(); p.src = upcoming.url; }
}

// ------------------------------------------------------------------ Widgets
function renderWidgets() {
  for (const w of S.widgets) w.destroy?.();
  S.widgets = [];
  document.querySelectorAll('.zone').forEach((z) => (z.innerHTML = ''));
  let count = 0;
  for (const key of WIDGET_ORDER) {
    const c = S.cfg.widgets[key];
    if (!c?.enabled || !WIDGETS[key]) continue;
    const zone = document.querySelector(`.zone[data-pos="${c.position}"]`) || document.querySelector('.zone[data-pos="bottom-left"]');
    const el = document.createElement('div');
    el.className = `widget w-${key} size-${c.size || 'm'}`;
    zone.append(el);
    S.widgets.push(WIDGETS[key](el, c));
    count++;
  }
  document.body.classList.toggle('no-widgets', count === 0);
}

// ------------------------------------------------------------------ Nachtmodus
const toMin = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
function checkNight() {
  const n = S.cfg?.display?.nightMode;
  let on = false;
  if (n?.enabled) {
    const now = new Date(); const m = now.getHours() * 60 + now.getMinutes();
    const f = toMin(n.from), t = toMin(n.to);
    on = f < t ? m >= f && m < t : m >= f || m < t;
  }
  $('#night').style.opacity = on ? String(n.dim ?? 0.85) : '0';
  radioPlayer.setNight(on);
}
setInterval(checkNight, 30 * 1000);

// ------------------------------------------------------------------ Live-Verbindung
// Nach einem Update (neue Version auf dem Server) die Seite neu laden, damit neue Dateien greifen
let bootSha = null;
async function checkVersion() {
  try {
    const { sha } = await fetch('/healthz', { cache: 'no-store' }).then((r) => r.json());
    if (bootSha === null) bootSha = sha;
    else if (sha && sha !== bootSha) location.reload();
  } catch { /* Server startet gerade neu */ }
}

function handleEvent(event, data) {
  if (event === 'hello') { setStatus(null); load(); checkVersion(); }
  else if (event === 'update') load();
  else if (event === 'radio') radioPlayer.titleUpdate(data);
  else if (event === 'calendar') S.widgets.forEach((w) => w.key === 'calendar' && w.refresh?.());
  else if (event === 'command') {
    if (data.action === 'next') next(1);
    else if (data.action === 'prev') next(-1);
    else if (data.action === 'reload') location.reload();
  }
}

// Live-Verbindung: WebSocket (belegt keinen der 6 Verbindungsplätze, die der Browser pro Server hat –
// die braucht der Radiostream). Lässt ein Proxy keine WebSockets durch → Rückfall auf Server-Sent Events.
let wsFailures = 0;
function connect() {
  if (!('WebSocket' in window) || wsFailures >= 3) return connectSSE();
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`);
  let opened = false;
  ws.onopen = () => { opened = true; wsFailures = 0; };
  ws.onmessage = (e) => { try { const m = JSON.parse(e.data); handleEvent(m.event, m.data); } catch { /* */ } };
  ws.onclose = () => {
    if (!opened) wsFailures++;
    setStatus('Verbindung unterbrochen – versuche erneut …');
    setTimeout(connect, opened ? 2000 : 1000);
  };
}

function connectSSE() {
  console.warn('[anzeige] WebSocket nicht möglich – nutze Server-Sent Events');
  const es = new EventSource('/api/events');
  for (const ev of ['hello', 'update', 'radio', 'calendar', 'command']) {
    es.addEventListener(ev, (e) => { let d = {}; try { d = JSON.parse(e.data); } catch { /* */ } handleEvent(ev, d); });
  }
  es.onerror = () => setStatus('Verbindung unterbrochen – versuche erneut …');
}

function setStatus(msg) {
  const el = $('#status');
  if (isPreview) return;
  el.hidden = !msg; el.textContent = msg || '';
}

// ------------------------------------------------------------------ Bedienung
let cursorTimer;
addEventListener('mousemove', () => {
  document.body.classList.add('show-cursor');
  clearTimeout(cursorTimer);
  cursorTimer = setTimeout(() => document.body.classList.remove('show-cursor'), 2500);
});
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === ' ') next(1);
  if (e.key === 'ArrowLeft') next(-1);
  if (e.key === 'f') document.documentElement.requestFullscreen?.();
});
addEventListener('dblclick', () => {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
});

// Bildschirm wach halten (Chrome/Edge/Android)
async function wakeLock() {
  if (isPreview || !('wakeLock' in navigator)) return;
  try { await navigator.wakeLock.request('screen'); } catch { /* nicht erlaubt */ }
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && wakeLock());

// Fallback, falls SSE von einem Proxy blockiert wird
setInterval(load, 60 * 1000);

checkVersion();
load().then(connect);
wakeLock();
