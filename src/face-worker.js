// Eigener Prozess für die Gesichtserkennung (TensorFlow.js/WASM + SSD-MobileNet).
// Läuft nur, solange Bilder zu analysieren sind, und beendet sich danach – der Speicher wird frei.
import path from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
const tf = faceapi.tf;
const MODEL_DIR = path.join(path.dirname(require.resolve('@vladmandic/face-api/package.json')), 'model');
const MAX = 800;            // Analyse-Auflösung (längste Kante)
const MIN_FACE = 0.0012;    // winzige Gesichter im Hintergrund ignorieren (Anteil an der Bildfläche)

sharp.concurrency(1);
let ready = null;
async function init() {
  ready ||= (async () => {
    await tf.setBackend('wasm');
    await tf.ready();
    await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODEL_DIR);
  })();
  return ready;
}

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const r4 = (v) => Math.round(v * 10000) / 10000;

/** Kein Gesicht gefunden → sharps „attention“-Strategie (Hauttöne, Kontrast, Sättigung) als Fokus. */
async function attentionFocus(file, w, h) {
  const tw = 320;
  const th = h > w ? 180 : 570; // Ausschnitt wie auf 16:9 (Hochkantbild) bzw. 9:16 (Querbild)
  const { info } = await sharp(file, { failOn: 'none' }).rotate()
    .resize(w, h, { fit: 'inside' })
    .resize(tw, th, { fit: 'cover', position: sharp.strategy.attention })
    .toBuffer({ resolveWithObject: true });
  const s = Math.max(tw / w, th / h); // Skalierung vor dem Zuschnitt
  return { x: clamp((info.attentionX ?? (w * s) / 2) / (w * s)), y: clamp((info.attentionY ?? (h * s) / 2) / (h * s)) };
}

async function analyze(file) {
  await init();
  const { data, info } = await sharp(file, { failOn: 'none' }).rotate()
    .resize(MAX, MAX, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const input = tf.tensor3d(data, [h, w, 3]);
  let dets;
  try {
    dets = await faceapi.detectAllFaces(input, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 20 }));
  } finally {
    input.dispose();
  }
  const faces = dets
    .map((d) => ({ x: d.box.x / w, y: d.box.y / h, w: d.box.width / w, h: d.box.height / h, s: d.score }))
    .filter((f) => f.w * f.h >= MIN_FACE);

  if (!faces.length) {
    const f = await attentionFocus(file, w, h).catch(() => ({ x: 0.5, y: 0.4 }));
    return { faces: 0, x: r4(f.x), y: r4(f.y), aspect: r4(w / h) };
  }

  // Bereich, der alle Gesichter umfasst (inkl. etwas Luft für Haare/Kinn)
  const x0 = clamp(Math.min(...faces.map((f) => f.x - f.w * 0.15)));
  const y0 = clamp(Math.min(...faces.map((f) => f.y - f.h * 0.35)));
  const x1 = clamp(Math.max(...faces.map((f) => f.x + f.w * 1.15)));
  const y1 = clamp(Math.max(...faces.map((f) => f.y + f.h * 1.25)));
  // Fokus: Mitte des Bereichs, leicht zu den größten Gesichtern gewichtet
  const area = faces.reduce((s, f) => s + f.w * f.h, 0);
  const wx = faces.reduce((s, f) => s + (f.x + f.w / 2) * f.w * f.h, 0) / area;
  const wy = faces.reduce((s, f) => s + (f.y + f.h / 2) * f.w * f.h, 0) / area;
  const cx = ((x0 + x1) / 2) * 0.6 + wx * 0.4;
  const cy = ((y0 + y1) / 2) * 0.6 + wy * 0.4;
  return {
    faces: faces.length, x: r4(cx), y: r4(cy), aspect: r4(w / h),
    box: { x: r4(x0), y: r4(y0), w: r4(x1 - x0), h: r4(y1 - y0) },
    rects: faces.slice(0, 12).map((f) => ({ x: r4(f.x), y: r4(f.y), w: r4(f.w), h: r4(f.h) })),
  };
}

process.on('message', async ({ id, file }) => {
  try {
    process.send({ id, result: await analyze(file) });
  } catch (e) {
    process.send({ id, error: e.message || String(e) });
  }
});
process.send({ ready: true });
