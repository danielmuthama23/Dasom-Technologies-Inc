import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { fail } from './lib.js';
import { now } from './db.js';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'dasom_session';
const SESSION_DAYS = 14;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const expected = Buffer.from(hash, 'hex');
  const actual = await scrypt(password, Buffer.from(salt, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export function checkNewPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    fail(400, 'Use a password with at least 8 characters.', { password: 'Too short' });
  }
  return password;
}

const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

const readCookie = (req) =>
  (req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim().split('='))
    .find(([name]) => name === COOKIE)?.[1];

export const publicUser = (u) =>
  u && { id: u.id, name: u.name, email: u.email, role: u.role, company: u.company, phone: u.phone };

export function createAuth(db, config) {
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.appUrl.startsWith('https://'), path: '/' };

  return {
    startSession(res, userId) {
      const token = crypto.randomBytes(32).toString('base64url');
      const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
      db.run('DELETE FROM sessions WHERE expires_at < ?', now());
      db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)', digest(token), userId, expires.toISOString());
      res.cookie(COOKIE, token, { ...cookieOptions, expires });
    },
    endSession(req, res) {
      const token = readCookie(req);
      if (token) db.run('DELETE FROM sessions WHERE token_hash = ?', digest(token));
      res.clearCookie(COOKIE, cookieOptions);
    },
    /** Signs the user out everywhere, e.g. after a password change. */
    endAllSessions(userId) {
      db.run('DELETE FROM sessions WHERE user_id = ?', userId);
    },
    attachUser(req, _res, next) {
      const token = readCookie(req);
      req.user = token
        ? db.get(
            `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0`,
            digest(token),
            now(),
          )
        : undefined;
      next();
    },
  };
}

export function requireUser(req, _res, next) {
  if (!req.user) fail(401, 'Sign in to continue.');
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) fail(401, 'Sign in as an administrator to continue.');
  if (req.user.role !== 'admin') fail(403, 'This area is for administrators only.');
  next();
}
