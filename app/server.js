'use strict';
// ============================================================================
// server.js — Accounts (codename Gracechurch): one list of people for all
// the home apps, with which apps each person may use.
//
// One web server (port 8094) serves:
//  • the pages: People, a person's page, App access, Apps, Landing page,
//    Activity and My account, and the landing page itself (/home, or
//    http://home.local), which visitors can see without signing in;
//  • the Accounts API (built in): its page /developers and the clients;
//  • the API the other apps use (home network and VPN only):
//      POST /api/apps/join       an app asks to connect (the administrator allows it on the Apps page)
//      GET  /api/directory       an allowed app copies the people who may use it
//      POST /api/auth/check      an allowed app checks a sign-in
//      POST /api/apps/password   WebMail reports a password someone changed there
//    Apps prove who they are with "Authorization: Bearer <id>.<key>"; Accounts
//    keeps only a SHA-256 of each key.
// Every app keeps working without Accounts (see lib/signin.js in each app).
// No frameworks: just Node's built-in http module.
// ============================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./lib/config');
const U = require('./lib/util');
const store = require('./lib/store');
const P = require('./lib/people');
const webmail = require('./lib/webmail');
const V = require('./lib/views');
const signin = require('./lib/signin');

const PUBLIC = path.join(__dirname, 'public');
const STATIC = {
  '/classic.css': ['classic.css', 'text/css; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icons.js': ['icons.js', 'text/javascript; charset=utf-8'],
  '/dialog.js': ['dialog.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  // The Accounts API's clients, for apps built on it (also in the API's repository).
  '/developers/accounts-client.js': ['dev/accounts-client.js', 'text/javascript; charset=utf-8'],
  '/developers/accounts_client.py': ['dev/accounts_client.py', 'text/x-python; charset=utf-8'],
};

// ---------------------------------------------------------------------------
// Signing in to Accounts itself: checked by lib/people.js (WebMail for people
// with a mailbox, Accounts' own verifier otherwise). Everyone on the list may
// sign in to change their password; only administrators see the rest.
// ---------------------------------------------------------------------------
const auth = signin.create({
  appName: config.APP_NAME,
  appId: 'accounts',
  cookie: 'ga_session',
  dataDir: config.DATA_DIR,
  page: V.signinPage,
  homeUrl: '/home',
  updates: { repo: 'Dalexen/gracechurch-accounts' },
  intro: () => (webmail.configured()
    ? 'Sign in with your home account: the same user name and password as WebMail.</p><p class="cl-small cl-muted">Administrator? Use the user name <strong>admin</strong> and the WebMail admin password.'
    : 'Sign in with your home account.</p><p class="cl-small cl-muted">Administrator? Use the user name <strong>admin</strong>.'),
  verify: async (username, password) => {
    const r = await P.verify(username, password);
    if (!r.ok) return { ok: false, error: r.error };
    const role = P.roleFor(r.person, 'accounts');
    if (role === 'none') return { ok: false, error: "You don't have access to Accounts. Ask your administrator." };
    P.seen(r.person, 'accounts');
    return { ok: true, user: { username: r.person.username, displayName: r.person.displayName, email: r.person.email || '', admin: role === 'admin' } };
  },
});

// A one-line message to show on the next page (kept per signed-in session).
const flashes = new WeakMap();
const takeFlash = (s) => { const f = flashes.get(s) || {}; flashes.delete(s); return f; };
const setFlash = (s, msg, kind = 'ok', otp = null) => flashes.set(s, { msg, kind, otp });

// How many apps wait to be allowed (shown beside "Apps").
const pendingCount = () => Object.values(store.load().apps).filter((a) => a.status === 'pending').length;

// Accounts' own address as other apps should use it.
function selfUrl(req) {
  const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:[\]-]/g, '');
  if (host && !/^(localhost|127\.)/.test(host) && !host.endsWith('.local')) return `http://${host}`;
  return `http://<this server's address>:${config.WEB_PORT}`;
}

// ---------------------------------------------------------------------------
// The API for the other apps.
// ---------------------------------------------------------------------------
const MAX_PENDING = 20;   // stop strangers on the network from filling the list

// The app making this request (by its key), or null.
function callerApp(req) {
  const b = U.bearer(req);
  if (!b) return null;
  const a = store.load().apps[b.id];
  if (!a || !U.safeEqual(U.sha256(b.key), a.keyHash)) return null;
  // Note the last contact (saved at most once a minute per app).
  if (!a.lastSeen || Date.now() - Date.parse(a.lastSeen) > 60e3) store.update(() => { a.lastSeen = new Date().toISOString(); a.ip = U.clientIp(req); });
  return a;
}

// The people one app may know about, with scrambled passwords. People with
// a one-time password get none until they choose their own.
function directoryFor(appId) {
  const out = [];
  for (const p of Object.values(store.load().people)) {
    if (p.disabled) continue;
    const role = P.roleFor(p, appId);
    if (role === 'none') continue;
    out.push({
      username: p.username,
      names: [p.username, p.email, ...(p.aliases || [])].filter(Boolean),
      displayName: p.displayName,
      email: p.email || '',
      role,
      verifier: p.mustChange || !p.verifier ? null : { salt: p.verifier.salt, hash: p.verifier.hash },
    });
  }
  return out;
}

async function api(req, res, p) {
  const ip = U.clientIp(req);
  if (!U.isPrivate(ip)) return U.json(res, { error: 'Only apps on your own network can use this.' }, 403);

  if (p === '/api/apps/join' && req.method === 'POST') {
    const b = await U.readJson(req);
    const id = String(b.id || '');
    const app = String(b.app || '').toLowerCase();
    const name = String(b.name || '').trim().slice(0, 40) || app;
    const keyHash = String(b.keyHash || '').toLowerCase();
    // Apps from the Accounts API may say what they are, and that only administrators use them.
    const about = String(b.about || '').trim().slice(0, 60);
    const adminOnly = b.adminOnly === true;
    const port = Number.isInteger(b.port) && b.port > 0 && b.port < 65536 ? b.port : null;   // where its pages answer
    if (!/^[a-f0-9]{12}$/.test(id) || !/^[a-z0-9-]{1,30}$/.test(app) || !/^[a-f0-9]{64}$/.test(keyHash)) return U.json(res, { error: 'Bad request.' }, 400);
    const apps = store.load().apps;
    const known = apps[id];
    if (known && known.keyHash !== keyHash) return U.json(res, { error: 'This id is taken. Make a new key.' }, 409);
    if (!known) {
      if (Object.values(apps).filter((a) => a.status === 'pending').length >= MAX_PENDING) return U.json(res, { error: 'Too many apps are waiting. Allow or refuse some first.' }, 429);
      store.update((s) => {
        s.apps[id] = { id, app, name, keyHash, about, adminOnly, status: 'pending', ip, firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString() };
      });
      store.event(`${name} at ${ip} asked to connect`);
    }
    // WebMail sends the key Accounts uses to manage mailboxes.
    if (app === 'webmail' && typeof b.provisionKey === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(b.provisionKey)) {
      store.update((s) => { s.apps[id].provisionKey = b.provisionKey; });
    }
    store.update((s) => { s.apps[id].lastSeen = new Date().toISOString(); s.apps[id].ip = ip; s.apps[id].name = name; if (port) s.apps[id].port = port; });
    return U.json(res, { appStatus: store.load().apps[id].status });
  }

  const app = callerApp(req);

  if (p === '/api/directory' && req.method === 'GET') {
    if (!app) return U.json(res, { error: 'Unknown app. Ask to connect again.' }, 401);
    if (app.status !== 'approved') return U.json(res, { error: 'Not allowed yet.', appStatus: app.status }, 403);
    const people = directoryFor(app.app);
    const all = Object.values(store.load().people);
    return U.json(res, {
      people,
      // For WebMail: who may not use the WebMail pages, and who is turned off entirely.
      blocked: all.filter((x) => x.disabled || P.roleFor(x, app.app) === 'none').map((x) => x.username),
      disabled: all.filter((x) => x.disabled).map((x) => x.username),
    });
  }

  if (p === '/api/auth/check' && req.method === 'POST') {
    // Apps not (or no longer) allowed: tell them to use their other ways.
    if (!app || app.status !== 'approved') return U.json(res, { ok: false, code: 'app-not-allowed', error: 'This app is not allowed in Accounts.' }, 403);
    const b = await U.readJson(req);
    const username = String(b.username || '').trim().toLowerCase();
    const key = `${ip}|${username}`;
    if (U.rateLimited(key) || U.rateLimited(ip, 30)) return U.json(res, { ok: false, error: 'Too many tries. Wait five minutes and try again.' }, 429);
    const r = await P.verify(username, b.password);
    if (!r.ok) {
      if (r.status === 401) { U.noteFailure(key); U.noteFailure(ip); }
      // 422, not 503, when WebMail is down: the app should show this, not treat Accounts as off.
      return U.json(res, { ok: false, error: r.error }, r.status === 503 ? 422 : (r.status || 401));
    }
    const person = r.person;
    const role = P.roleFor(person, app.app);
    const appName = P.appInfo(app.app).name || app.name;
    if (role === 'none') return U.json(res, { ok: false, error: `${person.displayName} can't use ${appName}. Ask your administrator.` }, 403);
    // A right one-time password: the app asks for a new one and sends it to /api/auth/choose.
    if (person.mustChange) return U.json(res, { ok: false, code: 'choose-password', error: 'You signed in with a one-time password. Choose your own password to finish.' }, 403);
    P.seen(person, app.app);
    return U.json(res, { ok: true, user: { username: person.username, displayName: person.displayName, email: person.email || '', role } });
  }

  // Choosing your own password after a one-time password, from any app's sign-in page.
  if (p === '/api/auth/choose' && req.method === 'POST') {
    if (!app || app.status !== 'approved') return U.json(res, { ok: false, code: 'app-not-allowed', error: 'This app is not allowed in Accounts.' }, 403);
    const b = await U.readJson(req);
    const username = String(b.username || '').trim().toLowerCase();
    const key = `${ip}|${username}`;
    if (U.rateLimited(key) || U.rateLimited(ip, 30)) return U.json(res, { ok: false, error: 'Too many tries. Wait five minutes and try again.' }, 429);
    const r = await P.verify(username, b.password);
    if (!r.ok) {
      if (r.status === 401) { U.noteFailure(key); U.noteFailure(ip); }
      return U.json(res, { ok: false, error: r.error }, r.status === 503 ? 422 : (r.status || 401));
    }
    const person = r.person;
    if (!person.mustChange) return U.json(res, { ok: false, error: 'Your password is already chosen. Sign in with it.' }, 409);
    const newPassword = String(b.newPassword || '');
    const problem = U.passwordProblem(newPassword);
    if (problem) return U.json(res, { ok: false, code: 'weak-password', error: problem }, 422);
    try { await P.setPassword(person, newPassword); } catch (e) { return U.json(res, { ok: false, error: e.message }, 422); }
    const appName = P.appInfo(app.app).name || app.name;
    store.event(`${person.displayName} (${person.username}) chose their password in ${appName}`);
    const role = P.roleFor(person, app.app);
    if (role === 'none') return U.json(res, { ok: false, error: `Your password is saved, but ${person.displayName} can't use ${appName}. Ask your administrator.` }, 403);
    P.seen(person, app.app);
    return U.json(res, { ok: true, user: { username: person.username, displayName: person.displayName, email: person.email || '', role } });
  }

  if (p === '/api/apps/password' && req.method === 'POST') {
    if (!app || app.status !== 'approved' || app.app !== 'webmail') return U.json(res, { ok: false, error: 'Not allowed.' }, 403);
    const b = await U.readJson(req);
    const username = P.cleanUsername(b.username);
    const password = String(b.password || '');
    if (!username || !password) return U.json(res, { ok: false, error: 'Bad request.' }, 400);
    const person = store.load().people[username] || P.upsertFromWebmail({ username });
    P.learn(person, password);
    store.update(() => { person.mustChange = false; person.otpExpires = null; });
    return U.json(res, { ok: true });
  }

  return U.json(res, { error: 'Not found.' }, 404);
}

// ---------------------------------------------------------------------------
// The landing page: where each app's tile goes.
// ---------------------------------------------------------------------------
const landing = () => ({ enabled: false, title: '', message: '', guestMessage: '', wifiName: '', wifiPassword: '', links: [], urls: {}, ...(store.load().settings.landing || {}) });
// The host the visitor used (no port), for apps on this same server.
function visitorHost(req) {
  const h = String(req.headers.host || '').replace(/:\d+$/, '');
  if (/^[0-9.]+$/.test(h) || /^\[[0-9a-f:]+\]$/i.test(h)) return h;
  return config.LAN_IP || h;
}
const sameServer = (ip) => !ip || /^(127\.|::1|::ffff:127\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
// Each app's address: the administrator's choice, else worked out from where it connected from.
function appUrls(req) {
  const out = {};
  const host = visitorHost(req);
  for (const a of Object.values(store.load().apps)) {
    if (a.status !== 'approved' || out[a.app]) continue;
    const port = a.port || P.PORTS[a.app];
    if (!port) continue;
    const ip = String(a.ip || '').replace(/^::ffff:/, '');
    out[a.app] = `http://${sameServer(ip) ? host : ip}:${port}`;
  }
  out.accounts = `http://${host}:${config.WEB_PORT}`;
  return out;
}
const goodUrl = (u) => /^https?:\/\/[^\s"'<>]{1,300}$/i.test(String(u || '').trim());
function homeData(req, person) {
  const l = landing();
  const urls = { ...appUrls(req), ...Object.fromEntries(Object.entries(l.urls || {}).filter(([, u]) => goodUrl(u))) };
  const all = P.allApps();
  const tiles = person ? Object.keys(all).filter((id) => id !== 'accounts' && P.roleFor(person, id) !== 'none' && urls[id])
    .map((id) => ({ id, name: all[id].name, about: all[id].about, logo: all[id].logo, url: urls[id] })) : [];
  if (person) tiles.push({ id: 'accounts', name: 'My account', about: 'Password and apps', logo: 'accounts', url: '/me' });
  const links = (l.links || []).filter((x) => goodUrl(x.url) && (person || x.guests));
  return { landing: l, tiles, links };
}

// ---------------------------------------------------------------------------
// The pages.
// ---------------------------------------------------------------------------

// Each app's access from a person's form: role_<app> drop-downs.
function rolesFromForm(form, person) {
  const roles = { ...(person.roles || {}) };
  for (const appId of Object.keys(P.allApps())) {
    const v = form['role_' + appId];
    if (P.ROLES.includes(v)) roles[appId] = v;
  }
  return roles;
}

async function pages(req, res, url, s, csrf) {
  const p = url.pathname;
  const me = store.load().people[s.username];
  if (!me) { auth.endFor(s.username); return U.redirect(res, '/login'); }
  const admin = P.roleFor(me, 'accounts') === 'admin';
  const pending = admin ? pendingCount() : 0;
  const form = req.method === 'POST' ? await U.readForm(req) : {};
  if (req.method === 'POST' && !U.csrfOk(req, form.csrf)) {
    setFlash(s, 'This page expired. Try again.', 'error');
    return U.redirect(res, p.startsWith('/me') ? '/me' : '/');
  }

  // After signing in with a one-time password: choose a password first.
  if (me.mustChange && p !== '/me' && p !== '/me/password') return U.redirect(res, '/me');

  // ---- My account (everyone) ----
  if (p === '/me' && req.method === 'GET') {
    const f = takeFlash(s);
    return U.html(res, V.mePage({ csrf, p: me, admin, webmail: { configured: webmail.configured(), linked: webmail.linked() }, flashMsg: f.msg, flashKind: f.kind, forced: me.mustChange, pending }));
  }
  if (p === '/me/password' && req.method === 'POST') {
    const back = (msg, kind = 'error') => { setFlash(s, msg, kind); return U.redirect(res, '/me'); };
    if (me.username === 'admin' && webmail.configured()) return back('The administrator\u2019s password is the WebMail admin password.');
    if (!me.mustChange) {
      const r = await P.verify(me.username, form.current);
      if (!r.ok) return back(r.status === 503 ? r.error : 'Your current password isn\u2019t right.');
    }
    const problem = U.passwordProblem(form.password) || (form.password !== form.confirm ? "The two passwords don't match." : null);
    if (problem) return back(problem);
    try { await P.setPassword(me, form.password); } catch (e) { return back(e.message); }
    store.event(`${me.displayName} (${me.username}) chose a new password`);
    return back('Your new password is saved. Use it in every home app.', 'ok');
  }

  // ---- The landing page, arranged by each person ----
  if (p === '/home/customize' && req.method === 'POST') {
    const all = P.allApps();
    const hidden = Object.keys(all).filter((id) => form['show_' + id] !== 'on');
    const links = [];
    for (let i = 0; i < 12; i++) {
      const label = String(form['my_label_' + i] || '').trim().slice(0, 40);
      const url = String(form['my_url_' + i] || '').trim();
      if (label && goodUrl(url)) links.push({ label, url });
    }
    store.update(() => { me.home = { theme: V.THEMES[form.theme] ? form.theme : 'sky', hidden, links }; });
    setFlash(s, 'Your page is saved.');
    return U.redirect(res, '/home');
  }
  if (p === '/developers' && req.method === 'GET') return U.html(res, V.developersPage({ csrf, admin, selfUrl: selfUrl(req), pending }));

  if (!admin) {
    if (p === '/') return U.redirect(res, '/home');
    return U.html(res, V.errorPage({ csrf, admin, title: 'Not allowed', message: 'Only administrators can open this page.' }), 403);
  }

  // ---- First-use setup, after the administrator signs in ----
  if (!store.load().onboarded && p === '/' && req.method === 'GET') return U.redirect(res, '/welcome/apps');
  if ((p === '/welcome' || p === '/welcome/apps') && req.method === 'GET') {
    const st = store.load();
    const f = takeFlash(s);
    return U.html(res, V.welcomeAppsPage({ csrf, apps: Object.values(st.apps), selfUrl: selfUrl(req), webmail: { configured: webmail.configured(), linked: webmail.linked(), url: webmail.base() }, flashMsg: f.msg, flashKind: f.kind, pending }));
  }
  if (p === '/welcome/people' && req.method === 'GET') {
    return U.html(res, V.welcomePeoplePage({ csrf, people: Object.values(store.load().people), pending }));
  }
  if (p === '/welcome/finish' && req.method === 'POST') {
    store.update((st) => { st.onboarded = true; });
    store.event('Finished first-use setup');
    setFlash(s, 'Accounts is set up. Add people below whenever you like.');
    return U.redirect(res, '/');
  }

  // ---- People ----
  if (p === '/' && req.method === 'GET') {
    P.reconcile().catch((e) => console.error('comparing with WebMail:', e.message));
    const st = store.load();
    const people = Object.values(st.people).sort((a, b) => (a.username === 'admin' ? -1 : b.username === 'admin' ? 1 : a.displayName.localeCompare(b.displayName)));
    const f = takeFlash(s);
    const webmailJoined = Object.values(st.apps).some((a) => a.app === 'webmail');
    return U.html(res, V.peoplePage({ csrf, people, apps: { webmailJoined }, webmail: webmail.linked(), mailDomain: st.mailDomain, flashMsg: f.msg, flashKind: f.kind, otp: f.otp, pending, guestApps: st.settings.guestApps || P.GUEST_APPS }));
  }
  if (p === '/people' && req.method === 'POST') {
    const back = (msg, kind = 'error') => { setFlash(s, msg, kind); return U.redirect(res, '/'); };
    const username = P.cleanUsername(form.username);
    const displayName = String(form.displayName || '').trim().slice(0, 80);
    if (!username) return back('Use lowercase letters, numbers, dots, dashes or underscores for the user name (up to 41).');
    if (!displayName) return back('Enter their name.');
    if (P.RESERVED.has(username)) return back(`"${username}" is reserved. Choose another user name.`);
    if (P.find(username)) return back(`${username} is already taken.`);
    const mailbox = form.mailbox === 'on';
    if (mailbox && !webmail.linked()) return back('WebMail isn\u2019t connected to Accounts, so it can\u2019t make an email address right now.');
    // A typed password counts as "Set it now", whichever choice was left ticked.
    const oneTime = form.mode !== 'set' && !String(form.password || '');
    const password = oneTime ? U.oneTimePassword() : String(form.password || '');
    if (!oneTime && U.passwordProblem(password)) return back(U.passwordProblem(password));
    let email = '';
    let warning = '';
    if (mailbox) {
      try { const r = await webmail.createMailbox({ username, displayName, password, oneTime }); email = r.email; warning = r.warning || ''; } catch (e) { return back(`The mailbox couldn't be made: ${e.message}`); }
    }
    const roles = {};
    for (const [appId, info] of Object.entries(P.allApps())) {
      if (appId === 'accounts') roles[appId] = 'user';
      else roles[appId] = form['app_' + appId] === 'on' ? (info.adminOnly ? 'admin' : 'user') : 'none';
    }
    const { scryptHash } = signin;
    const otpExpires = oneTime ? new Date(Date.now() + config.OTP_DAYS * 864e5).toISOString() : null;
    store.update((st) => {
      st.people[username] = {
        username, displayName, email, aliases: [], mailbox, verifier: { ...scryptHash(password), at: Date.now() },
        mustChange: oneTime, otpExpires, disabled: false, roles, seen: {}, createdAt: new Date().toISOString(),
      };
    });
    store.event(`Added ${displayName} (${username})${email ? ` with the email address ${email}` : ''}`);
    setFlash(s, `${displayName} was added.${warning ? ' ' + warning : ''}`, warning ? 'warn' : 'ok',
      oneTime ? { username, email, displayName, password, expires: otpExpires } : null);
    return U.redirect(res, oneTime ? '/' : '/people/' + encodeURIComponent(username));
  }

  // ---- Guests ----
  if (p === '/guests' && req.method === 'POST') {
    const back = (msg, kind = 'error') => { setFlash(s, msg, kind); return U.redirect(res, '/'); };
    const username = P.cleanUsername(form.username);
    const displayName = String(form.displayName || '').trim().slice(0, 80);
    if (!username) return back('Use lowercase letters, numbers, dots, dashes or underscores for the user name (up to 41).');
    if (!displayName) return back('Enter their name.');
    if (P.RESERVED.has(username)) return back(`"${username}" is reserved. Choose another user name.`);
    if (P.find(username)) return back(`${username} is already taken.`);
    const typed = String(form.password || '');
    const password = typed || U.oneTimePassword();
    if (typed && U.passwordProblem(typed)) return back(U.passwordProblem(typed));
    const days = Number(form.days);
    const expires = days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null;
    const chosen = Object.keys(P.allApps()).filter((a) => form['app_' + a] === 'on');
    store.update((st) => {
      st.people[username] = {
        username, displayName, email: '', aliases: [], mailbox: false, verifier: { ...signin.scryptHash(password), at: Date.now() },
        mustChange: false, otpExpires: null, disabled: false, guest: true, expires, roles: P.guestRoles(chosen), seen: {}, createdAt: new Date().toISOString(),
      };
    });
    store.event(`Added the guest ${displayName} (${username})${expires ? ` until ${expires.slice(0, 10)}` : ''}`);
    setFlash(s, `${displayName} can sign in now.`, 'ok', typed ? null : { username, email: '', displayName, password, expires: expires || '', guest: true });
    return U.redirect(res, typed ? '/people/' + encodeURIComponent(username) : '/');
  }

  // ---- App access: everyone × every app ----
  if (p === '/access' && req.method === 'GET') {
    const st = store.load();
    const people = Object.values(st.people).sort((a, b) => Number(Boolean(a.guest)) - Number(Boolean(b.guest)) || a.displayName.localeCompare(b.displayName));
    const f = takeFlash(s);
    return U.html(res, V.accessPage({ csrf, people, flashMsg: f.msg, flashKind: f.kind, pending, closedApps: st.settings.closed || {} }));
  }
  if (p === '/access' && req.method === 'POST') {
    const all = P.allApps();
    const st = store.load();
    let changed = 0;
    store.update((x) => {
      x.settings.closed = Object.fromEntries(Object.keys(all).filter((a) => a !== 'accounts' && form['closed_' + a] === 'on').map((a) => [a, true]));
      for (const person of Object.values(x.people)) {
        if (person.username === 'admin') continue;
        for (const a of Object.keys(all)) {
          if (a === 'accounts' || form[`seen_${person.username}__${a}`] !== '1') continue;
          const want = form[`can_${person.username}__${a}`] === 'on';
          const cur = (person.roles || {})[a] || P.roleFor(person, a);
          const next = !want ? 'none' : cur !== 'none' ? cur : (all[a].adminOnly ? 'admin' : 'user');
          if ((person.roles || {})[a] !== next) { person.roles = { ...(person.roles || {}), [a]: next }; changed += 1; }
        }
      }
    });
    for (const person of Object.values(st.people)) if (P.roleFor(person, 'accounts') === 'none') auth.endFor(person.username);
    store.event(`Changed app access (${changed} change${changed === 1 ? '' : 's'})`);
    setFlash(s, 'Saved. Apps pick up the change within five minutes.');
    return U.redirect(res, '/access');
  }

  // ---- Landing page settings ----
  if (p === '/landing' && req.method === 'GET') {
    const f = takeFlash(s);
    return U.html(res, V.landingSettingsPage({ csrf, landing: landing(), appUrls: appUrls(req), guestApps: store.load().settings.guestApps || P.GUEST_APPS, flashMsg: f.msg, flashKind: f.kind, pending, homeHref: `http://${visitorHost(req)}:${config.WEB_PORT}/home` }));
  }
  if (p === '/landing' && req.method === 'POST') {
    const all = P.allApps();
    const links = [];
    for (let i = 0; i < 30; i++) {
      const label = String(form['link_label_' + i] || '').trim().slice(0, 40);
      const url = String(form['link_url_' + i] || '').trim();
      if (label && goodUrl(url)) links.push({ label, url, guests: form['link_guests_' + i] === 'on' });
    }
    const urls = {};
    for (const a of Object.keys(all)) { const u = String(form['url_' + a] || '').trim(); if (goodUrl(u)) urls[a] = u; }
    const text = (k, n) => String(form[k] || '').trim().slice(0, n);
    store.update((st) => {
      st.settings.landing = {
        enabled: form.enabled === 'on', title: text('title', 60), message: text('message', 400), guestMessage: text('guestMessage', 400),
        wifiName: text('wifiName', 64), wifiPassword: text('wifiPassword', 64), links: links.slice(0, 24), urls,
      };
      st.settings.guestApps = Object.keys(all).filter((a) => form['guest_' + a] === 'on');
    });
    store.event('Changed the landing page');
    setFlash(s, landing().enabled ? 'Saved. The landing page is on.' : 'Saved. The landing page is off.');
    return U.redirect(res, '/landing');
  }

  // ---- One person ----
  const pm = p.match(/^\/people\/([a-z0-9._-]+)(?:\/(name|access|reset|off|on|remove|ends))?$/);
  if (pm) {
    const person = store.load().people[pm[1]];
    if (!person) return U.html(res, V.errorPage({ csrf, admin, title: 'Not found', message: 'There is no one with that user name.' }), 404);
    const here = '/people/' + encodeURIComponent(person.username);
    const back = (msg, kind = 'ok', otp = null) => { setFlash(s, msg, kind, otp); return U.redirect(res, here); };
    const action = pm[2];
    if (!action && req.method === 'GET') {
      const f = takeFlash(s);
      return U.html(res, V.personPage({ csrf, p: person, webmail: { configured: webmail.configured(), linked: webmail.linked() }, flashMsg: f.msg, flashKind: f.kind, otp: f.otp, pending }));
    }
    if (req.method !== 'POST' || !action) return U.redirect(res, here);
    if (person.username === 'admin') return back('The administrator can\u2019t be changed here.', 'error');

    if (action === 'name') {
      const displayName = String(form.displayName || '').trim().slice(0, 80);
      if (!displayName) return back('Enter a name.', 'error');
      if (person.mailbox) {
        try { await webmail.setName(person.username, displayName); } catch (e) { return back(`The name couldn't be changed in WebMail: ${e.message}`, 'error'); }
      }
      store.update(() => { person.displayName = displayName; });
      store.event(`Renamed ${person.username} to ${displayName}`);
      return back('Saved.');
    }
    if (action === 'ends') {
      const days = Number(form.days);
      const expires = days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : days < 0 ? new Date().toISOString() : null;
      store.update(() => { person.expires = expires; });
      if (days < 0) auth.endFor(person.username);
      store.event(`${person.displayName} (${person.username}): guest account ${days < 0 ? 'ended' : expires ? `ends ${expires.slice(0, 10)}` : 'has no end date'}`);
      return back(days < 0 ? 'The guest account has ended. Apps sign them out within five minutes.' : 'Saved.');
    }
    if (action === 'access') {
      const roles = rolesFromForm(form, person);
      if (person.guest) for (const [a, r] of Object.entries(roles)) if (r === 'admin' || (P.appInfo(a).adminOnly && r !== 'none')) roles[a] = P.appInfo(a).adminOnly ? 'none' : 'user';
      store.update(() => { person.roles = roles; });
      if (P.roleFor(person, 'accounts') === 'none') auth.endFor(person.username);
      store.event(`Changed the apps ${person.displayName} (${person.username}) can use`);
      return back('Saved. Apps pick up the change within five minutes.');
    }
    if (action === 'reset') {
      const password = U.oneTimePassword();
      try { await P.setPassword(person, password, { oneTime: true }); } catch (e) { return back(e.message, 'error'); }
      auth.endFor(person.username);
      store.event(`Made a new one-time password for ${person.displayName} (${person.username})`);
      return back(`New one-time password made for ${person.displayName}.`, 'ok', { username: person.username, email: person.email, displayName: person.displayName, password, expires: person.otpExpires });
    }
    if (action === 'off' || action === 'on') {
      store.update(() => { person.disabled = action === 'off'; });
      if (action === 'off') auth.endFor(person.username);
      store.event(`Turned ${action} ${person.displayName} (${person.username})`);
      return back(action === 'off' ? `${person.displayName} is turned off. Apps sign them out within five minutes.` : `${person.displayName} is turned back on.`);
    }
    if (action === 'remove') {
      let note = '';
      if (person.mailbox) {
        if (form.mailbox !== 'on') return back('Tick the box to confirm that the mailbox is deleted too.', 'error');
        try { const r = await webmail.removeMailbox(person.username); note = r.warning ? ' ' + r.warning : ''; } catch (e) { return back(`The mailbox couldn't be removed: ${e.message}`, 'error'); }
      }
      store.update((st) => { delete st.people[person.username]; });
      auth.endFor(person.username);
      store.event(`Removed ${person.displayName} (${person.username})${person.mailbox ? ` and the mailbox ${person.email}` : ''}`);
      setFlash(s, `${person.displayName} was removed.${note}`, note ? 'warn' : 'ok');
      return U.redirect(res, '/');
    }
  }

  // ---- Apps ----
  if (p === '/apps' && req.method === 'GET') {
    const f = takeFlash(s);
    return U.html(res, V.appsPage({ csrf, apps: Object.values(store.load().apps), flashMsg: f.msg, flashKind: f.kind, selfUrl: selfUrl(req), pending }));
  }
  const am = p.match(/^\/apps\/([a-f0-9]{12})\/(allow|deny|remove)$/);
  if (am && req.method === 'POST') {
    const a = store.load().apps[am[1]];
    if (!a) { setFlash(s, 'That app is no longer on the list.', 'error'); return U.redirect(res, '/apps'); }
    if (am[2] === 'remove') {
      store.update((st) => { delete st.apps[a.id]; });
      store.event(`Removed ${a.name} at ${a.ip}`);
      setFlash(s, `${a.name} was removed.`);
    } else {
      store.update(() => { a.status = am[2] === 'allow' ? 'approved' : 'denied'; });
      store.event(`${am[2] === 'allow' ? 'Allowed' : 'Refused'} ${a.name} at ${a.ip}`);
      setFlash(s, am[2] === 'allow' ? `${a.name} is allowed. It starts using Accounts within a minute.` : `${a.name} was refused.`);
      if (a.app === 'webmail' && a.status === 'approved') P.reconcile({ force: true }).catch((e) => console.error('comparing with WebMail:', e.message));
    }
    return U.redirect(res, form.back === '/welcome/apps' ? '/welcome/apps' : '/apps');
  }

  // ---- Activity ----
  if (p === '/activity' && req.method === 'GET') {
    return U.html(res, V.activityPage({ csrf, log: store.load().log.slice(0, 200), pending }));
  }

  return U.html(res, V.errorPage({ csrf, admin, title: 'Not found', message: 'There is no page here.' }), 404);
}

// ---------------------------------------------------------------------------
// First-use setup, before anyone can sign in: welcome, then how the
// administrator signs in (WebMail's admin password, or one made here).
// After signing in, the administrator continues at /welcome/apps (above).
// ---------------------------------------------------------------------------
const needsSetup = () => !webmail.configured() && !store.load().people.admin.verifier;

async function welcome(req, res, url) {
  const p = url.pathname;
  const csrf = U.csrfToken(req, res);
  if (req.method === 'GET') {
    const step = url.searchParams.get('step') === 'admin' ? 'admin' : 'start';
    return U.html(res, V.welcomeStartPage({ csrf, step }));
  }
  const f = await U.readForm(req);
  const again = (error, step = 'admin') => U.html(res, V.welcomeStartPage({ csrf, step, error, webmailUrl: f.webmailUrl }), 400);
  if (!U.csrfOk(req, f.csrf)) return again('This page expired. Try again.');
  if (p === '/welcome/webmail') {
    let u;
    try { u = new URL(String(f.webmailUrl || '').trim()); } catch { return again('Type WebMail\u2019s whole address, for example http://192.168.1.10:8085'); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return again('Use an address that starts with http:// or https://');
    const addr = (u.origin + u.pathname).replace(/\/+$/, '');
    if (!(await webmail.answers(addr))) return again(`WebMail didn't answer at ${addr}. Check the address and that WebMail is running.`);
    store.update((st) => { st.settings.webmailUrl = addr; });
    store.event(`Connected to WebMail at ${addr}`);
    return U.redirect(res, '/login?next=' + encodeURIComponent('/welcome/apps'));
  }
  if (p === '/welcome/admin') {
    const problem = U.passwordProblem(f.password) || (f.password !== f.confirm ? "The two passwords don't match." : null);
    if (problem) return again(problem);
    await P.setPassword(store.load().people.admin, f.password);
    store.event('Created the administrator\u2019s password');
    return U.redirect(res, '/login?next=' + encodeURIComponent('/welcome/apps'));
  }
  return U.redirect(res, '/welcome');
}

// ---------------------------------------------------------------------------
// The web server.
// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const ip = U.clientIp(req);
    if (!config.ALLOW_PUBLIC && !U.isPrivate(ip)) return U.send(res, 403, 'Accounts only answers on your own network.', { 'Content-Type': 'text/plain' });

    if (p === '/health') return U.json(res, { ok: true, app: 'accounts', api: 1 });
    if (STATIC[p]) {
      const [file, type] = STATIC[p];
      return U.send(res, 200, fs.readFileSync(path.join(PUBLIC, file)), { 'Content-Type': type, 'Cache-Control': 'public, max-age=300' });
    }
    if (p.startsWith('/api/')) return await api(req, res, p);
    if (p === '/setup') return U.redirect(res, '/welcome');
    if (needsSetup()) {
      if (p === '/welcome' || p === '/welcome/admin' || p === '/welcome/webmail') return await welcome(req, res, url);
      if (p !== '/login') return U.redirect(res, '/welcome');
    }
    if (await auth.handle(req, res, url)) return;
    // The landing page: /home, or the front page at http://home.local. Visitors
    // (not signed in) see it too, when it's turned on.
    const homeHost = /^home\./i.test(String(req.headers.host || ''));
    if ((p === '/home' || (p === '/' && homeHost)) && req.method === 'GET') {
      const s0 = auth.current(req);
      const person = s0 ? store.load().people[s0.username] : null;
      if (!landing().enabled && !person) return U.redirect(res, '/login?next=%2Fhome');
      const csrf0 = U.csrfToken(req, res);
      const { landing: l, tiles, links } = homeData(req, person);
      const f = s0 ? takeFlash(s0) : {};
      return U.html(res, V.homePage({ csrf: csrf0, landing: l, person, tiles, links, customize: url.searchParams.get('customize') === '1', flashMsg: f.msg, flashKind: f.kind,
        signinHeader: s0 ? auth.headerHtml(s0, auth.csrf(req, res)) : '' }));
    }
    const s = auth.guard(req, res, url);
    if (!s) return;
    const csrf = U.csrfToken(req, res);
    res.signinHeader = auth.headerHtml(s, auth.csrf(req, res));
    return await pages(req, res, url, s, csrf);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) U.json(res, { error: e.status === 413 ? 'Too much data.' : e.status === 400 ? 'Bad request.' : 'Something went wrong.' }, e.status || 500);
  }
});

store.load();
server.listen(config.WEB_PORT, () => console.log(`Accounts on port ${config.WEB_PORT}${webmail.configured() ? `, with WebMail at ${webmail.base()}` : ''}`));

// Compare with WebMail's mailboxes now and then (adds people made in WebMail).
setInterval(() => P.reconcile({ force: true }).catch((e) => console.error('comparing with WebMail:', e.message)), Math.max(1, config.SYNC_MINUTES) * 60e3).unref();
setTimeout(() => P.reconcile({ force: true }).catch(() => {}), 5000).unref();
