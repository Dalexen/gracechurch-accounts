'use strict';
// ============================================================================
// webmail.js — how Accounts talks to WebMail (only when WEBMAIL_URL is set).
//
//  • check(): asks WebMail whether a user name and password are right
//    (WebMail's /api/auth/check). People with a mailbox keep their password
//    in the mail server, so WebMail has the last word on it.
//  • the provisioning calls (/api/provision/...): list, add, reset and
//    remove mailboxes. They only work once WebMail has joined Accounts and
//    the administrator has allowed it: WebMail sent its provisioning key when
//    it joined, and Accounts sends that key back with every call.
// ============================================================================
const config = require('./config');
const store = require('./store');

// WEBMAIL_URL, or the address typed during first-use setup (saved in accounts.json).
const base = () => String(config.WEBMAIL_URL || store.load().settings.webmailUrl || '').trim().replace(/\/+$/, '');

// WebMail's entry in the list of apps, if it has joined and been allowed.
function linkedApp() {
  if (!base()) return null;
  return Object.values(store.load().apps).find((a) => a.app === 'webmail' && a.status === 'approved' && a.provisionKey) || null;
}
// True if Accounts can add and change mailboxes.
const linked = () => Boolean(linkedApp());
// True if WebMail checks passwords (WEBMAIL_URL is set).
const configured = () => Boolean(base());

// Ask WebMail whether a user name and password are right.
// Returns { reachable: false } or { reachable: true, status, ok, admin, user, error }.
async function check(username, password) {
  if (!base()) return { reachable: false };
  let r;
  try {
    r = await fetch(base() + '/api/auth/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(8000),
    });
  } catch { return { reachable: false }; }
  if (r.status >= 500 || r.status === 404) return { reachable: false };
  const j = await r.json().catch(() => ({}));
  return { reachable: true, status: r.status, ...j };
}

// One provisioning call. Throws an Error with a readable message if it fails.
async function provision(method, p, body) {
  const app = linkedApp();
  if (!app) throw new Error('WebMail isn\u2019t connected to Accounts yet (see the Apps page).');
  let r;
  try {
    r = await fetch(base() + '/api/provision/' + p, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${app.provisionKey}` },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch { throw new Error('WebMail can\u2019t be reached right now. Try again in a minute.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.error || `WebMail answered ${r.status}.`);
  return j;
}

// True if a WebMail answers at this address (for first-use setup).
async function answers(addr) {
  try {
    const r = await fetch(String(addr).replace(/\/+$/, '') + '/api/auth/check', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(6000),
    });
    return r.status < 500 && r.status !== 404;
  } catch { return false; }
}

module.exports = {
  base, linked, configured, check, answers,
  listMailboxes: () => provision('GET', 'users'),
  createMailbox: ({ username, displayName, password, oneTime }) => provision('POST', 'create', { username, displayName, password, oneTime }),
  setPassword: ({ username, password, oneTime }) => provision('POST', 'password', { username, password, oneTime }),
  setName: (username, displayName) => provision('POST', 'name', { username, displayName }),
  removeMailbox: (username) => provision('POST', 'remove', { username }),
};
