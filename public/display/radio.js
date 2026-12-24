// Radio-Player der Anzeige. Ein einziges <audio>-Element für die ganze Seite – unabhängig davon,
// wie oft Widgets neu aufgebaut werden. Der Stream kommt über den FrameSPIRE-Server (/api/radio/stream).
const isPreview = new URLSearchParams(location.search).has('preview');

const audio = new Audio();
audio.preload = 'none';
// Kennung dieser Seite: der Server beendet beim nächsten Start ihre alte Verbindung sicher
const CLIENT_ID = Math.random().toString(36).slice(2, 12);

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

/** Alte Verbindung wirklich schließen (nur src ändern lässt manche Browser die Verbindung offen) */
function release() {
  audio.pause();
  if (audio.getAttribute('src')) { audio.removeAttribute('src'); audio.load(); }
}

function stop() {
  clearTimeout(P.retryTimer);
  release();
  P.src = null;
  setStatus('idle');
}

async function start() {
  clearTimeout(P.retryTimer);
  release();
  const src = `/api/radio/stream/${encodeURIComponent(P.cfg.current)}?c=${CLIENT_ID}&t=${Date.now()}`;
  P.src = src;
  P.startedAt = Date.now();
  P.lastTime = 0;
  P.lastProgress = Date.now();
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

// Wächter: Läuft die Wiedergabe wirklich? (Stream kann still hängen, ohne dass der Browser einen Fehler meldet)
setInterval(() => {
  if (!P.src || !shouldPlay() || P.status === 'blocked') return;
  if (audio.currentTime !== P.lastTime) {
    P.lastTime = audio.currentTime;
    P.lastProgress = Date.now();
    if (P.status !== 'playing' && !audio.paused) { P.retry = 0; setStatus('playing'); }
    return;
  }
  const limit = P.status === 'playing' ? 12000 : 20000; // hängt beim Spielen bzw. lädt zu lange
  if (Date.now() - P.lastProgress > limit) {
    console.warn('[radio] keine Wiedergabe – verbinde neu');
    P.lastProgress = Date.now();
    scheduleRetry();
  }
}, 3000);

// Nach Standby/Bildschirm aus: Stream sofort neu aufbauen statt alte Daten nachzuspielen
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && shouldPlay() && P.status !== 'playing') start();
});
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
