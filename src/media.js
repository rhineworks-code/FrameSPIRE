// Ordner = Unterverzeichnisse von DATA_DIR/media. Dateien können auch direkt
// (z. B. per SMB/NFS) dort abgelegt werden – der Server liest live.
import fs from 'node:fs/promises';
import path from 'node:path';
import { MEDIA_DIR } from './store.js';

export const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];
export const VIDEO_EXT = ['.mp4', '.webm', '.m4v'];

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function mediaType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

export function safeName(name) {
  if (typeof name !== 'string') return null;
  const n = name.trim().normalize('NFC');
  if (!n || n.length > 80 || n.startsWith('.') || /[\/\\\0<>:"|?*\x00-\x1f]/.test(n)) return null;
  return n;
}

export function safeFileName(name) {
  const base = path.basename(String(name)).normalize('NFC').replace(/[\/\\\0<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+/, '');
  return base.slice(-150) || `datei-${Date.now()}`;
}

export function folderPath(name) {
  const n = safeName(name);
  if (!n) throw new HttpError(400, 'Ungültiger Ordnername');
  return path.join(MEDIA_DIR, n);
}

export async function folderExists(name) {
  try { return (await fs.stat(folderPath(name))).isDirectory(); } catch { return false; }
}

export async function listFolderNames() {
  const ents = await fs.readdir(MEDIA_DIR, { withFileTypes: true });
  return ents.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'de'));
}

export async function listMedia(folder) {
  const dir = folderPath(folder);
  let ents;
  try { ents = await fs.readdir(dir, { withFileTypes: true }); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const out = [];
  for (const e of ents) {
    if (!e.isFile() || e.name.startsWith('.')) continue;
    const type = mediaType(e.name);
    if (!type) continue;
    const st = await fs.stat(path.join(dir, e.name));
    out.push({
      name: e.name, type, size: st.size, mtime: Math.round(st.mtimeMs),
      url: `/media/${encodeURIComponent(folder)}/${encodeURIComponent(e.name)}`,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
}

export async function listFolders() {
  const names = await listFolderNames();
  return Promise.all(names.map(async (name) => {
    const media = await listMedia(name);
    return {
      name,
      count: media.length,
      images: media.filter((m) => m.type === 'image').length,
      videos: media.filter((m) => m.type === 'video').length,
      bytes: media.reduce((s, m) => s + m.size, 0),
      cover: media.find((m) => m.type === 'image')?.url ?? null,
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
