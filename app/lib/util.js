'use strict';
// ============================================================================
// util.js — small helpers: escaping HTML, reading request bodies, sending
// responses, CSRF tokens, who may connect, app keys, one-time passwords and
// password rules.
// ============================================================================
const crypto = require('crypto');

// Make text safe to put inside HTML by replacing the five special characters.
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Read a small request body into a string, refusing anything over `limit` bytes.
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
// Read an HTML form post into an object.
async function readForm(req, limit) {
  return Object.fromEntries(new URLSearchParams(await readBody(req, limit)));
}
// Read a JSON body (from the other apps) into an object.
async function readJson(req, limit = 16 * 1024) {
  const text = await readBody(req, limit);
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
}

// "a=1; b=2" → { a: '1', b: '2' }
function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip */ } }
  }
  return out;
}

// Headers for the app's own pages: no sniffing, no framing, no referrer,
// scripts and pictures only from here.
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-src 'none'; frame-ancestors 'none'",
};
function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}
function html(res, body, status = 200) {
  // Pages leave <!--signin--> in their header for "name · Sign out" (set by the server).
  if (res.signinHeader !== undefined) body = String(body).replace('<!--signin-->', res.signinHeader);
  send(res, status, body, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
}
function json(res, obj, status = 200) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}
function redirect(res, loc) {
  send(res, 303, '', { Location: loc });
}

// Constant-time comparison of two strings.
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// CSRF protection: a random token in a cookie, which every form must send
// back. Another website can't read our cookie, so it can't forge it.
function csrfToken(req, res) {
  let t = parseCookies(req.headers.cookie).ga_csrf;
  if (!t || !/^[A-Za-z0-9_-]{20,}$/.test(t)) {
    t = crypto.randomBytes(18).toString('base64url');
    const prev = res.getHeader('Set-Cookie');
    res.setHeader('Set-Cookie', [...(prev ? [].concat(prev) : []), `ga_csrf=${t}; Path=/; SameSite=Strict; HttpOnly`]);
  }
  return t;
}
function csrfOk(req, value) {
  const t = parseCookies(req.headers.cookie).ga_csrf;
  return Boolean(t && value && safeEqual(t, value));
}

// Where a request came from.
function clientIp(req) {
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}
// True for home-network, loopback and VPN (Tailscale 100.64.0.0/10) addresses.
function isPrivate(ip) {
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.)/.test(ip)
    || ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip);
}

// The "Authorization: Bearer <id>.<key>" an app sends → { id, key } or null.
function bearer(req) {
  const m = /^Bearer ([a-f0-9]{12})\.([A-Za-z0-9_-]{20,100})$/.exec(String(req.headers.authorization || ''));
  return m ? { id: m[1], key: m[2] } : null;
}

// Simple rate limiting: at most `max` failures per key in `windowMs`.
const failures = new Map();
function rateLimited(key, max = 8, windowMs = 5 * 60e3) {
  const now = Date.now();
  const list = (failures.get(key) || []).filter((t) => now - t < windowMs);
  failures.set(key, list);
  return list.length >= max;
}
function noteFailure(key) { failures.set(key, [...(failures.get(key) || []), Date.now()]); }
setInterval(() => { const now = Date.now(); for (const [k, v] of failures) if (!v.some((t) => now - t < 3600e3)) failures.delete(k); }, 3600e3).unref();

// Words for one-time passwords: easy to read out and type.
const WORDS = ('amber anchor apple aspen autumn bamboo basil beacon birch blossom breeze brook cactus canyon cedar cherry '
  + 'cinder clover cobalt comet coral cotton crystal daisy delta dune ember falcon fern fiddle field '
  + 'firefly forest fossil garden ginger glacier granite harbor hazel heron hickory honey indigo island ivory jasper '
  + 'juniper kettle lagoon lantern lemon lilac linen maple marble meadow meteor mint moss nectar nutmeg oasis ocean '
  + 'olive orchid otter pebble pepper pine planet plum prairie quartz quill raven reef ridge river robin saffron sage '
  + 'sierra spruce summit sunset thistle thunder tulip velvet violet walnut willow winter zephyr').split(' ');
// A one-time password: three random words and a four-digit number.
function oneTimePassword() {
  const w = () => WORDS[crypto.randomInt(WORDS.length)];
  return `${w()}-${w()}-${w()}-${crypto.randomInt(1000, 10000)}`;
}
// At least 10 characters with a letter and a non-letter (the same rule as WebMail).
function passwordProblem(pw) {
  if (!pw || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'That password is too long.';
  if (!/[a-z]/i.test(pw) || !/[^a-z]/i.test(pw)) return 'Use letters and at least one number or symbol.';
  return null;
}

// "Dec 18, 3:04 PM"
function fmtTime(t) {
  if (!t) return '';
  return new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

module.exports = {
  esc, readBody, readForm, readJson, parseCookies, send, html, json, redirect, safeEqual, sha256,
  csrfToken, csrfOk, clientIp, isPrivate, bearer, rateLimited, noteFailure, oneTimePassword, passwordProblem, fmtTime, SECURITY_HEADERS,
};
