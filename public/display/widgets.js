// Widgets für die Anzeige. Jedes Widget: (element, config) => { destroy() }
import * as radioPlayer from './radio.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

// WMO-Wettercodes → [Tag-Icon, Nacht-Icon, Text]
const WMO = {
  0: ['☀️', '🌙', 'Klar'], 1: ['🌤️', '🌙', 'Überwiegend klar'], 2: ['⛅', '☁️', 'Teilweise bewölkt'], 3: ['☁️', '☁️', 'Bedeckt'],
  45: ['🌫️', '🌫️', 'Nebel'], 48: ['🌫️', '🌫️', 'Reifnebel'],
  51: ['🌦️', '🌧️', 'Leichter Niesel'], 53: ['🌦️', '🌧️', 'Niesel'], 55: ['🌧️', '🌧️', 'Starker Niesel'],
  56: ['🌧️', '🌧️', 'Gefrierender Niesel'], 57: ['🌧️', '🌧️', 'Gefrierender Niesel'],
  61: ['🌦️', '🌧️', 'Leichter Regen'], 63: ['🌧️', '🌧️', 'Regen'], 65: ['🌧️', '🌧️', 'Starker Regen'],
  66: ['🌧️', '🌧️', 'Gefrierender Regen'], 67: ['🌧️', '🌧️', 'Gefrierender Regen'],
  71: ['🌨️', '🌨️', 'Leichter Schneefall'], 73: ['🌨️', '🌨️', 'Schneefall'], 75: ['❄️', '❄️', 'Starker Schneefall'], 77: ['🌨️', '🌨️', 'Schneegriesel'],
  80: ['🌦️', '🌧️', 'Regenschauer'], 81: ['🌧️', '🌧️', 'Regenschauer'], 82: ['⛈️', '⛈️', 'Heftige Schauer'],
  85: ['🌨️', '🌨️', 'Schneeschauer'], 86: ['❄️', '❄️', 'Schneeschauer'],
  95: ['⛈️', '⛈️', 'Gewitter'], 96: ['⛈️', '⛈️', 'Gewitter mit Hagel'], 99: ['⛈️', '⛈️', 'Gewitter mit Hagel'],
};
/** Gut lesbare Schriftfarbe (hell/dunkel) für eine Hintergrundfarbe. */
function textOn(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(hex || ''));
  if (!m) return '#fff';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff';
}
const DEFAULT_COLOR = '#7cc4ff';

const wmo = (code, isDay = true) => { const w = WMO[code] || ['🌡️', '🌡️', '–']; return { icon: isDay ? w[0] : w[1], text: w[2] }; };
const deg = (v) => (v == null ? '–' : `${Math.round(v)}°`);

function every(ms, fn) { fn(); const id = setInterval(fn, ms); return () => clearInterval(id); }

// ------------------------------------------------------------------ Uhr
function clock(el, c) {
  const greet = (h) => (h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 14 ? 'Mahlzeit' : h < 18 ? 'Guten Tag' : h < 22 ? 'Guten Abend' : 'Gute Nacht');
  let last = '';
  const stop = every(1000, () => {
    const n = new Date();
    const key = `${n.getHours()}:${n.getMinutes()}:${c.showSeconds ? n.getSeconds() : ''}`;
    if (key === last) return;
    last = key;
    el.innerHTML = `
      ${c.showGreeting ? `<div class="greeting">${greet(n.getHours())}</div>` : ''}
      <div class="time">${pad(n.getHours())}:${pad(n.getMinutes())}${c.showSeconds ? `<span class="sec">${pad(n.getSeconds())}</span>` : ''}</div>
      ${c.showDate ? `<div class="date">${n.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: c.showYear ? 'numeric' : undefined })}</div>` : ''}`;
  });
  return { destroy: stop };
}

// ------------------------------------------------------------------ Wetter
function weather(el, c) {
  el.innerHTML = '<div class="muted small">Wetter wird geladen …</div>';
  const stop = every(10 * 60 * 1000, async () => {
    try {
      const r = await fetch('/api/weather', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const w = await r.json();
      const cur = wmo(w.current.code, w.current.isDay);
      const days = w.daily.slice(1, 1 + Math.min(6, Number(c.forecastDays) || 0));
      el.innerHTML = `
        ${c.locationName ? `<div class="place">${esc(c.locationName)}</div>` : ''}
        <div class="now">
          <div class="icon">${cur.icon}</div>
          <div>
            <div class="temp">${deg(w.current.temp)}</div>
          </div>
          <div>
            <div class="label">${cur.text}</div>
            <div class="meta">Gefühlt ${deg(w.current.feels)} · ${deg(w.daily[0]?.max)} / ${deg(w.daily[0]?.min)}</div>
            <div class="meta">💧 ${w.current.humidity ?? '–'} % · 💨 ${Math.round(w.current.wind ?? 0)} km/h</div>
          </div>
        </div>
        ${days.length ? `<div class="forecast">${days.map((d) => {
          const x = wmo(d.code);
          const name = new Date(d.date + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');
          return `<div class="day"><div class="muted">${name}</div><div class="d-icon">${x.icon}</div><div>${deg(d.max)} <span class="d-min">${deg(d.min)}</span></div></div>`;
        }).join('')}</div>` : ''}`;
    } catch {
      if (!el.querySelector('.now')) el.innerHTML = '<div class="muted small">Wetter nicht verfügbar</div>';
    }
  });
  return { destroy: stop };
}

// ------------------------------------------------------------------ Kalender
function calendar(el, c) {
  let data = null;
  const render = () => {
    const now = new Date();
    const today = startOfDay(now);
    const events = (data?.events || []).map((e) => ({ ...e, s: new Date(e.start), e: new Date(e.end) }));
    let html = '';

    if (c.showMonth) {
      const first = new Date(today.getFullYear(), today.getMonth(), 1);
      const gridStart = new Date(first); gridStart.setDate(1 - ((first.getDay() + 6) % 7));
      const marked = new Map(); // Tag → Farben der Personen mit Terminen
      for (const e of events) {
        for (let d = startOfDay(e.s); d < e.e; d.setDate(d.getDate() + 1)) {
          const k = d.toDateString();
          if (!marked.has(k)) marked.set(k, new Set());
          marked.get(k).add(e.color || DEFAULT_COLOR);
        }
      }
      html += `<div class="month-title">${today.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</div><div class="grid">`;
      html += ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="wd">${d}</div>`).join('');
      const weeks = Math.ceil((((first.getDay() + 6) % 7) + new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()) / 7);
      for (let i = 0; i < weeks * 7; i++) {
        const d = new Date(gridStart); d.setDate(gridStart.getDate() + i);
        const cls = ['c', d.getMonth() !== today.getMonth() && 'other', sameDay(d, today) && 'today',
          (d.getDay() === 0 || d.getDay() === 6) && 'we'].filter(Boolean).join(' ');
        const colors = [...(marked.get(d.toDateString()) || [])].slice(0, 3);
        const dots = colors.length ? `<span class="dots">${colors.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span>` : '';
        html += `<div class="${cls}">${d.getDate()}${dots}</div>`;
      }
      html += '</div>';
    }

    const limit = new Date(today); limit.setDate(limit.getDate() + (Number(c.daysAhead) || 7));
    const upcoming = events.filter((e) => e.e > now && e.s < limit).slice(0, Number(c.maxEvents) || 6);
    if (Number(c.maxEvents) > 0) {
      html += '<div class="list">';
      if (!upcoming.length) html += `<div class="none">${data ? 'Keine anstehenden Termine' : 'Termine werden geladen …'}</div>`;
      let lastGroup = '';
      for (const e of upcoming) {
        const day = e.s < today ? today : startOfDay(e.s);
        const diff = Math.round((day - today) / 864e5);
        const group = diff === 0 ? 'Heute' : diff === 1 ? 'Morgen'
          : day.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'short' });
        if (group !== lastGroup) { html += `<div class="group">${group}</div>`; lastGroup = group; }
        const time = `${pad(e.s.getHours())}:${pad(e.s.getMinutes())}`;
        const color = e.color || DEFAULT_COLOR;
        const badge = e.short
          ? `<span class="who" style="background:${esc(color)};color:${textOn(color)}" title="${esc(e.source)}">${esc(e.short)}</span>`
          : `<span class="who none" style="border-color:${esc(color)}">${e.icon || '•'}</span>`;
        html += `<div class="ev">${badge}${e.allDay ? '' : `<span class="t">${time}</span>`}<span class="n">${e.icon && e.short ? e.icon + ' ' : ''}${esc(e.title)}</span></div>`;
      }
      html += '</div>';
    }
    el.innerHTML = html;
  };
  const fetchNow = async () => {
    try {
      const r = await fetch('/api/calendar', { cache: 'no-store' });
      if (r.ok) { data = await r.json(); render(); }
    } catch { /* später erneut */ }
  };
  const stopRender = every(60 * 1000, render);
  const stopFetch = every(Math.max(1, Number(c.refreshMinutes) || 2) * 60 * 1000, fetchNow);
  return { destroy: () => { stopRender(); stopFetch(); }, refresh: fetchNow, key: 'calendar' };
}

// ------------------------------------------------------------------ Countdown
function countdown(el, c) {
  const stop = every(60 * 1000, () => {
    const today = startOfDay(new Date());
    const items = (c.items || []).filter((i) => i.title && i.date).map((i) => {
      let target = startOfDay(new Date(i.date + 'T00:00'));
      if (i.yearly) { target.setFullYear(today.getFullYear()); if (target < today) target.setFullYear(today.getFullYear() + 1); }
      return { ...i, days: Math.round((target - today) / 864e5) };
    }).filter((i) => i.days >= 0).sort((a, b) => a.days - b.days);
    el.innerHTML = items.length
      ? items.map((i) => `<div class="item"><span class="num">${i.days === 0 ? '🎉' : i.days}</span><span>${i.days === 0 ? 'Heute: ' : i.days === 1 ? 'Tag bis ' : 'Tage bis '}${esc(i.title)}</span></div>`).join('')
      : '<div class="muted small">Kein Countdown eingerichtet</div>';
  });
  return { destroy: stop };
}

// ------------------------------------------------------------------ Radio
function radio(el, c) {
  el.innerHTML = `
    <div class="r-head">
      <span class="r-logo"></span>
      <div class="r-info"><div class="r-name"></div><div class="r-title"><span></span></div></div>
      <span class="r-eq"><i></i><i></i><i></i><i></i></span>
    </div>
    <div class="r-ctrl">
      <button data-a="prev" aria-label="Vorheriger Sender">⏮</button>
      <button data-a="toggle" class="r-play" aria-label="Abspielen/Pause">▶</button>
      <button data-a="next" aria-label="Nächster Sender">⏭</button>
      <span class="r-vol"><button data-a="vol-" aria-label="Leiser">−</button><span class="r-bar"><i></i></span><button data-a="vol+" aria-label="Lauter">+</button></span>
    </div>
    <div class="r-hint" hidden>Zum Abspielen tippen</div>`;
  const $ = (s) => el.querySelector(s);
  let vol = 0.6;
  let volTimer;
  let volPending = false; // eigene Änderung unterwegs → nicht vom Server-Stand überschreiben lassen

  const unsub = radioPlayer.subscribe((s) => {
    const st = s.station;
    const playing = !!s.cfg?.playing;
    if (!volPending) vol = s.cfg?.volume ?? vol;
    const logo = $('.r-logo');
    logo.textContent = st?.favicon ? '' : (st?.short || '📻');
    logo.style.background = st?.favicon ? `center/cover no-repeat url("${st.favicon}") #fff` : (st?.color || '#444');
    logo.style.color = textOn(st?.color);
    $('.r-name').textContent = st ? st.name : 'Radio';
    const title = c.showTitle !== false && s.title ? s.title : (st?.genre || '');
    const t = $('.r-title span');
    if (t.textContent !== title) {
      t.textContent = title;
      t.parentElement.classList.toggle('scroll', t.scrollWidth > t.parentElement.clientWidth + 4);
    }
    $('.r-play').textContent = playing ? '⏸' : '▶';
    el.dataset.status = s.night && s.cfg?.stopAtNight && playing ? 'night' : playing ? s.status : 'idle';
    $('.r-hint').hidden = s.status !== 'blocked';
    $('.r-bar i').style.width = `${Math.round(vol * 100)}%`;
  });

  el.addEventListener('click', (e) => {
    const a = e.target.closest('button')?.dataset.a;
    radioPlayer.unlock();
    if (!a) return;
    if (a === 'vol+' || a === 'vol-') {
      vol = Math.min(1, Math.max(0, Math.round((vol + (a === 'vol+' ? 0.1 : -0.1)) * 10) / 10));
      $('.r-bar i').style.width = `${Math.round(vol * 100)}%`;
      volPending = true;
      clearTimeout(volTimer);
      volTimer = setTimeout(async () => {
        await radioPlayer.control('volume', { volume: vol });
        volPending = false;
      }, 250);
      return;
    }
    radioPlayer.control(a);
  });
  return { destroy: unsub };
}

// ------------------------------------------------------------------ Notiz
function note(el, c) {
  el.textContent = c.text || '';
  return { destroy() {} };
}

export const WIDGETS = { clock, weather, calendar, countdown, note, radio };
export const WIDGET_ORDER = ['clock', 'weather', 'calendar', 'countdown', 'radio', 'note'];
