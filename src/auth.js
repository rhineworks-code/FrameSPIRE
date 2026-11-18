// Optionaler Passwortschutz für die Verwaltung (HTTP Basic Auth).
// Aktiv, sobald ADMIN_PASSWORD gesetzt ist. Die Anzeige selbst bleibt offen.
import crypto from 'node:crypto';

const USER = process.env.ADMIN_USER || 'admin';
const PASS = process.env.ADMIN_PASSWORD || '';

const safeEqual = (a, b) => {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

export const authEnabled = !!PASS;

export function requireAdmin(req, res, next) {
  if (!PASS) return next();
  const header = req.headers.authorization || '';
  if (header.startsWith('Basic ')) {
    const [user, ...rest] = Buffer.from(header.slice(6), 'base64').toString('utf8').split(':');
    if (safeEqual(user, USER) && safeEqual(rest.join(':'), PASS)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="WallFrame Verwaltung", charset="UTF-8"');
  res.status(401).send('Anmeldung erforderlich');
}
