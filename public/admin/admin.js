// FrameSPIRE Verwaltung – Vanilla JS, keine Build-Tools nötig.
const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
const main = view;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const uid = () => Math.random().toString(36).slice(2, 10);
const fmtBytes = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

const DAYS = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']];
const DAY_NAMES = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const POS_LABEL = { 'top-left': 'oben links', 'top-center': 'oben mittig', 'top-right': 'oben rechts', 'middle-left': 'Mitte links', 'middle-center': 'Mitte', 'middle-right': 'Mitte rechts', 'bottom-left': 'unten links', 'bottom-center': 'unten mittig', 'bottom-right': 'unten rechts' };
const SIZES = [['s', 'Klein'], ['m', 'Mittel'], ['l', 'Groß'], ['xl', 'Sehr groß']];
const PALETTE = ['#6aa7ff', '#f5b74d', '#3ccf8e', '#c58bff', '#ff8a7a', '#52d6e0', '#ffd36a', '#9fb4ff', '#ff9fd0', '#a3e36b'];

let cfg = null;
let folders = [];
let timers = [];
let storageDraft = null;
let currentMedia = { folder: null, list: [] };
const readOnly = () => cfg.storage.mode !== 'local' && cfg.storage.readOnly;

// ------------------------------------------------------------------ API & Hilfen
async function api(method, url, body) {
  const r = await fetch('/api/admin' + url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (r.status === 401) { toLogin(); throw new Error('Sitzung abgelaufen – bitte neu anmelden'); }
  if (!r.ok) throw new Error(data?.error || `${r.status} ${r.statusText}`);
  return data;
}

function toLogin() {
  location.href = `/login/?next=${encodeURIComponent('/admin/' + location.hash)}`;
}

function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), type === 'error' ? 6000 : 2200);
}

const getPath = (obj, p) => p.split('.').reduce((o, k) => o?.[k], obj);
const setPath = (obj, p, val) => {
  const ks = p.split('.'); const last = ks.pop();
  ks.reduce((o, k) => o[k], obj)[last] = val;
};

function folderColor(name) {
  if (!name) return null;
  let i = folders.findIndex((f) => f.name === name);
  if (i < 0) i = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  return PALETTE[Math.abs(i) % PALETTE.length];
}

// ------------------------------------------------------------------ Formular-Bausteine (data-bind = Pfad in cfg)
const v = (p) => esc(getPath(cfg, p) ?? '');
const chk = (p) => (getPath(cfg, p) ? 'checked' : '');
const sw = (p, label, rerender = false) => `<label class="switch"><input type="checkbox" data-bind="${p}" ${rerender ? 'data-rerender' : ''} ${chk(p)}> ${label}</label>`;
const sel = (p, opts, extra = '') => `<select data-bind="${p}" ${extra}>${opts.map(([val, lab]) => `<option value="${esc(val)}" ${String(getPath(cfg, p)) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
const num = (p, attrs = '') => `<input type="number" data-bind="${p}" value="${v(p)}" ${attrs}>`;
const txt = (p, attrs = '') => `<input type="text" data-bind="${p}" value="${v(p)}" ${attrs}>`;
const time = (p) => `<input type="time" data-bind="${p}" value="${v(p)}">`;
const date = (p) => `<input type="date" data-bind="${p}" value="${v(p)}">`;
const range = (p, min, max, step, fmt = (x) => x) => `<div class="row" style="flex-wrap:nowrap"><input type="range" data-bind="${p}" min="${min}" max="${max}" step="${step}" value="${v(p)}" data-fmt="${esc(fmt.name || '')}"><span class="out small" style="min-width:42px">${fmt(getPath(cfg, p))}</span></div>`;
const field = (label, input, hint = '') => `<label class="field">${label}${input}${hint ? `<span class="small muted">${hint}</span>` : ''}</label>`;
const md2de = (s) => (s ? s.split('-').reverse().join('.') : '');
const mdInput = (p, placeholder) => `<input type="text" class="md" data-md="${p}" value="${md2de(getPath(cfg, p))}" placeholder="${placeholder}">`;
const posPicker = (p) => `<div class="pos-picker">${POSITIONS.map((pos) => `<button type="button" title="${POS_LABEL[pos]}" class="${getPath(cfg, p) === pos ? 'on' : ''}" data-action="set-pos" data-path="${p}" data-pos="${pos}"></button>`).join('')}</div>`;
const folderOptions = (current, withEmpty) => {
  const opts = folders.map((f) => [f.name, f.name]);
  if (current && !folders.some((f) => f.name === current)) opts.unshift([current, `⚠ ${current} (fehlt)`]);
  if (withEmpty) opts.unshift(['', withEmpty]);
  return opts;
};

// ------------------------------------------------------------------ Speichern (automatisch, entprellt)
const pending = new Set();
let saveTimer;
function scheduleSave(section) {
  pending.add(section);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 500);
}
async function flush() {
  if (!pending.size) return;
  const body = {};
  for (const s of pending) body[s] = cfg[s];
  pending.clear();
  if (body.widgets?.radio) { // Wiedergabe-Zustand gehört der Fernbedienung, nicht dem Formular
    const { current, playing, volume, ...radio } = body.widgets.radio;
    body.widgets = { ...body.widgets, radio };
  }
  try {
    await api('PATCH', '/config', body);
    toast('Gespeichert');
    if (body.schedule && $('#timeline')) refreshTimeline();
  } catch (e) { toast(e.message, 'error'); }
}

// ------------------------------------------------------------------ Router
const routes = { uebersicht: renderOverview, ordner: renderFolders, speicher: renderStorage, zeitplan: renderSchedule, widgets: renderWidgets, radio: renderRadio, anzeige: renderDisplay, zugang: renderSecurity, system: renderSystem };

async function route() {
  timers.forEach(clearInterval); timers = [];
  const [, page = 'uebersicht', ...rest] = location.hash.split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (routes[page] ? page : 'uebersicht')));
  try { await (routes[page] || renderOverview)(...rest.map(decodeURIComponent)); }
  catch (e) { view.innerHTML = `<div class="card err">Fehler: ${esc(e.message)}</div>`; }
}

async function rerender() {
  const top = main.scrollTop;
  await route();
  main.scrollTop = top;
}

// ------------------------------------------------------------------ Übersicht
const REASON = { override: 'Manuell festgelegt', rule: 'Durch eine Zeitplan-Regel', default: 'Standardordner', fallback: 'Erster verfügbarer Ordner' };

async function renderOverview() {
  const [st, prev] = await Promise.all([api('GET', '/status'), api('GET', '/schedule/preview')]);
  folders = st.folders;
  const active = folders.find((f) => f.name === st.active.folder);
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Übersicht</h1><p>Was gerade auf deinem Rahmen läuft.</p></div>
      <span class="badge ${st.displays ? 'live' : 'warn'}" id="st-displays">${st.displays} Anzeige${st.displays === 1 ? '' : 'n'} verbunden</span>
    </div>
    <div class="overview">
      <div class="card">
        <div class="preview-wrap" id="pv"><iframe src="/?preview=1" title="Vorschau" loading="lazy"></iframe></div>
        <div class="row" style="margin-top:14px">
          <button class="btn" data-action="cmd" data-cmd="prev">◀ Zurück</button>
          <button class="btn" data-action="cmd" data-cmd="next">Weiter ▶</button>
          <span class="spacer"></span>
          <button class="btn ghost" data-action="cmd" data-cmd="reload">↻ Alle Anzeigen neu laden</button>
        </div>
      </div>
      <div class="card stack">
        <div>
          <h3>Aktiver Ordner</h3>
          <div class="status-big" id="st-folder">${esc(st.active.folder ?? '–')}</div>
          <div class="muted" id="st-reason">${REASON[st.active.reason] || ''}${st.active.rule ? ` · ${st.active.rule.from || '00:00'}–${st.active.rule.to || '00:00'}` : ''}</div>
        </div>
        ${field('Ordner festlegen', `<select data-action="override">${folderOptions(cfg.schedule.override, 'Automatisch (Zeitplan)').map(([val, lab]) => `<option value="${esc(val)}" ${(cfg.schedule.override || '') === val ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`,
          cfg.schedule.override ? '⚠ Der Zeitplan ist pausiert, solange ein Ordner fest eingestellt ist.' : 'Der Zeitplan entscheidet automatisch.')}
        <dl class="kv">
          <dt>Inhalt</dt><dd>${active ? `${active.images} ${active.images === 1 ? 'Bild' : 'Bilder'} · ${active.videos} ${active.videos === 1 ? 'Video' : 'Videos'}` : '–'}</dd>
          <dt>Speicherort</dt><dd>${st.storage.ok ? esc(st.storage.label) : `<span class="err">${esc(st.storage.label)} – ${esc(st.storage.error)}</span>`}</dd>
          <dt>Ordner gesamt</dt><dd>${folders.length}</dd>
          <dt>Regeln</dt><dd>${cfg.schedule.rules.filter((r) => r.enabled !== false).length} aktiv</dd>
          <dt>Serverzeit</dt><dd>${new Date(st.serverTime).toLocaleString('de-DE')} (${esc(st.tz)})</dd>
          <dt>Angemeldet als</dt><dd>${esc(st.user)} · <a href="#/zugang">Zugang verwalten</a></dd>
        </dl>
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="row between"><h2>Diese Woche</h2><a href="#/zeitplan" class="btn sm ghost">Zeitplan bearbeiten</a></div>
      <div id="timeline">${timelineHTML(prev)}</div>
    </div>`;

  const pv = $('#pv');
  const fit = () => { const f = pv.querySelector('iframe'); if (f) f.style.transform = `scale(${pv.clientWidth / 1920})`; };
  new ResizeObserver(fit).observe(pv);
  fit();

  timers.push(setInterval(async () => {
    try {
      const s = await api('GET', '/status');
      $('#st-folder').textContent = s.active.folder ?? '–';
      $('#st-reason').textContent = REASON[s.active.reason] || '';
      const b = $('#st-displays');
      b.textContent = `${s.displays} Anzeige${s.displays === 1 ? '' : 'n'} verbunden`;
      b.className = `badge ${s.displays ? 'live' : 'warn'}`;
    } catch { /* ignorieren */ }
  }, 10000));
}

function timelineHTML(prev) {
  const today = ymd(new Date());
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const used = new Set();
  const rows = prev.days.map((d) => {
    const segs = d.segments.map((s) => {
      const w = ((s.to - s.from) / 1440) * 100;
      if (s.folder) used.add(s.folder);
      const label = w > 7 ? esc(s.folder ?? '') : '';
      return s.folder
        ? `<div class="seg" style="width:${w}%;background:${folderColor(s.folder)}" title="${esc(s.folder)} · ${hm(s.from)}–${hm(s.to)}">${label}</div>`
        : `<div class="seg none" style="width:${w}%" title="Kein Ordner">${w > 7 ? 'leer' : ''}</div>`;
    }).join('');
    const isToday = d.date === today;
    return `<div class="tl-day ${isToday ? 'today' : ''}">${DAY_NAMES[d.weekday]}</div>
      <div class="tl-bar">${segs}${isToday ? `<div class="now" style="left:${(nowMin / 1440) * 100}%"></div>` : ''}</div>`;
  }).join('');
  return `<div class="timeline">${rows}<div class="ticks"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div></div>
    <div class="legend">${[...used].map((f) => `<span><i style="background:${folderColor(f)}"></i>${esc(f)}</span>`).join('')}</div>`;
}

async function refreshTimeline() {
  try { const prev = await api('GET', '/schedule/preview'); const t = $('#timeline'); if (t) t.innerHTML = timelineHTML(prev); } catch { /* egal */ }
}

// ------------------------------------------------------------------ Ordner
async function renderFolders(name) {
  if (name) return renderFolder(name);
  const st = await api('GET', '/status');
  folders = st.folders;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Ordner &amp; Bilder</h1><p>Jeder Ordner ist eine eigene Diashow. Im Zeitplan legst du fest, wann welcher läuft.</p>
        <p class="small"><a href="#/speicher"><span class="badge ${st.storage.ok ? '' : 'bad'}">⛁ ${esc(st.storage.label)}${readOnly() ? ' · nur lesen' : ''}</span></a></p></div>
      ${readOnly() ? '' : `<form class="row" data-form="new-folder">
        <input type="text" name="name" placeholder="Neuer Ordner, z. B. Urlaub 2026" required style="width:260px">
        <button class="btn primary">+ Ordner anlegen</button>
      </form>`}
    </div>
    ${st.storage.ok ? '' : `<div class="card test-result bad" style="margin-bottom:16px">Speicher nicht erreichbar: ${esc(st.storage.error)} – <a href="#/speicher">Speicherort prüfen</a></div>`}
    ${st.storage.ok && !folders.length ? '<div class="empty-state" style="margin-bottom:16px">Keine Ordner gefunden. Jeder Unterordner im Speicher wird hier zu einem eigenen Ordner.</div>' : ''}
    <div class="folder-grid">
      ${folders.map((f) => `
        <a class="folder" href="#/ordner/${enc(f.name)}">
          <div class="cover" style="${f.cover ? `background-image:url('${f.cover}')` : ''}">
            ${f.cover ? '' : '▤'}
            ${st.active.folder === f.name ? '<span class="badge live">läuft gerade</span>' : ''}
          </div>
          <div class="meta">
            <div class="row between"><span class="name">${esc(f.name)}</span><i style="width:10px;height:10px;border-radius:3px;background:${folderColor(f.name)}"></i></div>
            <div class="muted small">${f.images} ${f.images === 1 ? 'Bild' : 'Bilder'}${f.videos ? ` · ${f.videos} ${f.videos === 1 ? 'Video' : 'Videos'}` : ''}${f.bytes ? ` · ${fmtBytes(f.bytes)}` : ''}</div>
          </div>
        </a>`).join('')}
    </div>
    <p class="muted small" style="margin-top:20px">Tipp: Bilder lassen sich auch direkt in den Speicher kopieren (jeder Unterordner = ein Ordner) – sie erscheinen nach spätestens einer Minute.</p>`;
}

async function renderFolder(name) {
  const media = await api('GET', `/folders/${enc(name)}/media`);
  currentMedia = { folder: name, list: media };
  if (!folders.length) folders = await api('GET', '/folders');
  const isOverride = cfg.schedule.override === name;
  view.innerHTML = `
    <div class="page-head">
      <div>
        <a href="#/ordner" class="small">← Alle Ordner</a>
        <h1 style="margin-top:6px">${esc(name)}</h1>
        <p>${media.filter((m) => m.type === 'image').length} Bilder · ${media.filter((m) => m.type === 'video').length} Videos</p>
      </div>
      <div class="row">
        ${isOverride
          ? '<button class="btn" data-action="resume-auto">▶ Zeitplan fortsetzen</button>'
          : `<button class="btn primary" data-action="show-folder" data-name="${esc(name)}">Jetzt anzeigen</button>`}
        ${readOnly() ? '' : `<button class="btn danger" data-action="delete-folder" data-name="${esc(name)}">Löschen</button>`}
      </div>
    </div>
    ${readOnly() ? `<div class="card muted small">⛁ Der Speicher ist auf „nur lesen“ gestellt – Bilder werden direkt auf der Freigabe verwaltet. <a href="#/speicher">Ändern</a></div>` : `
    <div class="card">
      <form class="row" data-form="rename-folder" data-name="${esc(name)}">
        <input type="text" name="name" value="${esc(name)}" style="max-width:320px">
        <button class="btn">Umbenennen</button>
        <span class="muted small">Zeitplan-Regeln werden automatisch angepasst.</span>
      </form>
    </div>`}
    <div class="card">
      ${readOnly() ? '' : `<div class="dropzone" id="drop">
        <div style="font-size:26px">⇪</div>
        <strong>Bilder oder Videos hierher ziehen</strong> oder klicken zum Auswählen<br>
        <span class="small">JPG, PNG, WebP, GIF, AVIF, MP4, WebM</span>
        <input type="file" id="file" multiple accept="image/*,video/mp4,video/webm" hidden>
      </div>
      <div class="progress" id="progress" hidden><div></div></div>`}
      <div class="media-grid">
        ${media.slice(0, 500).map((m, i) => `
          <div class="media" ${m.type === 'image' ? `data-action="focus-edit" data-i="${i}" title="Bildausschnitt festlegen"` : ''}>
            ${m.type === 'video' ? `<video src="${m.url}#t=1" preload="metadata" muted></video><span class="vid">▶ Video</span>` : `<img src="${m.thumb}?w=320" loading="lazy" alt="">${focusBadge(m.focus)}`}
            <div class="cap">${esc(m.name)} · ${fmtBytes(m.size)}</div>
            ${readOnly() ? '' : `<button class="del" title="Löschen" data-action="del-media" data-name="${esc(name)}" data-file="${esc(m.name)}">✕</button>`}
          </div>`).join('')}
      </div>
      ${media.length > 500 ? `<p class="muted small" style="margin-top:12px">Zeige 500 von ${media.length} Dateien.</p>` : ''}
      ${media.length ? '' : '<p class="muted" style="margin-top:14px;text-align:center">Dieser Ordner ist noch leer.</p>'}
    </div>`;

  const drop = $('#drop');
  if (!drop) return;
  const input = $('#file');
  drop.onclick = () => input.click();
  input.onchange = () => input.files.length && uploadFiles(name, input.files);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files.length) uploadFiles(name, e.dataTransfer.files); };
}

function focusBadge(f) {
  if (!f) return '';
  if (f.fit === 'full') return '<span class="fc">⛶ ganz</span>';
  if (f.fit === 'fill') return `<span class="fc">▣ füllen${f.manual ? ' · 📍' : ''}</span>`;
  if (f.manual) return '<span class="fc">📍 manuell</span>';
  if (f.faces) return `<span class="fc">☺ ${f.faces}</span>`;
  return '';
}

// ------------------------------------------------------------------ Fokus-Editor
const fe = { i: 0, aspect: 16 / 9 };
const feEl = (id) => document.getElementById(id);

function openFocus(i) {
  fe.i = i;
  const m = currentMedia.list[i];
  if (!m) return;
  feEl('focus-modal').hidden = false;
  feEl('fe-title').textContent = m.name;
  const pic = feEl('fe-pic');
  pic.onload = drawFocus;
  pic.src = m.thumb + '?w=1200';
  drawFocus();
}

function drawFocus() {
  const m = currentMedia.list[fe.i];
  const pic = feEl('fe-pic');
  const box = feEl('fe-img');
  box.querySelectorAll('.fe-face').forEach((n) => n.remove());
  if (!m || !pic.naturalWidth) return;
  const f = m.focus || {};
  const fx = f.x ?? 0.5, fy = f.y ?? (pic.naturalHeight > pic.naturalWidth ? 0.38 : 0.5);
  for (const r of f.rects || []) {
    const d = document.createElement('div');
    d.className = 'fe-face';
    Object.assign(d.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
    box.append(d);
  }
  // Darstellung: so, wie die Anzeige es entscheiden würde
  const fit = f.fit || 'auto';
  document.querySelectorAll('#fe-fit button').forEach((b) => b.classList.toggle('on', b.dataset.fit === fit));
  const a = pic.naturalWidth / pic.naturalHeight;
  const ss = cfg.slideshow;
  const similar = Math.abs(Math.log(a / fe.aspect)) < 0.28;
  let full = fit === 'full' || (fit === 'auto' && (ss.fit === 'contain' || (ss.fit !== 'cover' && !similar && ss.portraitFill === false)));
  if (fit === 'auto' && !full && ss.fit === 'smart' && !similar && f.box && !f.manual) {
    const vx = a > fe.aspect ? fe.aspect / a : 1, vy = a > fe.aspect ? 1 : a / fe.aspect;
    if (f.box.h > vy * 1.02 || f.box.w > vx * 1.02) full = true; // Gesichter passen nicht → ganz
  }
  box.classList.toggle('full', full);
  feEl('fe-fit-hint').textContent = fit === 'full' ? 'Wird immer komplett gezeigt – mit unscharfem Rand, wenn das Format nicht passt.'
    : fit === 'fill' ? 'Füllt immer den ganzen Bildschirm – der Rahmen zeigt den Ausschnitt.'
    : full ? 'Nach den allgemeinen Einstellungen: wird ganz gezeigt.' : 'Nach den allgemeinen Einstellungen: füllt den Bildschirm.';
  const cw = a > fe.aspect ? fe.aspect / a : 1;
  const ch = a > fe.aspect ? 1 : a / fe.aspect;
  const left = Math.min(1 - cw, Math.max(0, fx - cw / 2));
  const top = Math.min(1 - ch, Math.max(0, fy - ch / 2));
  Object.assign(feEl('fe-crop').style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${cw * 100}%`, height: `${ch * 100}%` });
  Object.assign(feEl('fe-dot').style, { left: `${fx * 100}%`, top: `${fy * 100}%` });
  feEl('fe-info').innerHTML = f.manual
    ? '📍 <strong>Manuell gesetzt</strong>'
    : f.faces ? `☺ <strong>${f.faces} Gesicht${f.faces === 1 ? '' : 'er'} erkannt</strong> – Ausschnitt automatisch`
    : f.error ? 'Analyse nicht möglich – Bildmitte'
    : m.focus ? 'Kein Gesicht erkannt – Ausschnitt nach Bildinhalt'
    : '⏳ Wird noch analysiert …';
  feEl('fe-reset').disabled = !f.manual;
  feEl('fe-reset').textContent = 'Mittelpunkt automatisch (Gesichter)';
  feEl('fe-prev').disabled = !currentMedia.list.slice(0, fe.i).some((x) => x.type === 'image');
  feEl('fe-next').disabled = !currentMedia.list.slice(fe.i + 1).some((x) => x.type === 'image');
}

async function saveFocus(body) {
  const m = currentMedia.list[fe.i];
  try {
    const r = await api('POST', '/focus', { folder: currentMedia.folder, name: m.name, ...body });
    m.focus = r.focus;
    drawFocus();
    const tile = document.querySelector(`.media[data-i="${fe.i}"]`);
    if (tile) { tile.querySelector('.fc')?.remove(); tile.insertAdjacentHTML('beforeend', focusBadge(m.focus)); }
    toast(body.fit ? { auto: 'Darstellung: wie eingestellt', fill: 'Darstellung: Bildschirm füllen', full: 'Darstellung: ganzes Bild' }[body.fit]
      : body.reset ? 'Automatischer Ausschnitt' : 'Bildausschnitt gespeichert');
  } catch (e) { toast(e.message, 'error'); }
}

feEl('fe-img').addEventListener('click', (e) => {
  if (feEl('fe-img').classList.contains('full')) return; // ganzes Bild: kein Ausschnitt
  const r = feEl('fe-pic').getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  const m = currentMedia.list[fe.i];
  m.focus = { ...(m.focus || {}), x, y, manual: true };
  drawFocus();
  saveFocus({ x, y });
});
feEl('fe-reset').onclick = () => saveFocus({ reset: true });
feEl('fe-fit').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-fit]');
  if (!b) return;
  const m = currentMedia.list[fe.i];
  m.focus = { ...(m.focus || {}), fit: b.dataset.fit === 'auto' ? undefined : b.dataset.fit };
  drawFocus();
  saveFocus({ fit: b.dataset.fit });
});
feEl('fe-close').onclick = () => { feEl('focus-modal').hidden = true; };
feEl('focus-modal').addEventListener('click', (e) => { if (e.target.id === 'focus-modal') feEl('focus-modal').hidden = true; });
feEl('fe-aspect').onchange = (e) => { fe.aspect = Number(e.target.value); drawFocus(); };
const stepFocus = (dir) => {
  for (let i = fe.i + dir; i >= 0 && i < currentMedia.list.length; i += dir) if (currentMedia.list[i].type === 'image') return openFocus(i);
};
feEl('fe-prev').onclick = () => stepFocus(-1);
feEl('fe-next').onclick = () => stepFocus(1);
addEventListener('keydown', (e) => {
  if (feEl('focus-modal').hidden) return;
  if (e.key === 'Escape') feEl('focus-modal').hidden = true;
  if (e.key === 'ArrowRight') stepFocus(1);
  if (e.key === 'ArrowLeft') stepFocus(-1);
});

async function uploadFiles(name, fileList) {
  const files = [...fileList];
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  const bar = $('#progress > div');
  $('#progress').hidden = false;
  let done = 0, uploaded = 0;
  const rejected = [];
  try {
    for (let i = 0; i < files.length; i += 8) {
      const batch = files.slice(i, i + 8);
      const fd = new FormData();
      batch.forEach((f) => fd.append('files', f, f.name));
      const res = await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('POST', `/api/admin/folders/${enc(name)}/upload`);
        x.upload.onprogress = (e) => { bar.style.width = `${((done + e.loaded) / total) * 100}%`; };
        x.onload = () => {
          if (x.status === 401) return toLogin();
          let d = null; try { d = JSON.parse(x.responseText); } catch { /* */ }
          x.status < 300 ? resolve(d) : reject(new Error(d?.error || x.statusText));
        };
        x.onerror = () => reject(new Error('Netzwerkfehler beim Hochladen'));
        x.send(fd);
      });
      done += batch.reduce((s, f) => s + f.size, 0);
      uploaded += res.uploaded.length;
      rejected.push(...res.rejected);
    }
    toast(`${uploaded} Datei${uploaded === 1 ? '' : 'en'} hochgeladen`);
  } catch (e) { toast(e.message, 'error'); }
  if (rejected.length) toast(`Übersprungen (Format nicht unterstützt): ${rejected.join(', ')}`, 'error');
  renderFolder(name);
}

// ------------------------------------------------------------------ Speicherort
const MODES = [
  ['local', '💾', 'Lokal', 'Im Datenverzeichnis des Containers (<code>data/media</code>). Hochladen über die Weboberfläche.'],
  ['smb', '🖧', 'Netzwerk (SMB)', 'Samba-/Windows-Freigabe, z. B. Synology, QNAP, TrueNAS, Fritz!Box. Der Container bindet sie selbst ein.'],
  ['path', '📁', 'Eigener Pfad', 'Ordner, den Docker bzw. der Host bereits eingebunden hat, z. B. <code>/mnt/network</code>.'],
];
let storageStatusCache = null;

async function renderStorage() {
  const res = await api('GET', '/storage');
  storageDraft = structuredClone(res.config);
  storageStatusCache = res.status;
  storageStatusCache.isRoot = res.root;
  drawStorage();
}

function drawStorage(testHTML = '') {
  const d = storageDraft;
  const st = storageStatusCache;
  const sb = (p, attrs = '') => `<input type="text" data-sbind="${p}" value="${esc(getPath(d, p) ?? '')}" ${attrs}>`;
  const ssw = (p, label) => `<label class="switch"><input type="checkbox" data-sbind="${p}" ${getPath(d, p) ? 'checked' : ''}> ${label}</label>`;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Speicherort</h1><p>Wo liegen die Bilder? Jeder Unterordner wird in FrameSPIRE zu einem eigenen Ordner.</p></div>
      <span class="badge ${st.ok ? 'live' : 'bad'}">${st.ok ? 'Verbunden' : 'Fehler'}</span>
    </div>
    <div class="card">
      <div class="row between">
        <div><h3>Aktuell</h3><div style="font-weight:600">${esc(st.label)}</div>
        ${st.ok ? `<div class="muted small">Pfad im Container: <code>${esc(st.root || '')}</code></div>` : `<div class="err">${esc(st.error)}</div>`}</div>
      </div>
    </div>

    <h2 style="margin:22px 0 12px">Speicherort wählen</h2>
    <div class="mode-grid">
      ${MODES.map(([m, ico, title, desc]) => `
        <button type="button" class="mode ${d.mode === m ? 'on' : ''}" data-action="storage-mode" data-mode="${m}">
          <div class="m-ico">${ico}</div>
          <div class="m-title">${title} ${st.mode === m ? '<span class="badge">aktiv</span>' : ''}</div>
          <div class="m-desc">${desc}</div>
        </button>`).join('')}
    </div>

    <div class="card" style="margin-top:16px">
      ${d.mode === 'smb' ? `
        <h2>SMB-Freigabe</h2>
        <div class="fields">
          ${field('Server (IP oder Hostname)', sb('smb.host', 'placeholder="192.168.1.10"'))}
          ${field('Freigabe', sb('smb.share', 'placeholder="Fotos"'))}
          ${field('Unterordner (optional)', sb('smb.path', 'placeholder="FrameSPIRE"'), 'leer = ganze Freigabe')}
          ${field('Benutzername', sb('smb.username', 'autocomplete="off" placeholder="leer = Gast"'))}
          ${field('Passwort', `<input type="password" data-spass autocomplete="new-password" placeholder="${d.smb.passwordSet ? '•••••••• (unverändert)' : ''}">`,
            d.smb.passwordSet ? '<a href="#" data-action="clear-pass">Gespeichertes Passwort entfernen</a>' : '')}
          ${field('Domäne / Arbeitsgruppe', sb('smb.domain', 'placeholder="optional"'))}
          ${field('SMB-Version', `<select data-sbind="smb.version">${['3.1.1', '3.0', '2.1', '2.0', '1.0'].map((v) => `<option ${d.smb.version === v ? 'selected' : ''}>${v}</option>`).join('')}</select>`, '3.0 passt fast immer')}
        </div>
        <p class="muted small" style="margin-top:12px">Beispiel Synology: Server <code>192.168.1.10</code>, Freigabe <code>photo</code>, Unterordner <code>FrameSPIRE</code>. Tipp: einen eigenen NAS-Benutzer nur mit Leserechten anlegen.</p>
        ${st.isRoot === false ? '<p class="err">Hinweis: Der Server läuft nicht als root – SMB-Einbindung ist so nicht möglich.</p>' : ''}
      ` : ''}
      ${d.mode === 'path' ? `
        <h2>Eigener Pfad</h2>
        <div class="fields" style="max-width:520px">${field('Pfad im Container', sb('path', 'placeholder="/mnt/network"'), 'In docker-compose.yml als Volume einbinden, z. B. <code>/mnt/nas/Fotos:/mnt/network:ro</code>')}</div>
      ` : ''}
      ${d.mode === 'local' ? `
        <h2>Lokal</h2>
        <p class="muted">Die Bilder liegen im Docker-Volume unter <code>data/media/&lt;Ordner&gt;/</code>. Upload, Umbenennen und Löschen laufen über diese Oberfläche.</p>
      ` : ''}
      <div class="stack" style="margin-top:16px">
        ${d.mode !== 'local' ? ssw('readOnly', 'Nur lesen – FrameSPIRE lädt nichts hoch und löscht nichts (Bilder werden direkt am NAS verwaltet)') : ''}
        ${ssw('recursive', 'Unterordner einbeziehen – z. B. Ordner „Urlaub“ zeigt auch „Urlaub/2024“, „Urlaub/2025“ …')}
      </div>
      <hr>
      <div class="row">
        <button class="btn" data-action="storage-test">Verbindung testen</button>
        <button class="btn primary" data-action="storage-save">Übernehmen</button>
        <span class="muted small">Ordnernamen im Zeitplan bleiben erhalten – gleich benannte Ordner im neuen Speicher werden automatisch verwendet.</span>
      </div>
      <div id="storage-test">${testHTML}</div>
    </div>`;
}

function storagePayload() {
  const pass = $('[data-spass]')?.value;
  const body = structuredClone(storageDraft);
  delete body.smb.passwordSet;
  body.smb.password = pass || '';
  body.smb.clearPassword = !!storageDraft.smb.clearPassword;
  return body;
}

// ------------------------------------------------------------------ Zugang & Sicherheit
async function renderSecurity() {
  const s = await api('GET', '/security');
  const httpsNote = s.https
    ? '<div class="note ok">🔒 Verbindung ist verschlüsselt (HTTPS). Anmelde-Cookies werden nur über HTTPS gesendet.</div>'
    : `<div class="note warn">⚠ Diese Verbindung ist <strong>nicht</strong> verschlüsselt. Für den Zugriff aus dem Internet FrameSPIRE nur hinter einem Reverse-Proxy mit HTTPS betreiben (z. B. Nginx Proxy Manager, Traefik, Caddy). Wird HTTPS am Proxy nicht erkannt, <code>TRUST_PROXY</code> prüfen (aktuell: <code>${esc(s.trustProxy)}</code>).</div>`;
  view.innerHTML = `
    <div class="page-head"><div><h1>Zugang &amp; Sicherheit</h1><p>Wer darf verwalten, wer darf die Bilder sehen?</p></div></div>
    ${httpsNote}
    <div class="cols-2" style="margin-top:16px">
      <div class="cards">
        <div class="card">
          <h2>Konto</h2>
          <p>Angemeldet als <strong>${esc(s.username)}</strong></p>
          ${s.passwordFromEnv
            ? '<p class="muted small">Das Passwort wird über die Umgebungsvariable <code>ADMIN_PASSWORD</code> festgelegt. Zum Ändern die Variable anpassen und den Container neu starten.</p>'
            : `<form class="stack" data-form="password" autocomplete="off">
                ${field('Aktuelles Passwort', '<input type="password" name="current" autocomplete="current-password" required>')}
                ${field('Neues Passwort', '<input type="password" name="next" autocomplete="new-password" minlength="10" required>', 'mindestens 10 Zeichen')}
                ${field('Neues Passwort wiederholen', '<input type="password" name="next2" autocomplete="new-password" required>')}
                <div><button class="btn primary">Passwort ändern</button></div>
                <p class="muted small" style="margin:0">Danach werden alle anderen angemeldeten Browser abgemeldet.</p>
              </form>`}
          <hr>
          <div class="row between">
            <span class="muted small">Auf fremden Geräten angemeldet geblieben?</span>
            <button class="btn sm" data-action="logout-all">Alle anderen Sitzungen abmelden</button>
          </div>
        </div>
      </div>
      <div class="cards">
        <div class="card">
          <h2>Zugriff auf die Anzeige</h2>
          <div class="mode-grid" style="grid-template-columns:1fr 1fr">
            <button type="button" class="mode ${s.displayAccess === 'protected' ? 'on' : ''}" data-action="display-access" data-mode="protected">
              <div class="m-ico">🔒</div><div class="m-title">Geschützt <span class="badge">empfohlen</span></div>
              <div class="m-desc">Nur mit Anmeldung oder über den Geräte-Link. Pflicht, wenn FrameSPIRE aus dem Internet erreichbar ist.</div>
            </button>
            <button type="button" class="mode ${s.displayAccess === 'open' ? 'on' : ''}" data-action="display-access" data-mode="open">
              <div class="m-ico">🔓</div><div class="m-title">Offen</div>
              <div class="m-desc">Jeder, der die Adresse kennt, sieht Bilder und Termine. Nur im reinen Heimnetz sinnvoll.</div>
            </button>
          </div>
        </div>
        <div class="card">
          <h2>Geräte-Link für Bilderrahmen</h2>
          <p class="muted small">Diesen Link einmal auf dem Tablet/Raspberry Pi öffnen – danach bleibt das Gerät ein Jahr lang freigeschaltet (verlängert sich automatisch) und darf <strong>nur</strong> die Anzeige sehen, nicht die Verwaltung.</p>
          <div class="copy-row">
            <input type="text" id="display-link" value="${esc(s.displayLink)}" readonly>
            <button class="btn" data-action="copy-link">Kopieren</button>
          </div>
          <p class="muted small" style="margin-top:12px">Link weitergegeben oder Gerät verloren? Ein neuer Link sperrt alle bisher freigeschalteten Geräte.</p>
          <button class="btn sm danger" data-action="new-display-key">Neuen Link erzeugen</button>
        </div>
      </div>
    </div>`;
}

// ------------------------------------------------------------------ Radio
let radioCatalog = [];
let radioChecks = {};
let radioResults = [];
const rLogo = (s, big = false) => s?.favicon
  ? `<span class="r-logo${big ? ' big' : ''}" style="background-image:url('${esc(s.favicon)}');background-color:#fff"></span>`
  : `<span class="r-logo${big ? ' big' : ''}" style="background:${esc(s?.color || '#444')};color:${lightColor(s?.color) ? '#111' : '#fff'}">${esc(s?.short || '📻')}</span>`;
function lightColor(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '');
  return m ? (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) > 170 : false;
}
const checkChip = (id) => {
  const c = radioChecks[id];
  if (!c) return '';
  if (c === 'pending') return '<span class="chk">prüfe …</span>';
  if (!c.ok) return `<span class="chk bad" title="${esc(c.error)}">✕ nicht erreichbar</span>`;
  return c.via === 'Verzeichnis' ? '<span class="chk alt" title="Bekannte Adresse veraltet – aktuelle Adresse aus dem Senderverzeichnis">✓ neue Adresse</span>' : '<span class="chk ok">✓ ok</span>';
};

async function radioControl(action, extra = {}) {
  const r = await fetch('/api/radio/control', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  if (r.status === 401) return toLogin();
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  Object.assign(cfg.widgets.radio, { current: d.current, playing: d.playing, volume: d.volume });
  drawRadioNow(d.title);
  drawRadioLists();
}

async function renderRadio() {
  radioCatalog = await api('GET', '/radio/catalog');
  const r = cfg.widgets.radio;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Radio</h1><p>Läuft auf allen Bilderrahmen, auf denen das Radio-Widget aktiv ist. Bedienung hier gilt für alle.</p></div>
      ${r.enabled ? '<span class="badge live">Widget aktiv</span>' : '<button class="btn primary" data-action="radio-enable">Radio-Widget einschalten</button>'}
    </div>
    <div class="cols-2">
      <div class="cards">
        <div class="card"><div id="radio-now"></div></div>
        <div class="card">
          <div class="row between"><h2 style="margin:0">Verbindungen</h2><span class="muted small">aktualisiert sich alle 5 s</span></div>
          <div id="radio-diag" class="small" style="margin-top:10px"></div>
        </div>
        <div class="card">
          <div class="row between"><h2 style="margin:0">Meine Senderliste</h2><button class="btn sm" data-action="radio-check">Sender prüfen</button></div>
          <p class="muted small" style="margin:6px 0 12px">Diese Sender schaltet das Widget mit ⏮ / ⏭ durch. Reihenfolge mit ▲▼ ändern.</p>
          <div class="r-list" id="radio-favs"></div>
        </div>
      </div>
      <div class="cards">
        <div class="card">
          <h2>Sender suchen</h2>
          <form class="row" data-form="radio-search">
            <input type="search" name="q" placeholder="Name, z. B. Antenne, Lounge, Jazz …" style="flex:1">
            <button class="btn">Suchen</button>
          </form>
          <div class="row" style="margin-top:8px;gap:6px">
            <span class="muted small">Schnell:</span>
            <button class="btn sm ghost" data-action="radio-quick" data-state="Hess">Alle aus Hessen</button>
            <button class="btn sm ghost" data-action="radio-quick" data-tag="lofi">Lo-Fi</button>
            <button class="btn sm ghost" data-action="radio-quick" data-tag="jazz">Jazz</button>
            <button class="btn sm ghost" data-action="radio-quick" data-tag="chillout">Chillout</button>
            <button class="btn sm ghost" data-action="radio-quick" data-tag="kinder">Kinder</button>
          </div>
          <div class="r-list" id="radio-results" style="margin-top:12px"></div>
          <p class="muted small" style="margin-top:10px">Quelle: radio-browser.info (freies Senderverzeichnis).</p>
          <hr>
          <h3>Eigenen Stream hinzufügen</h3>
          <form class="row" data-form="radio-custom">
            <input type="text" name="name" placeholder="Name" required style="width:150px">
            <input type="url" name="url" placeholder="https://…/stream.mp3 oder .m3u/.pls" required style="flex:1">
            <button class="btn">Hinzufügen</button>
          </form>
        </div>
        <div class="card">
          <h2>Alle Sender</h2>
          <div id="radio-all"></div>
        </div>
      </div>
    </div>`;
  drawRadioNow();
  drawRadioLists();
  drawRadioResults();
  const poll = async () => {
    try { const n = await fetch('/api/radio/now').then((x) => x.json()); drawRadioNow(n.title); } catch { /* */ }
    try { drawRadioDiag(await api('GET', '/radio/status')); } catch { /* */ }
  };
  poll();
  timers.push(setInterval(poll, 5000));
}

function drawRadioNow(title) {
  const el = $('#radio-now');
  if (!el) return;
  const r = cfg.widgets.radio;
  const st = radioCatalog.find((s) => s.id === r.current);
  if (title !== undefined) el.dataset.title = title || '';
  const t = el.dataset.title;
  el.innerHTML = `
    <div class="r-now">
      ${rLogo(st, true)}
      <div class="t">
        <div class="n">${esc(st?.name || 'Kein Sender')}${r.playing ? '<span class="eqa"><i></i><i></i><i></i></span>' : ''}</div>
        <div class="s">${r.playing ? (t ? `♪ ${esc(t)}` : esc(st?.genre || 'läuft')) : 'gestoppt'}</div>
      </div>
    </div>
    <div class="r-ctrl">
      <button class="btn" data-action="radio" data-a="prev" title="Vorheriger Sender">⏮</button>
      <button class="btn primary play" data-action="radio" data-a="toggle">${r.playing ? '⏸' : '▶'}</button>
      <button class="btn" data-action="radio" data-a="next" title="Nächster Sender">⏭</button>
      <span class="spacer"></span>
      <span class="muted small">🔈</span>
      <input type="range" id="radio-vol" min="0" max="1" step="0.05" value="${r.volume}" style="width:160px">
      <span class="muted small">🔊</span>
    </div>
    ${r.enabled ? '' : '<p class="note warn" style="margin-top:12px">Das Radio-Widget ist aus – es spielt noch nichts. Oben rechts einschalten.</p>'}`;
  let t2;
  $('#radio-vol').oninput = (e) => { clearTimeout(t2); t2 = setTimeout(() => radioControl('volume', { volume: Number(e.target.value) }), 250); };
}

function drawRadioDiag(d) {
  const el = $('#radio-diag');
  if (!el) return;
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `vor ${s} s` : s < 3600 ? `vor ${Math.round(s / 60)} min` : new Date(t).toLocaleTimeString('de-DE'); };
  const conns = d.connections.length
    ? d.connections.map((c) => `<div class="r-row" style="padding:6px 10px"><div class="t"><div class="n">${esc(c.station)}</div>
        <div class="g">${c.connecting ? 'verbindet …' : `${c.listeners} Gerät${c.listeners === 1 ? '' : 'e'} · ${esc(c.type || '')}${c.kbit ? ` · ${c.kbit} kbit/s` : ''} · seit ${ago(c.since)}`}</div></div>
        ${c.connecting ? '<span class="chk">…</span>' : Date.now() - c.lastData < 6000 ? '<span class="chk ok">● läuft</span>' : '<span class="chk alt">stockt</span>'}</div>`).join('')
    : '<div class="muted">Gerade keine Verbindung zu einem Sender.</div>';
  const ev = d.events.length
    ? `<div style="margin-top:10px;display:flex;flex-direction:column;gap:3px">${d.events.slice(0, 8).map((e) => `<div class="${e.level === 'warn' ? 'err' : 'muted'}">${new Date(e.at).toLocaleTimeString('de-DE')} · ${esc(e.station)}: ${esc(e.text)}</div>`).join('')}</div>`
    : '';
  el.innerHTML = conns + ev;
}

function drawRadioLists() {
  const r = cfg.widgets.radio;
  const favEl = $('#radio-favs');
  if (!favEl) return;
  const byId = Object.fromEntries(radioCatalog.map((s) => [s.id, s]));
  favEl.innerHTML = r.favorites.map((id, i) => byId[id]).map((s, i) => !s ? '' : `
    <div class="r-row ${s.id === r.current ? 'current' : ''}">
      ${rLogo(s)}
      <div class="t"><div class="n">${esc(s.name)}</div><div class="g">${esc(s.genre || s.group)}</div></div>
      ${checkChip(s.id)}
      <button class="btn icon sm" data-action="radio-select" data-id="${esc(s.id)}" title="Abspielen">${s.id === r.current && r.playing ? '♪' : '▶'}</button>
      <button class="btn icon sm ghost" data-action="radio-move" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>▲</button>
      <button class="btn icon sm ghost" data-action="radio-move" data-i="${i}" data-dir="1" ${i === r.favorites.length - 1 ? 'disabled' : ''}>▼</button>
      <button class="btn icon sm danger" data-action="radio-fav" data-id="${esc(s.id)}" title="Aus der Liste nehmen">✕</button>
    </div>`).join('') || '<div class="empty-state">Noch keine Sender – unten mit ☆ hinzufügen.</div>';

  const groups = [...new Set(radioCatalog.map((s) => s.group))];
  $('#radio-all').innerHTML = groups.map((g) => `
    <h3 style="margin-top:14px">${esc(g)}</h3>
    <div class="r-grid">
      ${radioCatalog.filter((s) => s.group === g).map((s) => `
        <div class="r-row ${s.id === r.current ? 'current' : ''}">
          ${rLogo(s)}
          <div class="t"><div class="n">${esc(s.name)}</div><div class="g">${esc(s.genre || '')}</div></div>
          <button class="r-star ${r.favorites.includes(s.id) ? 'on' : ''}" data-action="radio-fav" data-id="${esc(s.id)}" title="In meine Senderliste">${r.favorites.includes(s.id) ? '★' : '☆'}</button>
          ${s.custom ? `<button class="btn icon sm danger" data-action="radio-del" data-id="${esc(s.id)}" title="Eigenen Sender löschen">🗑</button>` : ''}
        </div>`).join('')}
    </div>`).join('');
}

function drawRadioResults(msg) {
  const el = $('#radio-results');
  if (!el) return;
  if (msg) { el.innerHTML = `<div class="muted small">${msg}</div>`; return; }
  el.innerHTML = radioResults.slice(0, 25).map((s, i) => `
    <div class="r-row">
      ${rLogo({ favicon: s.favicon, short: s.name.slice(0, 3), color: '#3a4560' })}
      <div class="t"><div class="n">${esc(s.name)}</div>
        <div class="g">${esc([s.state || s.country, `${s.codec} ${s.bitrate ? s.bitrate + ' kbit/s' : ''}`.trim(), s.tags.join(', ')].filter(Boolean).join(' · '))}</div></div>
      <button class="btn sm" data-action="radio-add" data-i="${i}" data-play="1">▶ Anhören</button>
      <button class="btn sm ghost" data-action="radio-add" data-i="${i}">+ Liste</button>
    </div>`).join('');
}

async function addCustomStation({ name, url, favicon = null }, play) {
  const r = cfg.widgets.radio;
  const exists = r.custom.find((s) => s.url === url);
  const st = exists || {
    id: `c-${uid()}`, name: name.trim().slice(0, 60), url, favicon,
    short: name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3) || '📻', color: PALETTE[r.custom.length % PALETTE.length], genre: 'Eigener Sender',
  };
  if (!exists) r.custom.push(st);
  if (!r.favorites.includes(st.id)) r.favorites.push(st.id);
  await api('PATCH', '/config', { widgets: { radio: { custom: r.custom, favorites: r.favorites } } });
  radioCatalog = await api('GET', '/radio/catalog');
  if (play) await radioControl('select', { id: st.id });
  drawRadioLists();
  toast(exists ? 'Sender ist schon in der Liste' : `„${st.name}“ hinzugefügt`);
}

async function saveRadioLists() {
  const r = cfg.widgets.radio;
  await api('PATCH', '/config', { widgets: { radio: { favorites: r.favorites, custom: r.custom } } });
  drawRadioLists();
}

// ------------------------------------------------------------------ System & Update
const short = (sha) => (sha && sha !== 'dev' ? sha.slice(0, 7) : 'dev');
const when = (d) => (d ? new Date(d).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–');

async function renderSystem() {
  const [u, st] = await Promise.all([api('GET', '/update'), api('GET', '/status')]);
  $('#update-dot').hidden = !u.available;
  view.innerHTML = `
    <div class="page-head"><div><h1>System &amp; Update</h1><p>Version, Updates und Sicherung der Einstellungen.</p></div></div>
    <div class="cols-2">
      <div class="cards">
        <div class="card">
          <h2>Update</h2>
          <dl class="kv">
            <dt>Installiert</dt><dd>v${esc(st.version)} · <code class="sha">${esc(short(u.current.sha))}</code>${u.current.date ? ` · ${when(u.current.date)}` : ''}</dd>
            <dt>Neueste</dt><dd>${u.latest ? `<code class="sha">${esc(short(u.latest.sha))}</code> · ${when(u.latest.date)}` : '–'}</dd>
            <dt>Quelle</dt><dd><a href="https://github.com/${esc(u.repo)}" target="_blank" rel="noopener">github.com/${esc(u.repo)}</a></dd>
            <dt>Geprüft</dt><dd>${u.latest ? when(u.latest.checkedAt) : 'noch nicht'}</dd>
          </dl>
          <div style="margin-top:14px">
            ${u.error ? `<div class="note warn">Prüfung fehlgeschlagen: ${esc(u.error)}</div>`
              : u.current.sha === 'dev' ? '<div class="note">Entwicklungsversion (selbst gebaut) – Updates kommen über <code>./update.sh</code> bzw. das Image von GitHub.</div>'
              : u.available ? `<div class="note warn"><strong>⬆ Neue Version verfügbar</strong>${u.latest.behind ? ` – ${u.latest.behind} Änderung${u.latest.behind === 1 ? '' : 'en'}` : ''}
                  ${u.latest.changes?.length ? `<ul class="changes">${u.latest.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}</div>`
              : u.latest ? '<div class="note ok">✓ FrameSPIRE ist auf dem neuesten Stand.</div>' : ''}
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn" data-action="update-check">Nach Updates suchen</button>
            <button class="btn primary" data-action="update-apply" ${u.available && u.configured ? '' : 'disabled'}>Jetzt aktualisieren</button>
          </div>
          ${u.configured ? '' : `<p class="muted small" style="margin-top:12px">Update per Knopfdruck ist noch nicht eingerichtet. Einmal auf dem Server im Projektordner <code>./update.sh</code> ausführen – das legt das Token an und startet den Updater-Container.</p>`}
          <hr>
          <h3>Auf dem Server</h3>
          <p class="muted small" style="margin:0">Alternativ im Projektordner: <code>./update.sh</code> – sichert die Einstellungen, holt den neuen Stand von GitHub und startet FrameSPIRE neu.</p>
        </div>
      </div>
      <div class="cards">
        <div class="card">
          <h2>Sicherung</h2>
          <p class="muted small">Sichert Einstellungen, Anmeldung und Bildausschnitte nach <code>data/backups/</code> (die letzten 5 bleiben erhalten). Bilder werden nicht mitgesichert – die liegen ohnehin in ihren Ordnern bzw. auf dem NAS. Vor jedem Update wird automatisch gesichert.</p>
          <button class="btn" data-action="backup-now">Einstellungen jetzt sichern</button>
        </div>
        <div class="card">
          <h2>Info</h2>
          <dl class="kv">
            <dt>Datenordner</dt><dd><code>${esc(st.dataDir)}</code></dd>
            <dt>Speicherort</dt><dd>${esc(st.storage.label)}</dd>
            <dt>Zeitzone</dt><dd>${esc(st.tz)}</dd>
            <dt>Anzeigen</dt><dd>${st.displays} verbunden</dd>
          </dl>
        </div>
      </div>
    </div>`;
}

async function waitForRestart(oldSha) {
  const overlay = document.createElement('div');
  overlay.className = 'upd-overlay';
  overlay.innerHTML = '<div class="box"><div class="spinner"></div><h2>Update läuft …</h2><p class="muted small" id="upd-msg">Das neue Image wird geladen. FrameSPIRE startet danach neu – das dauert meist 1–3 Minuten.</p></div>';
  document.body.append(overlay);
  const t0 = Date.now();
  let wasDown = false;
  while (Date.now() - t0 < 10 * 60e3) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const h = await fetch('/healthz', { cache: 'no-store' }).then((r) => r.json());
      if (h.sha && h.sha !== oldSha) { overlay.querySelector('h2').textContent = '✓ Update fertig'; await new Promise((r) => setTimeout(r, 800)); location.reload(); return; }
      if (wasDown) { location.reload(); return; } // neu gestartet, gleiche Version
    } catch { wasDown = true; $('#upd-msg').textContent = 'FrameSPIRE startet neu …'; }
  }
  overlay.querySelector('h2').textContent = 'Dauert ungewöhnlich lange';
  $('#upd-msg').innerHTML = 'Bitte auf dem Server <code>docker compose logs updater</code> prüfen oder <code>./update.sh</code> ausführen. <a href="">Seite neu laden</a>';
}

// ------------------------------------------------------------------ Zeitplan
const PRESETS = {
  blank: { days: [1, 2, 3, 4, 5, 6, 0], from: '00:00', to: '00:00' },
  workdays: { days: [1, 2, 3, 4, 5], from: '00:00', to: '00:00' },
  weekend: { days: [6, 0], from: '00:00', to: '00:00' },
  evening: { days: [1, 2, 3, 4, 5, 6, 0], from: '18:00', to: '23:00' },
  season: { days: [1, 2, 3, 4, 5, 6, 0], from: '00:00', to: '00:00', dateFrom: '12-01', dateTo: '12-26' },
};

async function renderSchedule() {
  const [list, prev] = await Promise.all([api('GET', '/folders'), api('GET', '/schedule/preview')]);
  folders = list;
  const s = cfg.schedule;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Zeitplan</h1><p>Regeln werden von oben nach unten geprüft – die erste passende gewinnt. Passt keine, läuft der Standardordner.</p></div>
    </div>
    ${s.override ? `<div class="card row between" style="border-color:rgba(245,183,77,.4)"><span><span class="badge warn">Pausiert</span> Ordner <strong>${esc(s.override)}</strong> ist manuell fest eingestellt.</span><button class="btn" data-action="resume-auto">▶ Zeitplan fortsetzen</button></div>` : ''}
    <div class="card">
      <div class="fields" style="max-width:520px">
        ${field('Standardordner', sel('schedule.defaultFolder', folderOptions(s.defaultFolder), 'data-rerender'), 'Läuft immer dann, wenn keine Regel greift.')}
      </div>
    </div>
    <div class="row" style="margin:22px 0 12px">
      <h2 style="margin:0">Regeln</h2><span class="spacer"></span>
      <button class="btn sm" data-action="add-rule" data-preset="workdays">+ Werktage</button>
      <button class="btn sm" data-action="add-rule" data-preset="weekend">+ Wochenende</button>
      <button class="btn sm" data-action="add-rule" data-preset="evening">+ Abends</button>
      <button class="btn sm" data-action="add-rule" data-preset="season">+ Saison</button>
      <button class="btn sm primary" data-action="add-rule" data-preset="blank">+ Regel</button>
    </div>
    <div class="stack">
      ${s.rules.length ? s.rules.map(ruleHTML).join('') : '<div class="empty-state">Noch keine Regeln. Beispiel: „Familie“ am Wochenende, „Natur“ werktags, „Weihnachten“ vom 01.12. bis 26.12.</div>'}
    </div>
    <div class="card" style="margin-top:22px">
      <h2>Vorschau dieser Woche</h2>
      <div id="timeline">${timelineHTML(prev)}</div>
    </div>`;
}

function ruleHTML(r, i) {
  const p = `schedule.rules.${i}`;
  return `
    <div class="rule ${r.enabled === false ? 'off' : ''}">
      <div class="prio">
        <button class="btn icon sm ghost" data-action="rule-move" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Höher priorisieren">▲</button>
        <span>${i + 1}</span>
        <button class="btn icon sm ghost" data-action="rule-move" data-i="${i}" data-dir="1" ${i === cfg.schedule.rules.length - 1 ? 'disabled' : ''} title="Niedriger priorisieren">▼</button>
      </div>
      <div class="body">
        ${field(`<span><i class="dot" style="background:${folderColor(r.folder)}"></i>Ordner</span>`, sel(`${p}.folder`, folderOptions(r.folder, r.folder ? null : '– wählen –'), 'data-rerender'))}
        ${field('Wochentage', `<div class="chips">${DAYS.map(([d, l]) => `<button type="button" class="chip ${r.days?.includes(d) ? 'on' : ''}" data-action="toggle-day" data-i="${i}" data-day="${d}">${l}</button>`).join('')}</div>`)}
        ${field('Von', time(`${p}.from`))}
        ${field('Bis', time(`${p}.to`), r.from === r.to ? 'ganzer Tag' : '')}
        ${field('Zeitraum (optional)', `<div class="row" style="flex-wrap:nowrap">${mdInput(`${p}.dateFrom`, 'TT.MM')}<span class="muted">bis</span>${mdInput(`${p}.dateTo`, 'TT.MM')}</div>`, 'jährlich, z. B. 01.12 – 26.12')}
      </div>
      <div class="actions">
        ${sw(`${p}.enabled`, '', true)}
        <button class="btn icon sm danger" data-action="rule-del" data-i="${i}" title="Regel löschen">🗑</button>
      </div>
    </div>`;
}

// ------------------------------------------------------------------ Widgets
const shortLabel = (c) => String(c.short || '').trim().slice(0, 2) || (String(c.name || '').trim().charAt(0) || '?').toUpperCase();

const TEMPLATES = {
  ics: () => ({ name: 'Kalender', url: '', color: PALETTE[cfg.widgets.calendar.icsUrls.length % PALETTE.length], enabled: true }),
  local: () => ({ id: uid(), title: '', date: ymd(new Date()), time: '', yearly: false, showAge: false }),
  countdown: () => ({ title: '', date: ymd(new Date(Date.now() + 7 * 864e5)), yearly: false }),
};

function widgetCard(key, icon, title, content) {
  const on = cfg.widgets[key]?.enabled;
  return `
    <div class="card widget-card ${on ? '' : 'off'}">
      <div class="head">
        <div class="title"><span class="ico">${icon}</span>${title}</div>
        ${sw(`widgets.${key}.enabled`, 'Aktiv', true)}
      </div>
      <div class="content">
        <div class="row" style="gap:22px;align-items:flex-end;margin-bottom:16px">
          ${field('Position', posPicker(`widgets.${key}.position`))}
          <div style="width:150px">${field('Größe', sel(`widgets.${key}.size`, SIZES))}</div>
        </div>
        ${content}
      </div>
    </div>`;
}

async function renderWidgets() {
  const w = cfg.widgets;
  view.innerHTML = `
    <div class="page-head"><div><h1>Widgets</h1><p>Was über den Bildern eingeblendet wird. Änderungen erscheinen sofort auf allen Anzeigen.</p></div></div>
    <div class="cols-2">
      <div class="cards">
        ${widgetCard('clock', '🕒', 'Uhr', `
          <div class="stack">
            ${sw('widgets.clock.showSeconds', 'Sekunden anzeigen')}
            ${sw('widgets.clock.showDate', 'Datum anzeigen')}
            ${sw('widgets.clock.showYear', 'Jahr im Datum')}
            ${sw('widgets.clock.showGreeting', 'Begrüßung („Guten Morgen“ …)')}
          </div>`)}

        ${widgetCard('weather', '⛅', 'Wetter', `
          <p>Standort: <strong>${esc(w.weather.locationName)}</strong> <span class="muted small">(${Number(w.weather.lat).toFixed(2)}, ${Number(w.weather.lon).toFixed(2)})</span></p>
          <form class="row" data-form="geo">
            <input type="search" name="q" placeholder="Ort suchen, z. B. Hamburg" style="flex:1">
            <button class="btn">Suchen</button>
          </form>
          <div class="results" id="geo-results"></div>
          <div class="fields" style="margin-top:14px">
            ${field('Anzeigename', txt('widgets.weather.locationName'))}
            ${field('Vorhersage (Tage)', num('widgets.weather.forecastDays', 'min="0" max="6"'))}
          </div>
          <p class="muted small" style="margin-top:10px">Daten von Open-Meteo – kostenlos, kein API-Schlüssel nötig.</p>`)}

        ${widgetCard('radio', '📻', 'Radio', `
          <div class="stack">
            ${sw('widgets.radio.showTitle', 'Aktuellen Songtitel anzeigen')}
            ${sw('widgets.radio.stopAtNight', 'Im Nachtmodus stumm schalten')}
          </div>
          <p style="margin-top:12px"><a href="#/radio" class="btn sm">Sender &amp; Fernbedienung →</a></p>`)}

        ${widgetCard('note', '📝', 'Notiz / Text', `
          ${field('Text', `<textarea data-bind="widgets.note.text" rows="3">${v('widgets.note.text')}</textarea>`, 'Zeilenumbrüche werden übernommen.')}`)}
      </div>

      <div class="cards">
        ${widgetCard('calendar', '📅', 'Kalender', `
          <div class="stack">${sw('widgets.calendar.showMonth', 'Monatsübersicht anzeigen')}</div>
          <div class="fields" style="margin-top:12px">
            ${field('Tage im Voraus', num('widgets.calendar.daysAhead', 'min="1" max="60"'))}
            ${field('Max. Termine', num('widgets.calendar.maxEvents', 'min="0" max="20"'), '0 = keine Liste')}
            ${field('Abos prüfen alle (Min.)', num('widgets.calendar.refreshMinutes', 'min="1" max="60"'), 'Änderungen erscheinen sofort danach auf der Anzeige')}
          </div>
          <hr>
          <h3>Kalender-Abos (iCal / ICS)</h3>
          <p class="muted small">Google, Nextcloud, iCloud, Outlook … – die geheime iCal-Adresse eintragen. Name, Farbe und Kürzel erscheinen als Kreis vor jedem Termin (z. B. <strong>A</strong> für Alex).</p>
          <div class="list-edit">
            ${w.calendar.icsUrls.map((c, i) => `
              <div class="item">
                <span class="who-prev" style="background:${esc(c.color || '#6aa7ff')}">${esc(shortLabel(c))}</span>
                <input type="color" data-bind="widgets.calendar.icsUrls.${i}.color" value="${esc(c.color || '#6aa7ff')}" data-who>
                <input type="text" data-bind="widgets.calendar.icsUrls.${i}.name" value="${esc(c.name)}" placeholder="Name, z. B. Alex" style="width:120px" data-who>
                <input type="text" data-bind="widgets.calendar.icsUrls.${i}.short" value="${esc(c.short || '')}" placeholder="${esc(shortLabel({ name: c.name }))}" maxlength="2" title="Kürzel (1–2 Zeichen), leer = Anfangsbuchstabe" style="width:46px;text-align:center" data-who>
                <input type="url" data-bind="widgets.calendar.icsUrls.${i}.url" value="${esc(c.url)}" placeholder="https://… .ics" style="flex:1">
                <button class="btn icon sm danger" data-action="list-del" data-list="widgets.calendar.icsUrls" data-i="${i}">✕</button>
              </div>`).join('')}
          </div>
          <div class="row" style="margin-top:8px">
            <button class="btn sm" data-action="list-add" data-list="widgets.calendar.icsUrls" data-tpl="ics">+ Kalender-Abo</button>
            <button class="btn sm ghost" data-action="cal-test">⟳ Jetzt synchronisieren</button>
          </div>
          <div id="cal-test" class="small" style="margin-top:8px"></div>
          <hr>
          <h3>Eigene Termine &amp; Geburtstage</h3>
          <div class="list-edit">
            ${w.calendar.localEvents.map((e, i) => `
              <div class="ev-item">
                <input type="text" data-bind="widgets.calendar.localEvents.${i}.title" value="${esc(e.title)}" placeholder="Titel, z. B. Geburtstag Oma">
                <input type="date" data-bind="widgets.calendar.localEvents.${i}.date" value="${esc(e.date)}">
                <input type="time" data-bind="widgets.calendar.localEvents.${i}.time" value="${esc(e.time)}" title="leer = ganztägig">
                <button class="btn icon sm danger" data-action="list-del" data-list="widgets.calendar.localEvents" data-i="${i}">✕</button>
                <div class="opts">
                  <label class="small muted" style="display:flex;gap:6px;align-items:center">Person
                    <select data-bind="widgets.calendar.localEvents.${i}.person" style="width:auto">
                      <option value="">– keine –</option>
                      ${w.calendar.icsUrls.filter((c) => c.name).map((c) => `<option ${e.person === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
                    </select>
                  </label>
                  <label class="switch small"><input type="checkbox" data-bind="widgets.calendar.localEvents.${i}.yearly" data-rerender ${e.yearly ? 'checked' : ''}> jährlich wiederholen</label>
                  ${e.yearly ? `<label class="switch small"><input type="checkbox" data-bind="widgets.calendar.localEvents.${i}.showAge" ${e.showAge ? 'checked' : ''}> Alter anzeigen</label>` : ''}
                  <span class="muted small">Uhrzeit leer = ganztägig</span>
                </div>
              </div>`).join('')}
          </div>
          <button class="btn sm" style="margin-top:8px" data-action="list-add" data-list="widgets.calendar.localEvents" data-tpl="local">+ Termin</button>`)}

        ${widgetCard('countdown', '⏳', 'Countdown', `
          <div class="list-edit">
            ${w.countdown.items.map((c, i) => `
              <div class="item">
                <input type="text" data-bind="widgets.countdown.items.${i}.title" value="${esc(c.title)}" placeholder="z. B. Urlaub" style="flex:1">
                <input type="date" data-bind="widgets.countdown.items.${i}.date" value="${esc(c.date)}" style="width:150px">
                <label class="switch small"><input type="checkbox" data-bind="widgets.countdown.items.${i}.yearly" ${c.yearly ? 'checked' : ''}> jährlich</label>
                <button class="btn icon sm danger" data-action="list-del" data-list="widgets.countdown.items" data-i="${i}">✕</button>
              </div>`).join('')}
          </div>
          <button class="btn sm" style="margin-top:8px" data-action="list-add" data-list="widgets.countdown.items" data-tpl="countdown">+ Countdown</button>`)}
      </div>
    </div>`;
  showFeedStatus();
}

const clock = (t) => (t ? new Date(t).toLocaleTimeString('de-DE') : '–');
function feedStatusHTML(feeds) {
  return feeds.map((f) => `<div>${esc(f.name)}: ${f.error ? `<span class="err">${esc(f.error)}</span>` : `zuletzt geprüft ${clock(f.syncedAt)}${f.changedAt ? ` · letzte Änderung ${clock(f.changedAt)}` : ''}`}</div>`).join('');
}
async function showFeedStatus() {
  const out = $('#cal-test');
  if (!out || !cfg.widgets.calendar.icsUrls.length) return;
  try { out.innerHTML = feedStatusHTML(await api('GET', '/calendar/status')); } catch { /* egal */ }
}

// ------------------------------------------------------------------ Diashow & Anzeige
const pct = (x) => `${Math.round(Number(x) * 100)} %`;
const fac = (x) => `${Number(x).toFixed(2)}×`;
const FORMATTERS = { pct, fac };

async function renderDisplay() {
  view.innerHTML = `
    <div class="page-head"><div><h1>Diashow &amp; Anzeige</h1><p>Übergänge, Darstellung und Nachtmodus.</p></div></div>
    <div class="cols-2">
      <div class="card">
        <h2>Diashow</h2>
        <div class="fields">
          ${field('Anzeigedauer (Sekunden)', num('slideshow.interval', 'min="3" max="3600"'))}
          ${field('Übergang', sel('slideshow.transition', [['fade', 'Überblenden'], ['zoom', 'Zoom'], ['slide', 'Schieben'], ['none', 'Keiner']]))}
          ${field('Übergangsdauer (s)', num('slideshow.transitionDuration', 'min="0" max="5" step="0.1"'))}
          ${field('Bildanpassung', sel('slideshow.fit', [['smart', 'Automatisch'], ['cover', 'Füllen (beschneiden)'], ['contain', 'Einpassen (ganz)']]), 'Automatisch: Hochkant-Bilder werden nicht beschnitten.')}
        </div>
        <div class="stack" style="margin-top:16px">
          ${sw('slideshow.shuffle', 'Zufällige Reihenfolge')}
          ${sw('slideshow.kenBurns', 'Ken-Burns-Effekt (langsamer Zoom & Schwenk)')}
          ${sw('slideshow.blurBackground', 'Unscharfer Hintergrund bei eingepassten Bildern')}
        </div>
        <hr>
        <h2>Hochkant-Bilder &amp; Gesichter</h2>
        <div class="stack">
          ${sw('slideshow.portraitFill', 'Hochkant-Bilder bildschirmfüllend zeigen (statt mit unscharfem Rand)')}
          ${sw('slideshow.faceFocus', 'Gesichter erkennen und im Bildausschnitt halten')}
        </div>
        <p class="muted small" style="margin-top:10px">Sind mehrere Personen übereinander abgebildet und passen nicht in den Ausschnitt, wird das Bild automatisch ganz gezeigt. Den Ausschnitt kannst du pro Bild anpassen: Ordner öffnen → Bild anklicken.</p>
        <div class="note" id="face-status" style="margin-top:10px">Status wird geladen …</div>
      </div>
      <div class="cards">
        <div class="card">
          <h2>Darstellung</h2>
          <div class="fields">
            ${field('Widget-Stil', sel('display.theme', [['glass', 'Glas (Milchglas)'], ['minimal', 'Minimal (nur Schatten)'], ['solid', 'Dunkle Kacheln']]))}
            ${field('Widget-Skalierung', range('display.widgetScale', 0.6, 1.8, 0.05, fac))}
          </div>
        </div>
        <div class="card">
          <div class="row between"><h2 style="margin:0">Nachtmodus</h2>${sw('display.nightMode.enabled', 'Aktiv')}</div>
          <p class="muted small" style="margin-top:8px">Dunkelt den Bildschirm in diesem Zeitraum ab (z. B. für das Schlafzimmer).</p>
          <div class="fields">
            ${field('Von', time('display.nightMode.from'))}
            ${field('Bis', time('display.nightMode.to'))}
            ${field('Abdunkelung', range('display.nightMode.dim', 0.3, 1, 0.05, pct), '100 % = komplett schwarz')}
          </div>
        </div>
      </div>
    </div>`;
  const showFaces = async () => {
    const el = $('#face-status');
    if (!el) return;
    try {
      const f = await api('GET', '/faces');
      el.innerHTML = !f.available
        ? 'Gesichtserkennung ist per <code>FACE_DETECTION=false</code> abgeschaltet.'
        : `${f.queue ? `⏳ Analysiere … noch ${f.queue} Bild${f.queue === 1 ? '' : 'er'} in der Warteschlange` : '✓ Alle angezeigten Bilder sind analysiert'} · ${f.cached} Bilder im Speicher${f.failed ? ` · ${f.failed} nicht lesbar` : ''}
           <div style="margin-top:6px"><button class="btn sm ghost" data-action="faces-reset">Alle neu analysieren</button></div>`;
    } catch { /* egal */ }
  };
  showFaces();
  timers.push(setInterval(showFaces, 5000));
}

// ------------------------------------------------------------------ Ereignisse
view.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.sbind) { setPath(storageDraft, el.dataset.sbind, el.type === 'checkbox' ? el.checked : el.value); return; }
  if (!el.dataset.bind) return;
  let val;
  if (el.type === 'checkbox') val = el.checked;
  else if (el.type === 'number' || el.type === 'range') { if (el.value === '') return; val = Number(el.value); }
  else val = el.value;
  setPath(cfg, el.dataset.bind, val);
  if (el.type === 'range') { const out = el.parentElement.querySelector('.out'); if (out) out.textContent = (FORMATTERS[el.dataset.fmt] || String)(val); }
  if ('who' in el.dataset) { // Vorschau-Kreis und Kürzel-Platzhalter live aktualisieren
    const item = el.closest('.item');
    const i = el.dataset.bind.split('.')[3];
    const c = cfg.widgets.calendar.icsUrls[i];
    const prev = item.querySelector('.who-prev');
    prev.textContent = shortLabel(c);
    prev.style.background = c.color || '#6aa7ff';
    item.querySelector('[data-bind$=".short"]').placeholder = shortLabel({ name: c.name });
  }
  scheduleSave(el.dataset.bind.split('.')[0]);
});

view.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.sbind) { setPath(storageDraft, el.dataset.sbind, el.type === 'checkbox' ? el.checked : el.value); return; }
  if ('rerender' in el.dataset) { rerender(); return; }
  if (el.dataset.md) {
    const m = el.value.trim().match(/^(\d{1,2})\.(\d{1,2})\.?$/);
    if (el.value.trim() && !m) { toast('Bitte als TT.MM eingeben, z. B. 01.12', 'error'); return; }
    setPath(cfg, el.dataset.md, m ? `${pad(m[2])}-${pad(m[1])}` : null);
    scheduleSave('schedule');
  }
  if (el.dataset.action === 'override') setOverride(el.value || null);
});

view.addEventListener('submit', async (e) => {
  const form = e.target;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  try {
    if (form.dataset.form === 'new-folder') {
      await api('POST', '/folders', { name: data.name });
      toast(`Ordner „${data.name}“ angelegt`);
      location.hash = `#/ordner/${enc(data.name.trim())}`;
    } else if (form.dataset.form === 'rename-folder') {
      const from = form.dataset.name;
      const res = await api('PATCH', `/folders/${enc(from)}`, { name: data.name });
      cfg = await api('GET', '/config');
      toast('Umbenannt');
      location.hash = `#/ordner/${enc(res.name)}`;
    } else if (form.dataset.form === 'password') {
      if (data.next !== data.next2) throw new Error('Die neuen Passwörter stimmen nicht überein.');
      await api('POST', '/security/password', { current: data.current, next: data.next });
      form.reset();
      toast('Passwort geändert – andere Sitzungen wurden abgemeldet');
    } else if (form.dataset.form === 'radio-search') {
      drawRadioResults('Suche …');
      radioResults = await api('GET', `/radio/search?q=${enc(data.q)}`);
      drawRadioResults(radioResults.length ? null : 'Nichts gefunden.');
    } else if (form.dataset.form === 'radio-custom') {
      await addCustomStation({ name: data.name, url: data.url.trim() }, false);
      form.reset();
    } else if (form.dataset.form === 'geo') {
      const results = await api('GET', `/geocode?q=${enc(data.q)}`);
      $('#geo-results').innerHTML = results.length
        ? results.map((r, i) => `<button type="button" data-action="geo-pick" data-i="${i}">${esc(r.name)} <span class="muted small">${esc([r.region, r.country].filter(Boolean).join(', '))}</span></button>`).join('')
        : '<span class="muted small">Nichts gefunden.</span>';
      $('#geo-results').results = results;
    }
  } catch (err) { toast(err.message, 'error'); }
});

async function setOverride(folder) {
  try {
    await api('POST', '/override', { folder });
    cfg.schedule.override = folder;
    toast(folder ? `„${folder}“ wird jetzt angezeigt` : 'Zeitplan aktiv');
    rerender();
  } catch (e) { toast(e.message, 'error'); }
}

const ACTIONS = {
  async 'update-check'(el) {
    el.disabled = true;
    const u = await api('POST', '/update/check');
    toast(u.error ? `Prüfung fehlgeschlagen: ${u.error}` : u.available ? 'Neue Version verfügbar' : 'Auf dem neuesten Stand', u.error ? 'error' : 'ok');
    rerender();
  },
  async 'update-apply'(el) {
    if (!confirm('FrameSPIRE jetzt aktualisieren? Die Einstellungen werden vorher gesichert; die Bilderrahmen sind kurz offline.')) return;
    el.disabled = true;
    await flush();
    const { current } = await api('GET', '/update');
    const r = await api('POST', '/update/apply');
    if (r.finished) toast('Updater fertig – prüfe neue Version …');
    waitForRestart(current.sha);
  },
  async 'backup-now'() {
    const r = await api('POST', '/backup');
    toast(r.file ? `Gesichert: ${r.file}` : 'Nichts zu sichern');
  },
  async radio(el) { await radioControl(el.dataset.a); },
  async 'radio-select'(el) { await radioControl('select', { id: el.dataset.id }); },
  async 'radio-enable'() {
    cfg.widgets.radio.enabled = true;
    await api('PATCH', '/config', { widgets: { radio: { enabled: true } } });
    toast('Radio-Widget eingeschaltet – Position unter „Widgets“');
    rerender();
  },
  async 'radio-fav'(el) {
    const r = cfg.widgets.radio;
    const id = el.dataset.id;
    r.favorites = r.favorites.includes(id) ? r.favorites.filter((x) => x !== id) : [...r.favorites, id];
    await saveRadioLists();
  },
  async 'radio-move'(el) {
    const f = cfg.widgets.radio.favorites;
    const i = Number(el.dataset.i), j = i + Number(el.dataset.dir);
    [f[i], f[j]] = [f[j], f[i]];
    await saveRadioLists();
  },
  async 'radio-del'(el) {
    const r = cfg.widgets.radio;
    if (!confirm('Eigenen Sender löschen?')) return;
    r.custom = r.custom.filter((s) => s.id !== el.dataset.id);
    r.favorites = r.favorites.filter((x) => x !== el.dataset.id);
    await saveRadioLists();
    radioCatalog = await api('GET', '/radio/catalog');
    drawRadioLists();
  },
  async 'radio-add'(el) {
    const s = radioResults[Number(el.dataset.i)];
    await addCustomStation({ name: s.name, url: s.url, favicon: s.favicon }, !!el.dataset.play);
  },
  async 'radio-quick'(el) {
    drawRadioResults('Suche …');
    const qs = el.dataset.state ? `state=${enc(el.dataset.state)}` : `tag=${enc(el.dataset.tag)}`;
    radioResults = await api('GET', `/radio/search?${qs}`);
    drawRadioResults(radioResults.length ? null : 'Nichts gefunden.');
  },
  async 'radio-check'(el) {
    el.disabled = true;
    for (const id of cfg.widgets.radio.favorites) radioChecks[id] = 'pending';
    drawRadioLists();
    try {
      for (const c of await api('POST', '/radio/check', {})) radioChecks[c.id] = c;
      const bad = Object.values(radioChecks).filter((c) => c && c !== 'pending' && !c.ok).length;
      toast(bad ? `${bad} Sender nicht erreichbar` : 'Alle Sender erreichbar', bad ? 'error' : 'ok');
    } catch (e) { toast(e.message, 'error'); }
    drawRadioLists();
    el.disabled = false;
  },
  'focus-edit'(el) { openFocus(Number(el.dataset.i)); },
  async 'faces-reset'() {
    if (!confirm('Alle Bilder neu analysieren? Manuell gesetzte Ausschnitte bleiben erhalten.')) return;
    await api('POST', '/faces/reset');
    toast('Analyse startet neu');
    rerender();
  },
  async 'logout-all'() {
    if (!confirm('Alle anderen angemeldeten Browser abmelden? (Bilderrahmen-Geräte bleiben freigeschaltet.)')) return;
    await api('POST', '/security/logout-all');
    toast('Andere Sitzungen abgemeldet');
  },
  async 'display-access'(el) {
    await api('POST', '/security/display-access', { mode: el.dataset.mode });
    toast(el.dataset.mode === 'open' ? 'Anzeige ist jetzt ohne Anmeldung erreichbar' : 'Anzeige ist jetzt geschützt');
    rerender();
  },
  async 'copy-link'() {
    const input = $('#display-link');
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
    toast('Link kopiert');
  },
  async 'new-display-key'() {
    if (!confirm('Neuen Geräte-Link erzeugen? Alle bisher freigeschalteten Bilderrahmen müssen danach den neuen Link öffnen.')) return;
    await api('POST', '/security/display-key');
    toast('Neuer Link erzeugt');
    rerender();
  },
  'storage-mode'(el) {
    const pass = $('[data-spass]')?.value;
    storageDraft.mode = el.dataset.mode;
    drawStorage();
    if (pass && $('[data-spass]')) $('[data-spass]').value = pass;
  },
  'clear-pass'(el) {
    storageDraft.smb.clearPassword = true;
    storageDraft.smb.passwordSet = false;
    el.closest('label').querySelector('input').placeholder = '';
    el.replaceWith(Object.assign(document.createElement('span'), { textContent: 'Wird beim Übernehmen entfernt.' }));
  },
  async 'storage-test'(el) {
    const out = $('#storage-test');
    el.disabled = true;
    out.innerHTML = '<div class="test-result">Verbinde …</div>';
    try {
      const r = await api('POST', '/storage/test', storagePayload());
      out.innerHTML = r.ok
        ? `<div class="test-result ok">✓ Verbindung klappt – ${r.folders.length} Ordner gefunden${r.folders.length ? `: ${r.folders.slice(0, 12).map(esc).join(', ')}${r.folders.length > 12 ? ' …' : ''}` : '. Lege auf der Freigabe Unterordner an (jeder wird ein FrameSPIRE-Ordner).'}
           ${r.writable === false ? '<br><span class="err">Kein Schreibzugriff – „Nur lesen“ aktivieren oder Rechte am NAS prüfen.</span>' : ''}</div>`
        : `<div class="test-result bad">✕ ${esc(r.error)}</div>`;
    } catch (e) { out.innerHTML = `<div class="test-result bad">✕ ${esc(e.message)}</div>`; }
    el.disabled = false;
  },
  async 'storage-save'(el) {
    el.disabled = true;
    const out = $('#storage-test');
    out.innerHTML = '<div class="test-result">Übernehme und verbinde …</div>';
    try {
      const r = await api('POST', '/storage', storagePayload());
      cfg = await api('GET', '/config');
      folders = await api('GET', '/folders');
      toast(`Speicherort: ${r.status.label}`);
      await renderStorage();
      $('#storage-test').innerHTML = `<div class="test-result ok">✓ Übernommen – ${folders.length} Ordner verfügbar. <a href="#/ordner">Zu den Ordnern</a></div>`;
    } catch (e) {
      out.innerHTML = `<div class="test-result bad">✕ Nicht übernommen: ${esc(e.message)}</div>`;
      el.disabled = false;
    }
  },
  async cmd(el) {
    const r = await api('POST', '/command', { action: el.dataset.cmd });
    toast(r.displays ? `Befehl an ${r.displays} Anzeige(n) gesendet` : 'Keine Anzeige verbunden', r.displays ? 'ok' : 'error');
  },
  'show-folder': (el) => setOverride(el.dataset.name),
  'resume-auto': () => setOverride(null),
  async 'delete-folder'(el) {
    if (!confirm(`Ordner „${el.dataset.name}“ mit allen Dateien endgültig löschen?`)) return;
    await api('DELETE', `/folders/${enc(el.dataset.name)}`);
    cfg = await api('GET', '/config');
    toast('Ordner gelöscht');
    location.hash = '#/ordner';
  },
  async 'del-media'(el) {
    if (!confirm(`„${el.dataset.file}“ löschen?`)) return;
    await api('DELETE', `/folders/${enc(el.dataset.name)}/media/${el.dataset.file.split('/').map(enc).join('/')}`);
    el.closest('.media').remove();
    toast('Gelöscht');
  },
  'add-rule'(el) {
    const preset = PRESETS[el.dataset.preset] || PRESETS.blank;
    const folder = folders.find((f) => f.name !== cfg.schedule.defaultFolder)?.name || folders[0]?.name || '';
    cfg.schedule.rules.push({ id: uid(), enabled: true, folder, dateFrom: null, dateTo: null, ...structuredClone(preset) });
    scheduleSave('schedule'); rerender();
  },
  'rule-move'(el) {
    const i = Number(el.dataset.i), j = i + Number(el.dataset.dir);
    const r = cfg.schedule.rules;
    if (j < 0 || j >= r.length) return;
    [r[i], r[j]] = [r[j], r[i]];
    scheduleSave('schedule'); rerender();
  },
  'rule-del'(el) {
    if (!confirm('Regel löschen?')) return;
    cfg.schedule.rules.splice(Number(el.dataset.i), 1);
    scheduleSave('schedule'); rerender();
  },
  'toggle-day'(el) {
    const r = cfg.schedule.rules[Number(el.dataset.i)];
    const d = Number(el.dataset.day);
    r.days = r.days?.includes(d) ? r.days.filter((x) => x !== d) : [...(r.days || []), d];
    el.classList.toggle('on');
    scheduleSave('schedule');
  },
  'set-pos'(el) {
    setPath(cfg, el.dataset.path, el.dataset.pos);
    el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el));
    scheduleSave('widgets');
  },
  'geo-pick'(el) {
    const r = $('#geo-results').results[Number(el.dataset.i)];
    Object.assign(cfg.widgets.weather, { lat: r.lat, lon: r.lon, locationName: r.name });
    scheduleSave('widgets'); rerender();
  },
  'list-add'(el) {
    getPath(cfg, el.dataset.list).push(TEMPLATES[el.dataset.tpl]());
    scheduleSave(el.dataset.list.split('.')[0]); rerender();
  },
  'list-del'(el) {
    getPath(cfg, el.dataset.list).splice(Number(el.dataset.i), 1);
    scheduleSave(el.dataset.list.split('.')[0]); rerender();
  },
  async 'cal-test'(el) {
    await flush();
    el.disabled = true;
    const out = $('#cal-test');
    out.textContent = 'Synchronisiere …';
    try {
      const r = await api('POST', '/calendar/sync');
      out.innerHTML = feedStatusHTML(r.feeds) + `<div>${r.events} Termine im Kalender – Anzeigen wurden aktualisiert ✓</div>`;
    } catch (e) { out.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    el.disabled = false;
  },
};

view.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT' || !ACTIONS[el.dataset.action]) return;
  e.preventDefault();
  try { await ACTIONS[el.dataset.action](el); } catch (err) { toast(err.message, 'error'); }
});

addEventListener('beforeunload', () => { if (pending.size) flush(); });
addEventListener('hashchange', async () => { await flush(); route(); });

// ------------------------------------------------------------------ Start
(async () => {
  cfg = await api('GET', '/config');
  const st = await api('GET', '/status');
  folders = st.folders;
  $('#foot-meta').textContent = `v${st.version} · ${st.tz}`;
  $('#user-name').textContent = st.user;
  $('#update-dot').hidden = !st.update;
  $('#logout').onclick = async () => {
    await flush();
    await fetch('/api/auth/logout', { method: 'POST' });
    location.href = '/login/';
  };
  route();
})();
