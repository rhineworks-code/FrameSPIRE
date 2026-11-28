// Speicherort der Bilder:
//   local – im Datenverzeichnis des Containers (data/media)
//   smb   – Samba-/Windows-Freigabe, wird vom Container selbst eingebunden (mount.cifs)
//   path  – beliebiger Pfad im Container, z. B. ein vom Host/Docker eingebundenes NAS-Volume
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR, getConfig } from './store.js';

const run = promisify(execFile);

export const LOCAL_ROOT = path.join(DATA_DIR, 'media');
const SMB_MOUNT = process.env.SMB_MOUNT_DIR || '/mnt/framespire-smb';
const SMB_TEST = `${SMB_MOUNT}-test`;
const PUID = Number(process.env.PUID || 1000);
const PGID = Number(process.env.PGID || 1000);
export const SMB_VERSIONS = ['3.1.1', '3.0', '2.1', '2.0', '1.0'];

// Systemordner von NAS/Windows, die nie als Bilderordner gelten
const IGNORED = /^(\.|@|#|\$)|^(System Volume Information|lost\+found)$/i;
export const isIgnoredName = (name) => IGNORED.test(name);

let status = { mode: 'local', ok: true, error: null, root: LOCAL_ROOT, label: 'Lokal (data/media)', checkedAt: Date.now() };
let mountedSig = null;
let busy = Promise.resolve();

export const storageStatus = () => ({ ...status });
export const mediaRoot = () => (status.ok ? status.root : null);
export const isReadOnly = () => getConfig().storage.mode !== 'local' && !!getConfig().storage.readOnly;
export const isLocal = () => getConfig().storage.mode === 'local';

const cleanSub = (p) => String(p || '').split(/[\\/]+/).filter((s) => s && s !== '.' && s !== '..').join('/');

/** "\\nas\Fotos", "//nas/Fotos", "smb://nas/Fotos" → { host, share } */
export function parseTarget(hostInput, shareInput) {
  let host = String(hostInput || '').trim().replace(/^smb:\/\//i, '').replace(/^[\\/]+/, '');
  let share = String(shareInput || '').trim().replace(/^[\\/]+|[\\/]+$/g, '');
  const parts = host.split(/[\\/]+/).filter(Boolean);
  host = parts.shift() || '';
  if (!share && parts.length) share = parts.shift();
  return { host, share };
}

const smbSig = (s) => JSON.stringify([s.smb.host, s.smb.share, s.smb.username, s.smb.password, s.smb.domain, s.smb.version, !!s.readOnly]);

function withTimeout(promise, ms, msg) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

async function isMounted(dir) {
  try {
    const mounts = await fs.readFile('/proc/mounts', 'utf8');
    const esc = dir.replace(/ /g, '\\040');
    return mounts.split('\n').some((l) => l.split(' ')[1] === esc);
  } catch { return false; }
}

function explain(err) {
  const msg = `${err.stderr || ''}\n${err.message || ''}`;
  if (/error\(19\)|No such device|filesystem not supported/i.test(msg)) return 'Der Kernel des Docker-Hosts unterstützt kein CIFS. Alternative: Freigabe auf dem Host einbinden und „Eigener Pfad“ wählen.';
  if (/Operation not permitted|error\(1\)\b|must be superuser|only root/i.test(msg)) return 'Keine Berechtigung zum Einbinden. Der Container braucht cap_add: SYS_ADMIN und DAC_READ_SEARCH (siehe docker-compose.yml).';
  if (/error\(13\)|Permission denied/i.test(msg)) return 'Zugriff verweigert – Benutzername/Passwort falsch oder keine Rechte auf die Freigabe.';
  if (/error\(2\)|No such file/i.test(msg)) return 'Freigabe nicht gefunden – Namen der Freigabe prüfen.';
  if (/error\(11[23]\)|error\(110\)|Host is down|No route|timed out|ETIMEDOUT/i.test(msg)) return 'Server nicht erreichbar – IP/Hostname prüfen und ob der NAS läuft.';
  if (/could not resolve|resolve address|error\(-?22\).*resolv/i.test(msg)) return 'Hostname nicht auflösbar – besser die IP-Adresse eintragen.';
  if (/error\(95\)|error\(22\)|Invalid argument|not supported/i.test(msg)) return 'Verbindung abgelehnt – andere SMB-Version probieren (z. B. 3.0 oder 2.1).';
  if (/spawn mount ENOENT|mount\.cifs.*not found/i.test(msg)) return 'mount.cifs fehlt im Container (Paket cifs-utils).';
  return (err.stderr || err.message || 'Unbekannter Fehler').toString().trim().split('\n')[0];
}

async function mountSmb(smb, target, readOnly) {
  const { host, share } = parseTarget(smb.host, smb.share);
  if (!host || !share) throw new Error('Bitte Server und Freigabe angeben.');
  await fs.mkdir(target, { recursive: true });

  const opts = [`vers=${SMB_VERSIONS.includes(smb.version) ? smb.version : '3.0'}`, `uid=${PUID}`, `gid=${PGID}`,
    'file_mode=0664', 'dir_mode=0775', 'iocharset=utf8', 'soft', 'nobrl', 'noserverino', readOnly ? 'ro' : 'rw'];
  let credFile = null;
  if (smb.username) {
    // Zugangsdaten über eine kurzlebige Datei, damit das Passwort nicht in der Prozessliste steht
    credFile = path.join(os.tmpdir(), `framespire-${process.pid}-${Date.now()}.cred`);
    const lines = [`username=${smb.username}`, `password=${smb.password || ''}`];
    if (smb.domain) lines.push(`domain=${smb.domain}`);
    await fs.writeFile(credFile, lines.join('\n') + '\n', { mode: 0o600 });
    opts.push(`credentials=${credFile}`);
  } else {
    opts.push('guest');
  }
  try {
    await run('mount', ['-t', 'cifs', `//${host}/${share}`, target, '-o', opts.join(',')], { timeout: 30000 });
  } catch (e) {
    throw new Error(explain(e));
  } finally {
    if (credFile) fs.rm(credFile, { force: true }).catch(() => {});
  }
}

async function unmount(target) {
  if (!(await isMounted(target))) return;
  try { await run('umount', [target], { timeout: 15000 }); } catch { await run('umount', ['-l', target]).catch(() => {}); }
}

async function assertDir(dir) {
  const st = await withTimeout(fs.stat(dir), 10000, 'Zeitüberschreitung beim Zugriff auf den Speicher.');
  if (!st.isDirectory()) throw new Error(`${dir} ist kein Ordner.`);
}

async function dirsIn(dir) {
  const ents = await withTimeout(fs.readdir(dir, { withFileTypes: true }), 10000, 'Zeitüberschreitung beim Lesen.');
  return ents.filter((e) => e.isDirectory() && !isIgnoredName(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b, 'de'));
}

async function canWrite(dir) {
  const f = path.join(dir, `.framespire-${Date.now()}`);
  try { await fs.writeFile(f, ''); await fs.rm(f); return true; } catch { return false; }
}

function labelFor(s) {
  if (s.mode === 'smb') {
    const { host, share } = parseTarget(s.smb.host, s.smb.share);
    const sub = cleanSub(s.smb.path);
    return `SMB //${host}/${share}${sub ? '/' + sub : ''}`;
  }
  if (s.mode === 'path') return `Pfad ${path.resolve(s.path || '/mnt/network')}`;
  return 'Lokal (data/media)';
}

async function applyNow(cfg) {
  const s = cfg.storage;
  const base = { mode: s.mode, label: labelFor(s), checkedAt: Date.now() };
  try {
    let root;
    if (s.mode === 'smb') {
      const sig = smbSig(s);
      if (sig !== mountedSig || !(await isMounted(SMB_MOUNT))) {
        await unmount(SMB_MOUNT);
        mountedSig = null;
        await mountSmb(s.smb, SMB_MOUNT, s.readOnly);
        mountedSig = sig;
      }
      root = path.join(SMB_MOUNT, cleanSub(s.smb.path));
      try { await assertDir(root); } catch (e) {
        throw new Error(e.code === 'ENOENT' ? 'Unterordner auf der Freigabe nicht gefunden.' : e.message);
      }
    } else {
      if (mountedSig) { await unmount(SMB_MOUNT); mountedSig = null; }
      if (s.mode === 'path') {
        root = path.resolve(s.path || '/mnt/network');
        try { await assertDir(root); } catch (e) {
          throw new Error(e.code === 'ENOENT' ? `Pfad ${root} existiert im Container nicht – ist das Volume eingebunden?` : e.message);
        }
      } else {
        root = LOCAL_ROOT;
        await fs.mkdir(root, { recursive: true });
        if (!(await dirsIn(root)).length) {
          await fs.mkdir(path.join(root, cfg.schedule.defaultFolder || 'Allgemein'), { recursive: true });
          await fixOwner(root, true);
        }
      }
    }
    status = { ...base, ok: true, error: null, root };
  } catch (e) {
    status = { ...base, ok: false, error: e.message, root: null };
    throw e;
  }
  return status;
}

/** Bindet den konfigurierten Speicher ein (serialisiert, damit sich Aufrufe nicht überholen). */
export function applyStorage(cfg = getConfig()) {
  const p = busy.then(() => applyNow(cfg));
  busy = p.catch(() => {});
  return p;
}

/** Testet Einstellungen, ohne den laufenden Betrieb zu verändern. */
export async function testStorage(s) {
  try {
    if (s.mode === 'local') return { ok: true, folders: await dirsIn(LOCAL_ROOT), writable: true };
    if (s.mode === 'path') {
      const root = path.resolve(s.path || '/mnt/network');
      try {
        return { ok: true, folders: await dirsIn(root), writable: s.readOnly ? null : await canWrite(root) };
      } catch (e) {
        return { ok: false, error: e.code === 'ENOENT' ? `Pfad ${root} existiert im Container nicht – ist das Volume eingebunden?` : e.message };
      }
    }
    const reuse = smbSig(s) === mountedSig && (await isMounted(SMB_MOUNT));
    const target = reuse ? SMB_MOUNT : SMB_TEST;
    if (!reuse) { await unmount(SMB_TEST); await mountSmb(s.smb, SMB_TEST, !!s.readOnly); }
    try {
      const root = path.join(target, cleanSub(s.smb.path));
      try {
        return { ok: true, folders: await dirsIn(root), writable: s.readOnly ? null : await canWrite(root) };
      } catch (e) {
        return { ok: false, error: e.code === 'ENOENT' ? 'Verbindung klappt, aber der Unterordner wurde nicht gefunden.' : e.message };
      }
    } finally {
      if (!reuse) await unmount(SMB_TEST);
    }
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Neu angelegte lokale Dateien gehören PUID:PGID statt root (wichtig für Freigaben des Hosts). */
export async function fixOwner(p, recursive = false) {
  if (!isLocal() || process.getuid?.() !== 0) return;
  try {
    await fs.chown(p, PUID, PGID);
    if (recursive) for (const e of await fs.readdir(p, { withFileTypes: true })) if (e.isDirectory()) await fixOwner(path.join(p, e.name), true);
  } catch { /* egal */ }
}

/** Überwacht Netzwerkspeicher und bindet nach einem NAS-Neustart automatisch neu ein. */
export function startStorageWatchdog(onChange) {
  setInterval(async () => {
    const s = getConfig().storage;
    if (s.mode === 'local') return;
    const before = status.ok;
    let healthy = false;
    try {
      if (s.mode === 'smb' && !(await isMounted(SMB_MOUNT))) throw new Error('nicht eingebunden');
      if (status.root) { await assertDir(status.root); healthy = true; }
    } catch { /* unten neu verbinden */ }
    if (!healthy) {
      try { await applyStorage(); console.log('[speicher] wieder verbunden'); } catch (e) { console.warn('[speicher]', e.message); }
    }
    if (before !== status.ok) onChange();
  }, 60_000).unref();
}
