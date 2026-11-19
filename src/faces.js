// Fokuspunkte für Bilder: automatisch (Gesichtserkennung) oder manuell gesetzt.
//   data/cache/focus.json   – automatische Ergebnisse (Schlüssel: Pfad + Größe + Änderungszeit)
//   data/focus-manual.json  – manuell gesetzte Punkte (Schlüssel: Ordner/Datei)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, getConfig } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.join(DATA_DIR, 'cache', 'focus.json');
const MANUAL_FILE = path.join(DATA_DIR, 'focus-manual.json');
const ENABLED_ENV = process.env.FACE_DETECTION !== 'false';
const IDLE_MS = 60_000;

let auto = {};
let manual = {};
const queue = [];
const queued = new Set();
let worker = null;
let workerIdle = null;
let current = null;
let stats = { done: 0, failed: 0 };
let onUpdate = () => {};
let notifyTimer = null;

const keyOf = (file, m) => `${file}|${m.size}|${m.mtime}`;
export const enabled = () => ENABLED_ENV && getConfig().slideshow.faceFocus !== false;

export async function initFaces(callback) {
  onUpdate = callback;
  try { auto = JSON.parse(await fs.readFile(CACHE_FILE, 'utf8')); } catch { auto = {}; }
  try { manual = JSON.parse(await fs.readFile(MANUAL_FILE, 'utf8')); } catch { manual = {}; }
  if (!ENABLED_ENV) console.log('[gesichter] deaktiviert (FACE_DETECTION=false)');
}

let saveTimer = null;
function saveAutoSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await fs.writeFile(CACHE_FILE + '.tmp', JSON.stringify(auto));
    await fs.rename(CACHE_FILE + '.tmp', CACHE_FILE);
  }, 3000);
}

/** Anzeigen gebündelt benachrichtigen (höchstens alle 5 s). */
function notifySoon() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => { notifyTimer = null; onUpdate(); }, 5000);
}

/** Fokus-Daten für ein Medienelement (manuell vor automatisch). Fehlende werden zur Analyse eingereiht. */
export function focusFor(folder, file, m, analyze = true) {
  if (m.type !== 'image') return null;
  const man = manual[`${folder}/${m.name}`];
  const a = auto[keyOf(file, m)];
  if (!a && analyze && enabled()) enqueue(file, m);
  if (man) return { ...(a || {}), x: man.x, y: man.y, manual: true };
  return a ? { ...a } : null;
}

function enqueue(file, m) {
  const key = keyOf(file, m);
  if (queued.has(key)) return;
  queued.add(key);
  queue.push({ key, file });
  pump();
}

function startWorker() {
  worker = fork(path.join(__dirname, 'face-worker.js'), [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  worker.on('message', (msg) => {
    if (msg.ready || !current || msg.id !== current.key) return;
    const job = current;
    current = null;
    queued.delete(job.key);
    if (msg.result) { auto[job.key] = msg.result; stats.done++; saveAutoSoon(); notifySoon(); }
    else { auto[job.key] = { error: true, x: 0.5, y: 0.5 }; stats.failed++; console.warn('[gesichter]', path.basename(job.file), msg.error); }
    pump();
  });
  worker.on('exit', (code) => {
    worker = null;
    if (current) { // abgestürzt: Bild überspringen
      auto[current.key] = { error: true, x: 0.5, y: 0.5 };
      queued.delete(current.key);
      current = null;
      stats.failed++;
      if (code) console.warn(`[gesichter] Analyse-Prozess beendet (Code ${code}) – Bild übersprungen`);
      pump();
    }
  });
}

function pump() {
  clearTimeout(workerIdle);
  if (current) return;
  if (!queue.length || !enabled()) {
    if (!queue.length && worker) workerIdle = setTimeout(() => worker?.kill(), IDLE_MS);
    return;
  }
  if (!worker) startWorker();
  current = queue.shift();
  worker.send({ id: current.key, file: current.file });
}

export function faceStatus() {
  return { enabled: enabled(), available: ENABLED_ENV, queue: queue.length + (current ? 1 : 0), done: stats.done, failed: stats.failed, cached: Object.keys(auto).length };
}

async function saveManual() {
  await fs.writeFile(MANUAL_FILE + '.tmp', JSON.stringify(manual, null, 1));
  await fs.rename(MANUAL_FILE + '.tmp', MANUAL_FILE);
}

export async function setManualFocus(folder, name, point) {
  const k = `${folder}/${name}`;
  if (point) manual[k] = { x: Math.min(1, Math.max(0, Number(point.x))), y: Math.min(1, Math.max(0, Number(point.y))) };
  else delete manual[k];
  await saveManual();
}

/** Manuelle Punkte beim Umbenennen eines Ordners mitnehmen. */
export async function renameFolderFocus(from, to) {
  let changed = false;
  for (const k of Object.keys(manual)) {
    if (k.startsWith(from + '/')) { manual[to + k.slice(from.length)] = manual[k]; delete manual[k]; changed = true; }
  }
  if (changed) await saveManual();
}

/** Erneut analysieren (z. B. nach einem Update des Modells). */
export async function resetAutoFocus() {
  auto = {};
  stats = { done: 0, failed: 0 };
  saveAutoSoon();
}
