// Ordner = Unterverzeichnisse des gewählten Speicherorts (lokal, SMB oder eigener Pfad).
// Dateien können auch direkt dort abgelegt werden – der Server liest live (mit kurzem Cache).
import fs from 'node:fs/promises';
import path from 'node:path';
import { getConfig } from './store.js';
import { mediaRoot, isIgnoredName, storageStatus } from './storage.js';
import { focusFor } from './faces.js';

export const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];
export const VIDEO_EXT = ['.mp4', '.webm', '.m4v'];
const CACHE_TTL = 30 * 1000;
const MAX_DEPTH = 6;
const cache = new Map();

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function clearMediaCache() { cache.clear(); }

export function mediaType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

export function safeName(name) {
  if (typeof name !== 'string') return null;
  const n = name.trim().normalize('NFC');
  if (!n || n.length > 80 || isIgnoredName(n) || /[\/\\\0<>:"|?*\x00-\x1f]/.test(n)) return null;
  return n;
}

export function safeFileName(name) {
  const base = path.basename(String(name)).normalize('NFC').replace(/[\/\\\0<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+/, '');
  return base.slice(-150) || `datei-${Date.now()}`;
}

function root() {
  const r = mediaRoot();
  if (!r) throw new HttpError(503, `Speicher nicht erreichbar: ${storageStatus().error || 'unbekannt'}`);
  return r;
}

export function folderPath(name) {
  const n = safeName(name);
  if (!n) throw new HttpError(400, 'Ungültiger Ordnername');
  return path.join(root(), n);
}

/** Datei innerhalb eines Ordners (auch in Unterordnern), gegen Pfad-Ausbrüche geschützt. */
export function filePath(folder, rel) {
  const dir = folderPath(folder);
  const full = path.resolve(dir, String(rel));
  if (!full.startsWith(dir + path.sep)) throw new HttpError(400, 'Ungültiger Dateipfad');
  if (full.slice(dir.length + 1).split(path.sep).some((seg) => isIgnoredName(seg))) throw new HttpError(404, 'Nicht gefunden');
  return full;
}

export async function folderExists(name) {
  try { return (await fs.stat(folderPath(name))).isDirectory(); } catch { return false; }
}

export async function listFolderNames() {
  const r = mediaRoot();
  if (!r) return [];
  try {
    const ents = await fs.readdir(r, { withFileTypes: true });
    return ents.filter((e) => e.isDirectory() && !isIgnoredName(e.name)).map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, 'de'));
  } catch (e) {
    console.warn('[medien] Speicher nicht lesbar:', e.message);
    return [];
  }
}

async function walk(dir, rel, depth, recursive, out) {
  const ents = await fs.readdir(dir, { withFileTypes: true });
  for (const e of ents) {
    if (isIgnoredName(e.name)) continue;  // u. a. Synology-Thumbnails (@eaDir), Papierkorb (#recycle)
    const relPath = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (recursive && depth < MAX_DEPTH) await walk(path.join(dir, e.name), relPath, depth + 1, recursive, out);
      continue;
    }
    if (!e.isFile() && !e.isSymbolicLink()) continue;
    const type = mediaType(e.name);
    if (!type) continue;
    try {
      const st = await fs.stat(path.join(dir, e.name));
      out.push({ name: relPath, type, size: st.size, mtime: Math.round(st.mtimeMs), url: '', file: path.join(dir, e.name) });
    } catch { /* Datei verschwunden */ }
  }
}

/** analyze: fehlende Fokuspunkte zur Gesichtserkennung einreihen (nur für Ordner, die gezeigt/geöffnet werden). */
export async function listMedia(folder, { fresh = false, analyze = true } = {}) {
  const list = await listRaw(folder, fresh);
  return list.map(({ file, ...m }) => ({ ...m, focus: focusFor(folder, file, m, analyze), thumb: m.type === 'image' ? m.url.replace(/^\/media\//, '/thumb/') : null }));
}

async function listRaw(folder, fresh) {
  const dir = folderPath(folder);
  const recursive = !!getConfig().storage.recursive;
  const key = `${dir}|${recursive}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.t < CACHE_TTL) return hit.list;

  const out = [];
  try { await walk(dir, '', 0, recursive, out); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  for (const m of out) m.url = `/media/${encodeURIComponent(folder)}/${m.name.split('/').map(encodeURIComponent).join('/')}`;
  out.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  cache.set(key, { t: Date.now(), list: out });
  return out;
}

export async function listFolders() {
  const names = await listFolderNames();
  return Promise.all(names.map(async (name) => {
    let media = [];
    try { media = await listMedia(name, { analyze: false }); } catch { /* unlesbar */ }
    return {
      name,
      count: media.length,
      images: media.filter((m) => m.type === 'image').length,
      videos: media.filter((m) => m.type === 'video').length,
      bytes: media.reduce((s, m) => s + m.size, 0),
      cover: media.find((m) => m.type === 'image')?.thumb ?? null,
    };
  }));
}

export async function uniqueFileName(dir, name) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = name;
  for (let i = 1; ; i++) {
    try { await fs.access(path.join(dir, candidate)); candidate = `${stem}-${i}${ext}`; } catch { return candidate; }
  }
}
