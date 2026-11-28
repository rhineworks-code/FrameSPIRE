// Konfiguration: liegt als JSON in DATA_DIR/config.json, wird atomar geschrieben.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || '/data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

export const DEFAULT_CONFIG = {
  storage: {
    mode: 'local',             // local | smb | path
    readOnly: false,           // bei Netzwerkspeicher: nichts hochladen/löschen
    recursive: false,          // Bilder aus Unterordnern einbeziehen (z. B. Foto-Archiv nach Jahren)
    smb: { host: '', share: '', path: '', username: '', password: '', domain: '', version: '3.0' },
    path: '/mnt/network',
  },
  slideshow: {
    interval: 20,              // Sekunden pro Bild
    transition: 'fade',        // fade | zoom | slide | none
    transitionDuration: 1.5,   // Sekunden
    fit: 'smart',              // smart | cover | contain
    blurBackground: true,      // unscharfer Hintergrund bei "contain"
    portraitFill: true,        // Hochkant-Bilder bildschirmfüllend, Ausschnitt nach Gesichtern
    faceFocus: true,           // Gesichtserkennung für den Bildausschnitt
    kenBurns: true,            // langsamer Zoom/Schwenk
    shuffle: true,
  },
  schedule: {
    defaultFolder: 'Allgemein',
    override: null,            // Ordnername = manuell fixiert, null = automatisch
    rules: [],                 // { id, enabled, folder, days:[0..6], from, to, dateFrom?, dateTo? }
  },
  widgets: {
    clock: { enabled: true, position: 'bottom-left', size: 'l', showSeconds: false, showDate: true, showGreeting: false },
    weather: { enabled: true, position: 'top-right', size: 'm', locationName: 'Berlin', lat: 52.52, lon: 13.405, forecastDays: 4 },
    calendar: { enabled: true, position: 'top-left', size: 'm', showMonth: true, daysAhead: 7, maxEvents: 6, refreshMinutes: 2, icsUrls: [], localEvents: [] },
    countdown: { enabled: false, position: 'bottom-right', size: 'm', items: [] },
    note: { enabled: false, position: 'bottom-center', size: 'm', text: 'Willkommen zu Hause!' },
    radio: {
      enabled: false, position: 'bottom-center', size: 'm',
      favorites: ['hr3', 'ffh', 'youfm', 'bob', 'hr1', 'planet', 'swr3', '1live', 'dlf', 'egofm'],
      custom: [],          // eigene Sender { id, name, url, short, color, favicon }
      current: 'hr3', playing: false, volume: 0.6,
      stopAtNight: true,   // im Nachtmodus stumm
      showTitle: true,     // aktuellen Songtitel zeigen
    },
  },
  display: {
    theme: 'glass',            // glass | minimal | solid
    widgetScale: 1,
    nightMode: { enabled: false, from: '23:00', to: '06:00', dim: 0.85 },
  },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Tiefes Zusammenführen; Arrays werden ersetzt, nicht gemischt. */
export function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = isObj(v) && isObj(base?.[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

let config;
let version = Date.now();
const listeners = new Set();

export async function initStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = JSON.parse(await fs.readFile(CONFIG_FILE, 'utf8'));
    config = deepMerge(DEFAULT_CONFIG, raw);
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('[config] Datei unlesbar, nutze Standardwerte:', e.message);
    config = structuredClone(DEFAULT_CONFIG);
    await persist();
  }
}

async function persist() {
  const tmp = CONFIG_FILE + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(config, null, 2), { mode: 0o600 }); // enthält ggf. SMB-Passwort
  await fs.rename(tmp, CONFIG_FILE);
}

export const getConfig = () => config;
export const getVersion = () => version;

export async function updateConfig(mutator) {
  const draft = structuredClone(config);
  const result = mutator(draft);
  config = result ?? draft;
  await persist();
  touch();
  return config;
}

/** Signalisiert allen Anzeigen, dass sich etwas geändert hat. */
export function touch() {
  version = Date.now();
  for (const fn of listeners) fn(version);
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const newId = () => crypto.randomUUID().slice(0, 8);
