'use strict';
// ============================================================================
// store.js — Accounts' one data file, /data/accounts.json (readable by this
// app only, because it holds scrambled passwords and the apps' keys):
//
//   people: { "noah": {
//       username, displayName, email,          // email: their WebMail address, if they have a mailbox
//       aliases: [],                           // their other addresses (from WebMail)
//       mailbox: true,                         // has a WebMail mailbox
//       verifier: { salt, hash, at },          // scrypt of their password (never the password)
//       mustChange: false,                     // signed in with a one-time password; must choose one
//       otpExpires: null,                      // when that one-time password stops working
//       disabled: false,                       // turned off: can't sign in anywhere
//       guest: false, expires: null,           // a guest, and when their account ends (ISO time or null)
//       home: { theme, hidden: [], links: [] } // their own landing page choices
//       roles: { arcade: "user", netboot: "none", ... },   // what they may do in each app
//       seen: { arcade: "2026-12-18T...", ... },           // last sign-in, per app
//       createdAt } }
//   apps: { "<id>": {
//       id, app, name,                         // e.g. "arcade", "Arcade"
//       keyHash,                               // SHA-256 of the key the app made (the key stays there)
//       provisionKey,                          // WebMail only: the key for calling WebMail back
//       status: "pending" | "approved" | "denied",
//       port,                                  // the port its pages answer on (sent when it joins)
//       ip, firstSeen, lastSeen } }
//   mailDomain: "localmail.example.com"        // WebMail's domain, for showing addresses
//   settings: { webmailUrl,                    // chosen during first-use setup (WEBMAIL_URL wins)
//       closed: { "<app>": true },             // apps closed to everyone but administrators
//       guestApps: ["arcade", ...],            // the apps new guests get
//       landing: { enabled, title, message, guestMessage, wifiName, wifiPassword,
//                  links: [{ label, url, guests }], urls: { "<app>": "http://…" } } }
//   onboarded: true                            // first-use setup finished (or skipped)
//   log: [{ at, text }]                        // the newest 300 changes
//
// Written safely: to a temporary file first, then renamed over the old one.
// ============================================================================
const fs = require('fs');
const path = require('path');
const config = require('./config');

const FILE = path.join(config.DATA_DIR, 'accounts.json');
let state = null;

function load() {
  if (state) return state;
  try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { state = {}; }
  state.people = state.people && typeof state.people === 'object' ? state.people : {};
  state.apps = state.apps && typeof state.apps === 'object' ? state.apps : {};
  state.log = Array.isArray(state.log) ? state.log : [];
  state.mailDomain = state.mailDomain || '';
  state.settings = state.settings && typeof state.settings === 'object' ? state.settings : {};
  // Installs from before first-use setup existed (apps or people already there) count as set up.
  if (typeof state.onboarded !== 'boolean') state.onboarded = Object.keys(state.apps).length > 0 || Object.keys(state.people).length > 1;
  // The administrator always exists. Their password is WebMail's admin
  // password (learned at their first sign-in), or one set here.
  if (!state.people.admin) {
    state.people.admin = { username: 'admin', displayName: 'Administrator', email: '', aliases: [], mailbox: false, verifier: null, mustChange: false, disabled: false, roles: {}, seen: {}, createdAt: new Date().toISOString() };
  }
  return state;
}
function save() {
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(state, null, 1), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
}
// Change and save: store.update(s => { ... }).
function update(fn) {
  load();
  const r = fn(state);
  save();
  return r;
}
// Add a line to the activity list (the newest 300 are kept).
function event(text) {
  update((s) => { s.log.unshift({ at: new Date().toISOString(), text }); s.log.length = Math.min(s.log.length, 300); });
  console.log(text);
}

module.exports = { load, save, update, event };
