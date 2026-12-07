import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { run, get } from './db.js';

const derive = promisify(scrypt);
export const token = () => randomBytes(32).toString('hex');
export const digest = value => createHash('sha256').update(value).digest('hex');
export const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;
export async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  return salt + '.' + hash.toString('hex');
}
export async function matches(password, stored) {
  // Use the same work for unknown usernames.
  const [salt, hash] = (stored || '0'.repeat(32) + '.' + '0'.repeat(128)).split('.');
  const candidate = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(Buffer.from(hash, 'hex'), candidate) && Boolean(stored);
}
export const sessionOptions = {
  httpOnly: true, sameSite: 'lax', secure: Boolean(process.env.PUBLIC_ORIGIN), path: '/'
};
export function issueSession(res, userId) {
  const value = token();
  const ttl = 7 * 24 * 60 * 60;
  run('DELETE FROM sessions WHERE expires <= unixepoch()');
  run('INSERT INTO sessions VALUES (?,?,unixepoch()+?)', digest(value), userId, ttl);
  res.cookie('cinetech', value, { ...sessionOptions, maxAge: ttl * 1000 });
}
export function session(req, _res, next) {
  const raw = (req.headers.cookie || '').match(/(?:^|;\s*)cinetech=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (raw) {
    req.sessionHash = digest(raw);
    req.user = get(`
      SELECT u.id, u.username, u.role, u.restricted FROM sessions s
      JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>unixepoch()
    `, req.sessionHash);
  }
  next();
}
export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in first.' });
  next();
}
export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
  next();
}
export function rateLimit(max, minutes, key = req => req.ip) {
  const windows = new Map();
  const timer = setInterval(() => {
    for (const [id, window] of windows) if (window.until <= Date.now()) windows.delete(id);
  }, 60_000);
  timer.unref();
  return (req, res, next) => {
    const id = key(req);
    const now = Date.now();
    let window = windows.get(id);
    if (!window || window.until <= now) {
      window = { count: 0, until: now + minutes * 60_000 };
      windows.set(id, window);
    }
    if (window.count >= max) {
      res.set('Retry-After', String(Math.ceil((window.until - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Try again in a few minutes.' });
    }
    window.count++;
    next();
  };
}
