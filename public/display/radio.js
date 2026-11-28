// Radio-Player der Anzeige. Ein einziges <audio>-Element für die ganze Seite – unabhängig davon,
// wie oft Widgets neu aufgebaut werden. Der Stream kommt über den FrameSPIRE-Server (/api/radio/stream).
const isPreview = new URLSearchParams(location.search).has('preview');

const audio = new Audio();
audio.preload = 'none';

const P = {
  cfg: null,         // radio-Einstellungen vom Server (current, playing, volume, stations …)
  title: null,       // aktueller Songtitel
  status: 'idle',    // idle | loading | playing | error | blocked
  night: false,
  src: null,
  retry: 0,
  retryTimer: null,
  listeners: new Set(),
};

const emit = () => P.listeners.forEach((fn) => fn(state()));
const setStatus = (s) => { if (P.status !== s) { P.status = s; emit(); } };

export function state() {
  const st = P.cfg?.stations?.find((s) => s.id === P.cfg.current) || null;
  return { cfg: P.cfg, station: st, title: P.title, status: P.status, preview: isPreview, night: P.night };
}

export function subscribe(fn) { P.listeners.add(fn); fn(state()); return () => P.listeners.delete(fn); }

function shouldPlay() {
  const c = P.cfg;
  return !!(c && c.enabled && c.playing && c.current && !isPreview && !(P.night && c.stopAtNight));
}

function stop() {
  clearTimeout(P.retryTimer);
  audio.pause();
  if (P.src) { audio.removeAttribute('src'); audio.load(); } // Download beenden
  P.src = null;
  setStatus('idle');
}

async function start() {
  const src = `/api/radio/stream/${encodeURIComponent(P.cfg.current)}?t=${Date.now()}`;
  P.src = src;
  audio.src = src;
  audio.volume = Math.min(1, Math.max(0, P.cfg.volume ?? 0.6));
  setStatus('loading');
  try {
    await audio.play();
  } catch (e) {
    if (e.name === 'NotAllowedError') setStatus('blocked'); // Browser verlangt einen Tipp
    else if (e.name !== 'AbortError') scheduleRetry();
  }
}

function scheduleRetry() {
  if (!shouldPlay()) return;
  setStatus('error');
  clearTimeout(P.retryTimer);
  const delay = Math.min(30, 2 ** Math.min(P.retry++, 5)) * 1000; // 1, 2, 4 … 30 s
  P.retryTimer = setTimeout(() => shouldPlay() && start(), delay);
}

audio.addEventListener('playing', () => { P.retry = 0; setStatus('playing'); });
audio.addEventListener('waiting', () => P.status === 'playing' && setStatus('loading'));
audio.addEventListener('error', () => P.src && scheduleRetry());
audio.addEventListener('ended', () => P.src && scheduleRetry()); // Stream abgerissen

/** Neue Einstellungen vom Server übernehmen. */
export function sync(cfg) {
  const prev = P.cfg;
  P.cfg = cfg;
  const stationChanged = prev?.current !== cfg?.current;
  if (stationChanged) P.title = cfg?.title ?? null;   // anderer Sender: alten Titel verwerfen
  else if (cfg?.title) P.title = cfg.title;
  audio.volume = Math.min(1, Math.max(0, cfg?.volume ?? 0.6));
  if (!shouldPlay()) { if (P.src || P.status !== 'idle') stop(); emit(); return; }
  if (!P.src || stationChanged) start();
  emit();
}

export function setNight(on) {
  if (P.night === on) return;
  P.night = on;
  if (P.cfg) sync(P.cfg);
}

/** Songtitel kam per Live-Verbindung. */
export function titleUpdate({ id, title }) {
  if (P.cfg && id === P.cfg.current) { P.title = title; emit(); }
}

/** Antippen bei blockierter Wiedergabe: jetzt mit Nutzer-Geste starten. */
export function unlock() {
  if (P.status === 'blocked' && shouldPlay()) start();
}

/** Befehl an den Server – gilt für alle Anzeigen. */
export async function control(action, extra = {}) {
  if (action === 'volume') audio.volume = extra.volume; // sofort hörbar
  if (P.status === 'blocked' && (action === 'play' || action === 'toggle')) start();
  try {
    const r = await fetch('/api/radio/control', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }),
    });
    if (r.ok) { const d = await r.json(); sync({ ...P.cfg, ...d }); }
  } catch { /* Verbindung kommt wieder */ }
}
