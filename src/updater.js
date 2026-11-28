// Update aus der App: prüft auf GitHub, ob ein neues Docker-Image gebaut wurde,
// und stößt auf Wunsch den Updater-Container (Watchtower) an, der das Image zieht und FrameSPIRE neu startet.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR } from './store.js';

const run = promisify(execFile);
const REPO = process.env.UPDATE_REPO ?? 'rhineworks-code/FrameSPIRE';
const API = (process.env.UPDATE_API || 'https://api.github.com').replace(/\/$/, '');
const UPDATE_URL = process.env.UPDATE_URL || '';
const UPDATE_TOKEN = process.env.UPDATE_TOKEN || '';
const CHECK_HOURS = Number(process.env.UPDATE_CHECK_HOURS || 6);
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

export const current = { sha: process.env.APP_VERSION || 'dev', date: process.env.BUILD_DATE || null };
let latest = null;   // { sha, date, message, changes, behind, checkedAt }
let lastError = null;
let onAvailable = () => {};

const httpError = (status, message) => Object.assign(new Error(message), { status });
const configured = () => !!(UPDATE_URL && UPDATE_TOKEN);
const available = () => !!latest && current.sha !== 'dev' && latest.sha !== current.sha;

async function gh(p) {
  const r = await fetch(`${API}/repos/${REPO}${p}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'framespire-updater' },
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 404) throw new Error(`Repo ${REPO} nicht gefunden (öffentlich?)`);
  if (!r.ok) throw new Error(`GitHub antwortet mit ${r.status}`);
  return r.json();
}

/** Neueste Version = letzter erfolgreicher Image-Build auf main (nicht nur der letzte Commit). */
export async function check() {
  if (!REPO) return status();
  try {
    const runs = await gh('/actions/runs?branch=main&status=success&per_page=1');
    const run = runs.workflow_runs?.[0];
    if (!run) throw new Error('Noch kein fertiger Build gefunden');
    const wasAvailable = available() ? latest.sha : null;
    latest = { sha: run.head_sha, date: run.updated_at, message: (run.head_commit?.message || '').split('\n')[0], changes: [], behind: 0, checkedAt: new Date().toISOString() };
    if (available()) {
      try {
        const cmp = await gh(`/compare/${current.sha}...${latest.sha}`);
        latest.behind = cmp.ahead_by || 0;
        latest.changes = (cmp.commits || []).map((c) => c.commit.message.split('\n')[0]).reverse().slice(0, 15);
      } catch { latest.changes = [latest.message]; }
      if (wasAvailable !== latest.sha) onAvailable(status());
    }
    lastError = null;
  } catch (e) {
    lastError = e.message;
    console.warn('[update] Prüfung fehlgeschlagen:', e.message);
  }
  return status();
}

export function status() {
  return { current, latest, available: available(), configured: configured(), error: lastError, repo: REPO };
}

/** Sichert Einstellungen, Anmeldung und Bildausschnitte (ohne Bilder/Caches) nach data/backups. */
export async function backupSettings() {
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = path.join(BACKUP_DIR, `settings-${stamp}.tar.gz`);
  const items = [];
  for (const f of ['config.json', 'auth.json', 'focus-manual.json']) {
    try { await fs.access(path.join(DATA_DIR, f)); items.push(f); } catch { /* fehlt */ }
  }
  if (!items.length) return null;
  await run('tar', ['czf', file, '-C', DATA_DIR, ...items], { timeout: 30000 });
  const old = (await fs.readdir(BACKUP_DIR)).filter((n) => n.startsWith('settings-')).sort().reverse().slice(5);
  for (const n of old) await fs.rm(path.join(BACKUP_DIR, n), { force: true });
  return path.basename(file);
}

/** Updater anstoßen. Die App wird dabei neu gestartet – die Antwort kommt evtl. nie an. */
export async function apply() {
  if (!configured()) throw httpError(409, 'Der Updater ist noch nicht eingerichtet – einmal ./update.sh auf dem Server ausführen (siehe README → Update).');
  try { await backupSettings(); } catch (e) { throw httpError(500, `Sicherung vor dem Update fehlgeschlagen: ${e.message}`); }
  console.log(`[update] Starte Update ${current.sha.slice(0, 7)} → ${latest ? latest.sha.slice(0, 7) : '?'}`);
  const call = (method) => fetch(`${UPDATE_URL.replace(/\/$/, '')}/v1/update`, {
    method, headers: { Authorization: `Bearer ${UPDATE_TOKEN}` }, signal: AbortSignal.timeout(5000),
  });
  try {
    let r = await call('POST');
    if (r.status === 405) r = await call('GET');
    if (r.status === 401 || r.status === 403) throw httpError(502, 'Der Updater lehnt das Token ab (UPDATE_TOKEN in .env prüfen).');
    if (!r.ok) throw httpError(502, `Der Updater meldet Fehler ${r.status}.`);
    return { started: true, finished: true }; // schnell fertig = nichts zu tun oder sehr schnell
  } catch (e) {
    if (e.status) throw e;
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return { started: true }; // läuft – FrameSPIRE startet gleich neu
    throw httpError(502, `Updater nicht erreichbar (${e.cause?.code || e.message}).`);
  }
}

export function startUpdateChecks(callback) {
  onAvailable = callback;
  if (!REPO) return;
  setTimeout(check, 20_000).unref();
  setInterval(check, Math.max(1, CHECK_HOURS) * 3600_000).unref();
}
