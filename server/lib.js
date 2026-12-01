import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const fail = (status, message, fields) => {
  throw new HttpError(status, message, fields);
};

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** Reads and validates a string field from a request body. */
export function text(body, key, { label = key, min = 0, max = 200, multiline = false } = {}) {
  const raw = body?.[key];
  if (raw !== undefined && raw !== null && typeof raw !== 'string') fail(400, `${label} must be text.`, { [key]: 'Invalid' });
  let value = (raw ?? '').trim();
  // Single-line fields must never carry line breaks (they end up in email headers).
  if (!multiline) value = value.replace(/[\r\n\t]+/g, ' ');
  if (value.length < min) {
    fail(400, min <= 1 ? `Enter ${label.toLowerCase()}.` : `${label} needs at least ${min} characters.`, { [key]: 'Too short' });
  }
  if (value.length > max) fail(400, `${label} must be ${max} characters or fewer.`, { [key]: 'Too long' });
  return value;
}

export function email(body, key = 'email') {
  const value = text(body, key, { label: 'Email address', min: 1, max: 160 }).toLowerCase();
  if (!EMAIL.test(value)) fail(400, 'Enter a valid email address, like name@example.com.', { [key]: 'Invalid' });
  return value;
}

export function integer(value, { label = 'Value', min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

export function oneOf(value, options, label = 'Value') {
  if (!options.includes(value)) fail(400, `${label} must be one of: ${options.join(', ')}.`);
  return value;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const randomCode = (length) =>
  Array.from({ length }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

export const slugify = (value) =>
  value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

export function money(minor, currency) {
  return `${currency} ${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** In-memory fixed-window rate limiter, keyed by IP address. */
export function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  return (req, res, next) => {
    const t = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
    let entry = hits.get(req.ip);
    if (!entry || entry.reset < t) hits.set(req.ip, (entry = { count: 0, reset: t + windowMs }));
    if (++entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - t) / 1000)));
      return next(new HttpError(429, message || 'Too many attempts. Wait a few minutes and try again.'));
    }
    next();
  };
}
