'use strict';
// ============================================================================
// accounts-client.js — sign people in with Gracechurch Accounts from your own
// app. One file, no npm packages, Node.js 18 or newer.
//
//   const { AccountsClient } = require('./accounts-client');
//   const accounts = new AccountsClient({
//     url: 'http://192.168.1.20:8094',   // where Accounts runs
//     app: 'recipes',                    // your app's id: a-z, 0-9 and "-"
//     name: 'Recipes',                   // shown on Accounts' Apps page
//     about: 'Family recipes',           // optional, shown next to it
//     stateFile: './data/accounts.json', // where the app's key is kept
//   });
//   await accounts.connect();            // ask to connect (an admin presses Allow)
//   const r = await accounts.signIn('noah', 'their password');
//   if (r.ok) … r.user = { username, displayName, email, role: 'user' | 'admin' }
//   else if (r.choosePassword) … ask for a new password, then
//        await accounts.choosePassword('noah', 'the one-time password', 'new password')
//
// What it does for you:
//   • makes the app's key (kept in stateFile, readable by your app only) and
//     sends Accounts only its SHA-256;
//   • keeps a copy of the people who may use your app, with scrambled
//     passwords, so sign-in keeps working while Accounts is off;
//   • asks to connect again if an administrator removed the app.
// The protocol is in docs/protocol.md.
// ============================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

class AccountsClient {
  constructor({ url, app, name, about = '', adminOnly = false, stateFile, timeoutMs = 8000 }) {
    if (!url || !app || !name || !stateFile) throw new Error('AccountsClient needs url, app, name and stateFile.');
    if (!/^[a-z0-9-]{1,30}$/.test(app)) throw new Error('app must be 1-30 characters: a-z, 0-9 and "-".');
    this.url = String(url).replace(/\/+$/, '');
    this.app = app;
    this.name = String(name).slice(0, 40);
    this.about = String(about).slice(0, 60);
    this.adminOnly = Boolean(adminOnly);
    this.stateFile = stateFile;
    this.timeoutMs = timeoutMs;
    try { this.state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { this.state = {}; }
    // id, key: this app's identity. status: new | pending | approved | denied. people: the offline copy.
    this.state = { id: '', key: '', status: 'new', people: [], syncedAt: 0, ...this.state };
  }

  // Save the state (the key is a secret: only this app's user can read the file).
  save() {
    fs.mkdirSync(path.dirname(path.resolve(this.stateFile)), { recursive: true });
    fs.writeFileSync(this.stateFile + '.tmp', JSON.stringify(this.state, null, 1), { mode: 0o600 });
    fs.renameSync(this.stateFile + '.tmp', this.stateFile);
  }

  // One call to Accounts. Returns { reachable: false } if it's off or answers
  // with a server error, otherwise { reachable: true, status, ...json }.
  async call(method, p, body) {
    let r;
    try {
      r = await fetch(this.url + p, {
        method,
        headers: { 'Content-Type': 'application/json', ...(this.state.key ? { Authorization: `Bearer ${this.state.id}.${this.state.key}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch { return { reachable: false }; }
    if (r.status >= 500 || r.status === 404) return { reachable: false };
    const j = await r.json().catch(() => ({}));
    return { reachable: true, status: r.status, ...j };
  }

  // Ask to connect (safe to call at every start). Resolves with the status:
  // "pending" (waiting for an administrator to press Allow), "approved",
  // "denied", or "unreachable".
  async connect() {
    if (!this.state.key) {
      this.state.id = crypto.randomBytes(6).toString('hex');            // 12 hex characters
      this.state.key = crypto.randomBytes(32).toString('base64url');    // never leaves this app
      this.state.status = 'new';
      this.save();
    }
    const r = await this.call('POST', '/api/apps/join', {
      id: this.state.id, app: this.app, name: this.name, about: this.about, adminOnly: this.adminOnly, keyHash: sha256(this.state.key),
    });
    if (!r.reachable) return 'unreachable';
    if (r.status === 409) { this.state.key = ''; this.save(); return this.connect(); }   // id taken: make a new one
    if (r.status >= 400) throw new Error(r.error || `Accounts refused (${r.status}).`);
    this.state.status = r.appStatus;
    this.save();
    return r.appStatus;
  }

  // Copy the people who may use this app (for signing in while Accounts is off).
  // Resolves with the list, or null if it couldn't.
  async sync() {
    const r = await this.call('GET', '/api/directory');
    if (!r.reachable) return null;
    if (r.status === 401) { this.state.status = 'new'; this.state.key = ''; this.save(); await this.connect(); return null; }
    if (r.status === 403) { this.state.status = r.appStatus || 'pending'; this.save(); return null; }
    if (r.status !== 200 || !Array.isArray(r.people)) return null;
    this.state.status = 'approved';
    this.state.people = r.people;
    this.state.syncedAt = Date.now();
    this.save();
    return r.people;
  }
  // Sync now and every `minutes` minutes. Returns the timer.
  startSync(minutes = 5) {
    const run = () => (this.state.status === 'approved' ? this.sync() : this.connect().then(() => this.sync())).catch(() => {});
    run();
    const t = setInterval(run, minutes * 60e3);
    t.unref();
    return t;
  }

  // Check a user name (or email address) and password.
  // Resolves with one of:
  //   { ok: true, user: { username, displayName, email, role } }      role: "user" or "admin"
  //   { ok: false, choosePassword: true, error }                      a right one-time password
  //   { ok: false, notAllowed: true, error }                          this app isn't allowed in Accounts
  //   { ok: false, error, status }                                    wrong, can't use this app, too many tries
  // While Accounts can't be reached, it checks the offline copy (user.offline = true).
  async signIn(username, password) {
    const name = String(username || '').trim().toLowerCase();
    const r = await this.call('POST', '/api/auth/check', { username: name, password: String(password || '') });
    if (!r.reachable) {
      // Accounts is off: the copy from the last sync (people turned off since then still get in until it's back).
      const off = this.checkOffline(name, password);
      if (off) return { ok: true, user: { ...off, offline: true } };
      return { ok: false, status: 503, error: 'Accounts can\u2019t be reached, and this sign-in isn\u2019t remembered here.' };
    }
    if (r.code === 'app-not-allowed') {
      // Not allowed (yet, or any more): never fall back to the copy.
      this.state.status = this.state.status === 'approved' ? 'pending' : this.state.status;
      return { ok: false, status: 403, notAllowed: true, error: 'This app isn\u2019t allowed in Accounts. An administrator can allow it on Accounts\u2019 Apps page.' };
    }
    if (r.ok && r.user) return { ok: true, user: r.user };
    if (r.code === 'choose-password') return { ok: false, choosePassword: true, error: r.error };
    return { ok: false, status: r.status, error: r.error || 'That user name or password isn\u2019t right.' };
  }

  // After a one-time password: save the person's own password (in Accounts,
  // and WebMail if they have a mailbox). Resolves like signIn; a password
  // that's too weak gives { ok: false, weakPassword: true, error }.
  async choosePassword(username, oneTimePassword, newPassword) {
    const r = await this.call('POST', '/api/auth/choose', { username: String(username || '').trim().toLowerCase(), password: String(oneTimePassword || ''), newPassword: String(newPassword || '') });
    if (!r.reachable) return { ok: false, status: 503, error: 'Accounts can\u2019t be reached right now. Try again in a minute.' };
    if (r.ok && r.user) { this.sync().catch(() => {}); return { ok: true, user: r.user }; }
    return { ok: false, status: r.status, weakPassword: r.code === 'weak-password', error: r.error || 'That didn\u2019t work.' };
  }

  // The offline check: the person from the last copy whose scrambled
  // password matches, or null.
  checkOffline(username, password) {
    const name = String(username || '').trim().toLowerCase();
    const p = (this.state.people || []).find((x) => (x.names || [x.username]).map((n) => String(n).toLowerCase()).includes(name));
    if (!p || !p.verifier || !p.verifier.salt || !p.verifier.hash) return null;
    const got = crypto.scryptSync(String(password || ''), Buffer.from(p.verifier.salt, 'hex'), 32);   // N=16384, r=8, p=1
    const want = Buffer.from(p.verifier.hash, 'hex');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    return { username: p.username, displayName: p.displayName, email: p.email || '', role: p.role };
  }

  // The status shown to administrators: "new", "pending", "approved" or "denied".
  get status() { return this.state.status; }
}

module.exports = { AccountsClient };
