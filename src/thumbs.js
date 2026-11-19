// Vorschaubilder für die Verwaltung (WebP, gecacht in data/cache/thumbs)
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { DATA_DIR } from './store.js';

const DIR = path.join(DATA_DIR, 'cache', 'thumbs');
const pending = new Map();

export async function thumbnail(file, width = 400) {
  const st = await fs.stat(file);
  const w = Math.min(1200, Math.max(120, Math.round(width / 40) * 40));
  const name = crypto.createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}|${w}`).digest('hex') + '.webp';
  const out = path.join(DIR, name);
  try { await fs.access(out); return out; } catch { /* erzeugen */ }
  if (!pending.has(out)) {
    pending.set(out, (async () => {
      await fs.mkdir(DIR, { recursive: true });
      const tmp = `${out}.${process.pid}.tmp`;
      await sharp(file, { failOn: 'none' }).rotate().resize(w, w, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 }).toFile(tmp);
      await fs.rename(tmp, out);
    })().finally(() => pending.delete(out)));
  }
  await pending.get(out);
  return out;
}
