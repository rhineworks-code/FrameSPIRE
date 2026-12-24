// Anmeldung & Zugriffsschutz
//
// Rollen:
//   admin   – Verwaltung + Anzeige (Anmeldung mit Benutzername/Passwort)
//   display – nur Anzeige (Bilderrahmen-Geräte; per Geräte-Link oder Anmeldung)
//
// Sitzungen sind HMAC-signierte Cookies (zustandslos, überstehen Neustarts).
// Geheimnisse liegen in DATA_DIR/auth.json (Rechte 600), getrennt von config.json.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './store.js';

const FILE = path.join(DATA_DIR, 'auth.json');
const COOKIE = 'wf_auth';
const ENV_USER = process.env.ADMIN_USER || '';
const ENV_PASS = process.env.ADMIN_PASSWORD || '';

const DAY = 864e5;
const ADMIN_SHORT = 12 * 3600e3;     // ohne „angemeldet bleiben“
const ADMIN_LONG = 30 * DAY;         // mit „angemeldet bleiben“
const DISPLAY_TTL = 365 * DAY;       // Bilderrahmen-Geräte

let auth;
let setupCode = null;

const rand = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

// ------------------------------------------------------------------ Passwörter (scrypt)
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(pw, stored) {
  if (!stored?.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

const safeEqual = (a, b) => {
  const A = Buffer.from(String(a)); const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

export function checkPasswordRules(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Das Passwort muss mindestens 10 Zeichen lang sein.';
  if (pw.length > 200) return 'Das Passwort ist zu lang.';
  return null;
}

// ------------------------------------------------------------------ Speicher
async function save() {
  const tmp = FILE + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(auth, null, 2), { mode: 0o600 });
  await fs.rename(tmp, FILE);
}

export async function initAuth() {
  try {
    auth = JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    auth = {};
  }
  auth.secret ||= rand(32);
  auth.username ||= ENV_USER || 'admin';
  auth.adminVersion ||= 1;
  auth.displayVersion ||= 1;
  auth.displayKey ||= rand(18);
  auth.displayAccess ||= 'protected'; // protected | open
  if (ENV_USER) auth.username = ENV_USER;
  await save();

  if (ENV_PASS) {
    const err = checkPasswordRules(ENV_PASS);
    if (err) console.warn(`[anmeldung] ADMIN_PASSWORD ist schwach: ${err}`);
  } else if (!auth.passHash) {
    setupCode = String(crypto.randomInt(0, 1e8)).padStart(8, '0').replace(/(\d{4})(\d{4})/, '$1-$2');
    const lines = ['FrameSPIRE: noch kein Passwort festgelegt.', `Einrichtungscode: ${setupCode}`, 'Im Browser /login öffnen und den Code eingeben.'];
    console.log(`┌${'─'.repeat(52)}┐`);
    for (const l of lines) console.log(`│ ${l.padEnd(50)} │`);
    console.log(`└${'─'.repeat(52)}┘`);
  }
}

export const setupRequired = () => !ENV_PASS && !auth.passHash;
export const passwordFromEnv = () => !!ENV_PASS;
export const getUsername = () => auth.username;
export const getDisplayAccess = () => auth.displayAccess;
export const getDisplayKey = () => auth.displayKey;

// ------------------------------------------------------------------ Tokens
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', auth.secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verify(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', auth.secret).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || p.exp < Date.now()) return null;
    if (p.role === 'admin' && p.v !== auth.adminVersion) return null;
    if (p.role === 'display' && p.v !== auth.displayVersion) return null;
    return p;
  } catch { return null; }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(req, res, payload, persistent) {
  const token = sign(payload);
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/',
    ...(persistent ? { maxAge: payload.exp - Date.now() } : {}),
  });
}

function issue(req, res, role, { remember = false } = {}) {
  const ttl = role === 'display' ? DISPLAY_TTL : remember ? ADMIN_LONG : ADMIN_SHORT;
  const v = role === 'admin' ? auth.adminVersion : auth.displayVersion;
  const payload = { role, v, exp: Date.now() + ttl, r: remember ? 1 : 0, iat: Date.now() };
  setCookie(req, res, payload, role === 'display' || remember);
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

/** Rolle der Anfrage: 'admin' | 'display' | null. Verlängert lange Sitzungen automatisch. */
export function sessionOf(req, res) {
  if (req._wfSession !== undefined) return req._wfSession;
  const p = verify(parseCookies(req)[COOKIE]);
  req._wfSession = p;
  if (p && res) {
    const ttl = p.role === 'display' ? DISPLAY_TTL : p.r ? ADMIN_LONG : ADMIN_SHORT;
    if (p.exp - Date.now() < ttl / 2) issue(req, res, p.role, { remember: !!p.r });
  }
  return p;
}

// ------------------------------------------------------------------ Schutz gegen Passwort-Raten
const attempts = new Map(); // ip → { fails, until, first }
const WINDOW = 15 * 60e3;

export function loginBlocked(ip) {
  const a = attempts.get(ip);
  if (!a) return 0;
  if (a.until && a.until > Date.now()) return Math.ceil((a.until - Date.now()) / 1000);
  return 0;
}

function registerFail(ip) {
  const now = Date.now();
  let a = attempts.get(ip);
  if (!a || now - a.first > WINDOW) a = { fails: 0, first: now, until: 0 };
  a.fails++;
  // ab dem 5. Fehlversuch: Sperre, die sich jeweils verdoppelt (1, 2, 4 … max. 60 Min.)
  if (a.fails >= 5) a.until = now + Math.min(60, 2 ** (a.fails - 5)) * 60e3;
  attempts.set(ip, a);
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, a] of attempts) if (now - a.first > WINDOW * 4 && a.until < now) attempts.delete(ip);
}, WINDOW).unref();

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ Aktionen
export async function login(req, res, { username, password, remember }) {
  const ip = req.ip;
  const wait = loginBlocked(ip);
  if (wait) return { ok: false, status: 429, error: `Zu viele Fehlversuche. Bitte in ${Math.ceil(wait / 60)} Min. erneut versuchen.` };
  if (setupRequired()) return { ok: false, status: 409, error: 'Bitte zuerst ein Passwort festlegen.' };

  const userOk = safeEqual(String(username || '').trim().toLowerCase(), auth.username.toLowerCase());
  const passOk = ENV_PASS ? safeEqual(String(password || ''), ENV_PASS) : verifyPassword(password || '', auth.passHash);
  if (!userOk || !passOk) {
    registerFail(ip);
    console.warn(`[anmeldung] Fehlgeschlagen für „${String(username).slice(0, 40)}“ von ${ip}`);
    await delay(400 + Math.random() * 400);
    return { ok: false, status: 401, error: 'Benutzername oder Passwort falsch.' };
  }
  attempts.delete(ip);
  issue(req, res, 'admin', { remember: !!remember });
  console.log(`[anmeldung] ${auth.username} angemeldet von ${ip}`);
  return { ok: true };
}

export async function setup(req, res, { code, username, password }) {
  if (!setupRequired()) return { ok: false, status: 409, error: 'Ist bereits eingerichtet.' };
  const ip = req.ip;
  if (loginBlocked(ip)) return { ok: false, status: 429, error: 'Zu viele Fehlversuche. Bitte später erneut versuchen.' };
  const clean = (s) => String(s || '').replace(/\D/g, '');
  if (!safeEqual(clean(code), clean(setupCode))) {
    registerFail(ip);
    await delay(500);
    return { ok: false, status: 401, error: 'Einrichtungscode falsch. Er steht im Container-Log (docker logs framespire).' };
  }
  const name = String(username || '').trim();
  if (!/^[\w.\-@]{3,40}$/.test(name)) return { ok: false, status: 400, error: 'Benutzername: 3–40 Zeichen, Buchstaben, Zahlen, . _ - @' };
  const err = checkPasswordRules(password);
  if (err) return { ok: false, status: 400, error: err };
  auth.username = ENV_USER || name;
  auth.passHash = hashPassword(password);
  setupCode = null;
  await save();
  issue(req, res, 'admin', { remember: false });
  console.log(`[anmeldung] Einrichtung abgeschlossen, Benutzer „${auth.username}“`);
  return { ok: true };
}

export async function changePassword({ current, next }) {
  if (ENV_PASS) return { ok: false, status: 409, error: 'Das Passwort wird über ADMIN_PASSWORD gesetzt und kann hier nicht geändert werden.' };
  if (!verifyPassword(current || '', auth.passHash)) { await delay(400); return { ok: false, status: 400, error: 'Aktuelles Passwort ist falsch.' }; }
  const err = checkPasswordRules(next);
  if (err) return { ok: false, status: 400, error: err };
  auth.passHash = hashPassword(next);
  auth.adminVersion++; // alle anderen Sitzungen abmelden
  await save();
  return { ok: true };
}

export async function logoutAllAdmins(req, res) {
  auth.adminVersion++;
  await save();
  issue(req, res, 'admin', { remember: !!req._wfSession?.r }); // die eigene Sitzung bleibt
}

export async function setDisplayAccess(mode) {
  if (!['protected', 'open'].includes(mode)) throw new Error('Ungültiger Modus');
  auth.displayAccess = mode;
  await save();
}

export async function regenerateDisplayKey() {
  auth.displayKey = rand(18);
  auth.displayVersion++; // bisherige Geräte müssen den neuen Link öffnen
  await save();
}

// ------------------------------------------------------------------ Middleware
const isApi = (req) => req.originalUrl.startsWith('/api/');
const loginRedirect = (req, res) => res.redirect(302, `/login/?next=${encodeURIComponent(req.originalUrl)}`);

export function requireAdmin(req, res, next) {
  if (sessionOf(req, res)?.role === 'admin') return next();
  if (isApi(req)) return res.status(401).json({ error: 'Nicht angemeldet', login: true });
  loginRedirect(req, res);
}

export function requireDisplay(req, res, next) {
  const key = req.query?.key;
  if (typeof key === 'string' && key) {
    if (safeEqual(key, auth.displayKey)) {
      if (sessionOf(req, res)?.role !== 'admin') issue(req, res, 'display');
      const url = new URL(req.originalUrl, 'http://x');
      url.searchParams.delete('key');
      return res.redirect(302, url.pathname + url.search);
    }
    registerFail(req.ip);
  }
  if (auth.displayAccess === 'open' || sessionOf(req, res)) return next();
  if (isApi(req) || req.path.startsWith('/media/')) return res.status(401).json({ error: 'Nicht angemeldet', login: true });
  loginRedirect(req, res);
}

/** Darf diese Anfrage die Anzeige sehen? (für WebSocket-Verbindungen ohne Express-Antwort) */
export function canViewDisplay(req) {
  return auth.displayAccess === 'open' || !!sessionOf(req, null);
}

/** CSRF-Schutz: Änderungen nur von der eigenen Seite (Origin/Referer muss passen). */
export function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin || req.headers.referer;
  if (!origin) return next(); // z. B. curl/Skripte – Cookie ist SameSite=Lax
  try {
    // req.host berücksichtigt X-Forwarded-Host, wenn der Reverse-Proxy vertrauenswürdig ist (TRUST_PROXY)
    if (new URL(origin).host === req.host) return next();
  } catch { /* unten */ }
  res.status(403).json({ error: 'Anfrage von fremder Seite abgelehnt.' });
}

/** Sicherheits-Header für alle Antworten. */
export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
}
