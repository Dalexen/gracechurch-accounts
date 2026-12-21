'use strict';
// ============================================================================
// people.js — the rules: who someone is, whether their password is right,
// and what each person may do in each app.
//
// Passwords: Accounts never stores one, only a "verifier" (scrypt with a
// random salt), which is also what the apps copy so they can check
// sign-ins on their own while Accounts is off.
//  • People with a WebMail mailbox: the mail server holds the real
//    password, so while WebMail answers, WebMail decides; Accounts updates
//    its verifier from each good sign-in (and drops it after a wrong one
//    that used to match, meaning the password changed in WebMail).
//    While WebMail is off, the verifier decides.
//  • "admin": the WebMail admin password when WEBMAIL_URL is set (learned
//    the same way), or a password set here.
//  • People without a mailbox ("app-only"): the verifier is all there is.
//
// Guests are people with guest: true. They never manage anything (no
// administrator access), can't use the administrators-only apps, and may
// have an end date (expires), after which they can't sign in.
// The administrator can also close an app to everyone but administrators
// (settings.closed), without changing anyone's own choices.
// ============================================================================
const { scryptHash, scryptVerify } = require('./signin');
const config = require('./config');
const store = require('./store');
const webmail = require('./webmail');

// Every app Accounts knows how to describe. Other apps can join too; they
// get the plain "user" default. adminOnly apps are only for administrators.
const APPS = {
  webmail: { name: 'WebMail', logo: 'pemberley', adminOnly: false, about: 'Email' },
  arcade: { name: 'Arcade', logo: 'arcade', adminOnly: false, about: 'Games' },
  podcasts: { name: 'Podcasts', logo: 'podcasts', adminOnly: false, about: 'Podcasts' },
  wiki: { name: 'Wiki', logo: 'wiki', adminOnly: false, about: 'Wikipedia' },
  backups: { name: 'Backups', logo: 'backups', adminOnly: false, about: 'Time Machine for Macs' },
  netboot: { name: 'NetBoot', logo: 'netboot', adminOnly: true, about: 'Network booting' },
  network: { name: 'Network', logo: 'network', adminOnly: true, about: '.local names' },
  vms: { name: 'Virtual Machines', logo: 'vms', adminOnly: false, about: 'Virtual machines' },
  torrents: { name: 'Torrents', logo: 'torrents', adminOnly: false, about: 'Downloads' },
  assistant: { name: 'Assistant', logo: 'assistant', adminOnly: false, about: 'Local AI chat' },
  accounts: { name: 'Accounts', logo: 'accounts', adminOnly: false, about: 'These pages' },
};
// Where each home app usually answers (for the landing page's links).
const PORTS = { webmail: 8085, netboot: 8086, arcade: 8087, podcasts: 8088, wiki: 8090, network: 8092, backups: 8093, accounts: 8094, vms: 8095, torrents: 8098, assistant: 8100 };
// The apps a new guest gets, unless the administrator chose others (settings.guestApps).
const GUEST_APPS = ['arcade', 'podcasts', 'wiki'];
const ROLES = ['none', 'user', 'admin'];
const RESERVED = new Set(['admin', 'administrator', 'root', 'postmaster', 'abuse', 'hostmaster', 'webmaster', 'mailer-daemon', 'noreply', 'no-reply']);

// Apps built with the Accounts API (https://github.com/Dalexen/gracechurch-accounts-api)
// describe themselves when they ask to connect; once allowed they are listed
// next to the home apps, so each person's access to them can be chosen.
function customApps() {
  const out = {};
  for (const a of Object.values(store.load().apps)) {
    if (APPS[a.app] || a.status !== 'approved' || out[a.app]) continue;
    out[a.app] = { name: a.name || a.app, logo: 'network', adminOnly: Boolean(a.adminOnly), about: a.about || 'Connected app', custom: true };
  }
  return out;
}
// Every app to show: the home apps (Accounts last), then the allowed others.
function allApps() {
  const { accounts, ...rest } = APPS;
  return { ...rest, ...customApps(), accounts };
}
const appInfo = (appId) => APPS[appId] || customApps()[appId] || { name: appId, logo: 'network', adminOnly: false, about: '' };

// True once a guest's end date has passed.
const expired = (person) => Boolean(person && person.guest && person.expires && Date.now() > Date.parse(person.expires));
// Apps the administrator closed to everyone but administrators.
const closed = (appId) => Boolean((store.load().settings.closed || {})[appId]);

// What `person` may do in `appId`: "none", "user" or "admin".
function roleFor(person, appId) {
  if (!person) return 'none';
  if (person.username === 'admin') return 'admin';
  if (expired(person)) return 'none';
  const info = appInfo(appId);
  const set = (person.roles || {})[appId];
  let role = ROLES.includes(set) ? set : (info.adminOnly || person.guest ? 'none' : 'user');
  if (info.adminOnly && role === 'user') role = 'admin';   // in these apps, using = managing
  if (person.guest) role = info.adminOnly ? 'none' : role === 'none' ? 'none' : 'user';   // guests never manage
  if (role === 'user' && closed(appId) && appId !== 'accounts') role = 'none';
  return role;
}
// The roles a new person gets: every app for everyone, except the admin-only ones.
function defaultRoles() {
  return Object.fromEntries(Object.entries(allApps()).map(([id, a]) => [id, a.adminOnly ? 'none' : 'user']));
}
// The roles a new guest gets: the guest apps only (Accounts too, for their own page).
function guestRoles(chosen) {
  const list = Array.isArray(chosen) ? chosen : (store.load().settings.guestApps || GUEST_APPS);
  return Object.fromEntries(Object.entries(allApps()).map(([id, a]) => [id, id === 'accounts' || (!a.adminOnly && list.includes(id)) ? 'user' : 'none']));
}

// A tidy user name, or '' if it isn't one.
const cleanUsername = (s) => {
  const u = String(s || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,40}$/.test(u) ? u : '';
};

// The person a typed name belongs to: their user name, their email address
// or one of their aliases.
function find(typed) {
  const t = String(typed || '').trim().toLowerCase();
  if (!t) return null;
  const people = store.load().people;
  if (t === 'administrator') return people.admin;
  if (people[t]) return people[t];
  return Object.values(people).find((p) => p.email === t || (p.aliases || []).includes(t)) || null;
}

// Add or refresh someone from WebMail's answer or its mailbox list.
function upsertFromWebmail(u) {
  return store.update((s) => {
    const name = u.username;
    const p = s.people[name] || {
      username: name, displayName: u.displayName || name, email: '', aliases: [], mailbox: true, verifier: null,
      mustChange: false, disabled: false, roles: defaultRoles(), seen: {}, createdAt: new Date().toISOString(),
    };
    p.mailbox = true;
    if (u.email) p.email = String(u.email).toLowerCase();
    if (Array.isArray(u.aliases)) p.aliases = u.aliases.map((a) => String(a).toLowerCase());
    if (u.displayName) p.displayName = u.displayName;
    if (typeof u.mustChange === 'boolean') p.mustChange = u.mustChange;
    s.people[name] = p;
    return p;
  });
}

// Keep the verifier in step with a password just confirmed as right.
function learn(person, password) {
  if (person.verifier && scryptVerify(password, person.verifier)) return;
  store.update(() => { person.verifier = { ...scryptHash(password), at: Date.now() }; });
}

// Check a user name (or address) and password.
// Returns { ok: true, person } or { ok: false, error, status }.
async function verify(typed, password) {
  const name = String(typed || '').trim().toLowerCase();
  password = String(password || '');
  if (!name || !password) return { ok: false, status: 400, error: 'Enter your user name and password.' };
  let person = find(name);
  const wrong = { ok: false, status: 401, error: "That user name or password isn't right." };

  // A one-time password made here is checked here, whatever WebMail says, so
  // the person can choose their own password in Accounts or in any app.
  if (person && person.mustChange && person.verifier && person.username !== 'admin' && scryptVerify(password, person.verifier)) {
    if (person.otpExpires && Date.now() > Date.parse(person.otpExpires)) {
      return { ok: false, status: 401, error: 'That one-time password has expired. Ask your administrator for a new one.' };
    }
    return finish(person);
  }

  // Mailbox people, the administrator (with WebMail) and names we don't know
  // yet (perhaps a mailbox added in WebMail a minute ago): ask WebMail first.
  const askWebmail = webmail.configured() && (!person || person.mailbox || person.username === 'admin');
  let webmailDown = false;
  if (askWebmail) {
    const a = await webmail.check(person ? person.username : name, password);
    if (a.reachable) {
      if (a.ok && a.user) {
        if (a.admin) person = store.load().people.admin;
        else person = upsertFromWebmail({ ...a.user, mustChange: false });
        learn(person, password);
        return finish(person);
      }
      // A wrong password that our copy still accepts: it changed in WebMail.
      if (a.status === 401 && person && person.verifier && scryptVerify(password, person.verifier)) {
        store.update(() => { person.verifier = null; });
      }
      return { ok: false, status: a.status === 403 ? 403 : 401, error: a.error || wrong.error };
    }
    webmailDown = true;
  }
  if (!person) return webmailDown ? { ok: false, status: 503, error: "WebMail can't be reached right now, so this sign-in can't be checked. Try again in a minute." } : wrong;
  if (!person.verifier) {
    if (person.username === 'admin' && !webmail.configured()) return { ok: false, status: 401, error: 'Create the admin password first (open Accounts).' };
    return webmailDown ? { ok: false, status: 503, error: "WebMail can't be reached right now, so this sign-in can't be checked. Try again in a minute." } : wrong;
  }
  if (!scryptVerify(password, person.verifier)) return wrong;
  // A one-time password stops working after OTP_DAYS.
  if (person.mustChange && person.otpExpires && Date.now() > Date.parse(person.otpExpires)) {
    return { ok: false, status: 401, error: 'That one-time password has expired. Ask your administrator for a new one.' };
  }
  return finish(person);
}
function finish(person) {
  if (person.disabled) return { ok: false, status: 403, error: 'This account is turned off. Ask your administrator.' };
  if (expired(person)) return { ok: false, status: 403, error: 'This guest account has ended. Ask your administrator.' };
  return { ok: true, person };
}

// Note that someone signed in to an app (at most one save a minute per person and app).
function seen(person, appId) {
  const now = new Date().toISOString();
  const last = (person.seen || {})[appId];
  if (last && Date.now() - Date.parse(last) < 60e3) return;
  store.update(() => { person.seen = { ...(person.seen || {}), [appId]: now }; });
}

// Set someone's password everywhere: their mailbox (if they have one; WebMail
// must be reachable, so the two never disagree) and the verifier.
async function setPassword(person, password, { oneTime = false } = {}) {
  if (person.mailbox) {
    if (!webmail.linked()) throw new Error('This person has a mailbox, and WebMail isn\u2019t connected to Accounts, so their password can only be changed in WebMail.');
    await webmail.setPassword({ username: person.username, password, oneTime });
  }
  const otpExpires = oneTime ? new Date(Date.now() + config.OTP_DAYS * 864e5).toISOString() : null;
  store.update(() => {
    person.verifier = { ...scryptHash(password), at: Date.now() };
    person.mustChange = oneTime;
    person.otpExpires = otpExpires;
  });
}

// Compare the list with WebMail's mailboxes: add new ones, refresh names and
// aliases, and take off the list anyone whose mailbox was removed in WebMail
// (their mailbox was their account).
let lastReconcile = 0;
async function reconcile({ force = false } = {}) {
  if (!webmail.linked()) return { ok: false };
  if (!force && Date.now() - lastReconcile < 60e3) return { ok: true, skipped: true };
  lastReconcile = Date.now();
  const r = await webmail.listMailboxes();
  if (r.domain) store.update((s) => { s.mailDomain = r.domain; });
  const names = new Set();
  for (const u of r.users || []) { names.add(u.username); upsertFromWebmail(u); }
  for (const p of Object.values(store.load().people)) {
    if (p.mailbox && p.username !== 'admin' && !names.has(p.username)) {
      store.update((s) => { delete s.people[p.username]; });
      store.event(`Took ${p.displayName} (${p.username}) off the list: their mailbox was removed in WebMail`);
    }
  }
  return { ok: true };
}

module.exports = { APPS, PORTS, GUEST_APPS, allApps, ROLES, RESERVED, appInfo, roleFor, defaultRoles, guestRoles, expired, closed, cleanUsername, find, verify, seen, setPassword, reconcile, upsertFromWebmail, learn };
