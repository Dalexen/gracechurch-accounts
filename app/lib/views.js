'use strict';
// ============================================================================
// views.js — the HTML for every page, built as template strings. Anything
// typed by a person goes through esc() so it can't inject HTML. Styling:
// public/classic.css (the shared "Classic Live" theme) and public/style.css.
// ============================================================================
const { esc, fmtTime } = require('./util');
const icons = require('./icons');
const config = require('./config');
const P = require('./people');

const BRAND = config.APP_NAME;            // "Accounts" (Gracechurch is only the codename)
const LOGO = icons.logo('accounts');      // the gold orb with two people

function brandHtml() {
  return `${LOGO}<span>${esc(BRAND)}</span>`;
}

// A whole HTML document.
function page(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - ${esc(BRAND)}</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/classic.css">
<link rel="stylesheet" href="/style.css">
</head>
<body>
${body}
<script src="/dialog.js"></script>
<script src="/app.js"></script>
</body>
</html>`;
}
// A coloured notice (kind: info, ok, warn, error); nothing without a message.
function flash(msg, kind = 'info') {
  if (!msg) return '';
  return `<div class="cl-note ${kind === 'info' ? '' : esc(kind)}" role="status">${esc(msg)}</div>`;
}
const hidden = (csrf) => `<input type="hidden" name="csrf" value="${esc(csrf)}">`;
// A small app logo.
const appLogo = (appId) => `<span class="ga-logo" title="${esc(P.appInfo(appId).name)}">${icons.logo(P.appInfo(appId).logo)}</span>`;
// A coloured label.
const pill = (text, kind) => `<span class="ga-pill ${kind || ''}">${esc(text)}</span>`;

// Header, navigation pane and content.
function shell(title, active, inner, { csrf, admin, pending = 0 }) {
  const item = (href, id, label, icon, extra = '') => `<a class="cl-item${active === id ? ' active' : ''}" href="${href}">${icons.svg(icon)}<span class="cl-name">${label}</span>${extra}</a>`;
  return page(title, `
<div class="cl-app" data-csrf="${esc(csrf)}">
  <header class="cl-header">
    <a class="cl-brand" href="/">${brandHtml()}</a>
    <div class="cl-header-links"><!--signin--></div>
  </header>
  <div class="cl-body">
    <nav class="cl-nav">
      <div class="cl-nav-head">Accounts</div>
      <div class="cl-navlist">
        ${admin ? item('/', 'people', 'People', 'people') : ''}
        ${admin ? item('/apps', 'apps', 'Apps', 'network', pending ? `<span class="cl-count">${pending}</span>` : '') : ''}
        ${admin ? item('/activity', 'activity', 'Activity', 'server') : ''}
        ${item('/me', 'me', 'My account', 'user')}
      </div>
    </nav>
    <main class="cl-main">${inner}</main>
  </div>
  <footer class="cl-footer"><span>${esc(BRAND)}</span> &middot; <span>One sign-in for all your home apps</span></footer>
</div>`);
}

// The one-time password box, shown once after adding someone or a reset.
function otpBox(otp) {
  if (!otp) return '';
  return `<div class="cl-box ga-otp">
  <div class="cl-box-title">${icons.svg('key')} One-time password for ${esc(otp.displayName)}</div>
  <div class="cl-box-body">
    <p>Give ${esc(otp.displayName)} these details. This is the only time the password is shown.</p>
    <table class="ga-facts"><tbody>
      <tr><th>User name</th><td class="cl-code">${esc(otp.username)}</td></tr>
      ${otp.email ? `<tr><th>Email address</th><td class="cl-code">${esc(otp.email)}</td></tr>` : ''}
      <tr><th>One-time password</th><td><span class="cl-code ga-big">${esc(otp.password)}</span></td></tr>
      <tr><th>Works until</th><td>${esc(fmtTime(otp.expires))}</td></tr>
    </tbody></table>
    <p class="cl-small cl-muted">They sign in to ${otp.email ? 'WebMail' : 'Accounts'} with it once and choose their own password, which then works in every app.</p>
  </div>
</div>`;
}

// The access choices for one app: a drop-down.
function roleSelect(appId, role, disabled) {
  const info = P.appInfo(appId);
  const opts = info.adminOnly ? [['none', 'No access'], ['admin', 'Administrator']] : [['none', 'No access'], ['user', 'Can use'], ['admin', 'Administrator']];
  return `<select class="cl-input ga-role" name="role_${esc(appId)}" ${disabled ? 'disabled' : ''} aria-label="${esc(info.name)}">${opts.map(([v, t]) => `<option value="${v}"${v === role ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
}

// People: everyone, and a form to add someone.
function peoplePage({ csrf, people, apps, webmail, mailDomain, flashMsg, flashKind, otp, pending }) {
  const all = P.allApps();
  const appIds = Object.keys(all);
  const rows = people.map((p) => {
    const allowed = appIds.filter((a) => P.roleFor(p, a) !== 'none');
    const last = Object.values(p.seen || {}).sort().pop();
    const state = p.disabled ? pill('Turned off', 'bad') : p.mustChange ? pill('One-time password', 'warn') : p.username === 'admin' ? pill('Administrator', 'blue') : '';
    return `<tr>
      <td><a href="/people/${encodeURIComponent(p.username)}"><b>${esc(p.displayName)}</b></a><div class="cl-small cl-muted">${esc(p.username)}${p.email ? ` &middot; ${esc(p.email)}` : ''}</div></td>
      <td class="ga-apps">${allowed.map(appLogo).join('')}</td>
      <td class="nowrap cl-small cl-muted">${last ? esc(fmtTime(last)) : 'Never'}</td>
      <td class="nowrap">${state}</td>
    </tr>`;
  }).join('');
  const appChecks = appIds.filter((a) => a !== 'accounts').map((a) => {
    const info = all[a];
    return `<label class="ga-check"><input type="checkbox" name="app_${a}" ${info.adminOnly ? '' : 'checked'}> ${appLogo(a)} ${esc(info.name)}${info.adminOnly ? ' <span class="cl-small cl-muted">(as administrator)</span>' : ''}</label>`;
  }).join('');
  return shell('People', 'people', `
${flash(flashMsg, flashKind)}
${otpBox(otp)}
${pending ? flash(`${pending} app${pending === 1 ? ' is' : 's are'} waiting to be allowed. Open Apps to allow ${pending === 1 ? 'it' : 'them'}.`, 'warn') : ''}
<div class="cl-box">
  <div class="cl-box-title">People</div>
  <div class="cl-box-body cl-small cl-muted">Everyone who can sign in to your home apps. Click a name to choose which apps they can use, reset their password, turn them off or remove them.</div>
  <table class="cl-table ga-people"><thead><tr><th>Name</th><th>Can use</th><th>Last sign-in</th><th></th></tr></thead><tbody>${rows}</tbody></table>
</div>
<div class="cl-box">
  <div class="cl-box-title">Add a person</div>
  <div class="cl-box-body">
    <form method="post" action="/people" class="ga-form" autocomplete="off">
      ${hidden(csrf)}
      <label class="cl-field"><span>Name:</span><input class="cl-input" name="displayName" placeholder="Alex Morgan" maxlength="80" required></label>
      <label class="cl-field"><span>User name:</span><input class="cl-input" name="username" placeholder="alex" pattern="[a-z0-9][a-z0-9._\\-]{0,40}" maxlength="41" autocapitalize="none" spellcheck="false" required></label>
      ${webmail ? `<label class="ga-check"><input type="checkbox" name="mailbox" checked> Give them an email address (<span class="cl-code">user name@${esc(mailDomain || 'your mail domain')}</span>) in WebMail</label>` : `<p class="cl-small cl-muted">${apps.webmailJoined ? 'Allow WebMail on the Apps page to give people email addresses from here.' : 'Connect WebMail (set WEBMAIL_URL, and ACCOUNTS_URL in WebMail) to give people email addresses from here.'}</p>`}
      <fieldset class="ga-fieldset"><legend>Password</legend>
        <label class="ga-check"><input type="radio" name="mode" value="otp" checked> Make a one-time password (they choose their own when they first sign in)</label>
        <label class="ga-check"><input type="radio" name="mode" value="set"> Set it now:</label>
        <input class="cl-input ga-pw" name="password" type="password" autocomplete="new-password" placeholder="At least 10 characters">
      </fieldset>
      <fieldset class="ga-fieldset"><legend>Apps they can use</legend>${appChecks}</fieldset>
      <p><button class="cl-btn cl-btn-primary" type="submit">Add person</button></p>
    </form>
  </div>
</div>`, { csrf, admin: true, pending });
}

// One person: details, access, password, turn off, remove.
function personPage({ csrf, p, webmail, flashMsg, flashKind, otp, pending }) {
  const isAdmin = p.username === 'admin';
  const all = P.allApps();
  const appIds = Object.keys(all);
  const access = appIds.map((a) => `<tr>
    <td class="nowrap">${appLogo(a)} <b>${esc(all[a].name)}</b> <span class="cl-small cl-muted">${esc(all[a].about)}</span></td>
    <td>${roleSelect(a, P.roleFor(p, a), isAdmin)}</td>
    <td class="nowrap cl-small cl-muted">${(p.seen || {})[a] ? 'Last sign-in ' + esc(fmtTime(p.seen[a])) : ''}</td>
  </tr>`).join('');
  return shell(p.displayName, 'people', `
<p><a href="/">&lsaquo; All people</a></p>
${flash(flashMsg, flashKind)}
${otpBox(otp)}
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('user')} ${esc(p.displayName)}</div>
  <div class="cl-box-body">
    <table class="ga-facts"><tbody>
      <tr><th>User name</th><td class="cl-code">${esc(p.username)}</td></tr>
      <tr><th>Email</th><td>${p.email ? `<span class="cl-code">${esc(p.email)}</span>${(p.aliases || []).length ? `<div class="cl-small cl-muted">Also: ${p.aliases.map(esc).join(', ')}</div>` : ''}` : '<span class="cl-muted">No mailbox</span>'}</td></tr>
      <tr><th>Password</th><td>${isAdmin && webmail.configured ? 'The WebMail admin password' : p.mustChange ? `One-time password (works until ${esc(fmtTime(p.otpExpires))})` : p.verifier ? `Set${p.verifier.at ? ' ' + esc(fmtTime(p.verifier.at)) : ''}` : p.mailbox ? 'Kept by WebMail (Accounts learns it at their next sign-in)' : 'None yet'}</td></tr>
      <tr><th>Status</th><td>${p.disabled ? pill('Turned off: can\u2019t sign in anywhere', 'bad') : pill('Active', 'ok')}</td></tr>
    </tbody></table>
    ${isAdmin ? '' : `<form method="post" action="/people/${encodeURIComponent(p.username)}/name" class="ga-row">
      ${hidden(csrf)}<label>Name: <input class="cl-input" name="displayName" value="${esc(p.displayName)}" maxlength="80" required></label>
      <button class="cl-btn cl-btn-small" type="submit">Rename</button>
    </form>`}
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Apps</div>
  ${isAdmin ? '<div class="cl-box-body cl-small cl-muted">The administrator can use and manage every app.</div>' : ''}
  <form method="post" action="/people/${encodeURIComponent(p.username)}/access">
    ${hidden(csrf)}
    <table class="cl-table ga-access"><tbody>${access}</tbody></table>
    ${isAdmin ? '' : '<div class="cl-box-body"><button class="cl-btn cl-btn-primary" type="submit">Save</button> <span class="cl-small cl-muted">Apps pick up changes within five minutes; people who lose access are signed out of that app.</span></div>'}
  </form>
</div>
${isAdmin ? '' : `<div class="cl-box">
  <div class="cl-box-title">Password and sign-in</div>
  <div class="cl-box-body">
    <div class="ga-actions">
      <form method="post" action="/people/${encodeURIComponent(p.username)}/reset" data-confirm="Make a new one-time password for ${esc(p.displayName)}? Their current password stops working${p.mailbox ? ', in WebMail and mail apps too' : ''}.">${hidden(csrf)}<button class="cl-btn" type="submit" data-confirm-ok="Make one">${icons.svg('key')} New one-time password</button></form>
      <form method="post" action="/people/${encodeURIComponent(p.username)}/${p.disabled ? 'on' : 'off'}" ${p.disabled ? '' : `data-confirm="Turn off ${esc(p.displayName)}? They can't sign in to any app until you turn them back on.${p.mailbox ? ' Their email still arrives.' : ''}"`}>${hidden(csrf)}<button class="cl-btn" type="submit" ${p.disabled ? '' : 'data-confirm-ok="Turn off"'}>${p.disabled ? 'Turn back on' : 'Turn off'}</button></form>
    </div>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Remove</div>
  <div class="cl-box-body">
    ${p.mailbox && !webmail.linked ? `<p>${esc(p.displayName)} has a mailbox in WebMail, and WebMail isn’t connected to Accounts, so remove them in WebMail (People). To stop them signing in to the apps meanwhile, use <b>Turn off</b>.</p>` : `<form method="post" action="/people/${encodeURIComponent(p.username)}/remove" data-confirm="Remove ${esc(p.displayName)}?${p.mailbox ? ` Their mailbox ${esc(p.email)} and all their email are deleted too. This can't be undone.` : ' They can’t sign in to any app.'}">
      ${hidden(csrf)}
      ${p.mailbox ? `<p>Removing ${esc(p.displayName)} also deletes their mailbox, <span class="cl-code">${esc(p.email)}</span>, and all their email. This can’t be undone. To only stop them signing in, use <b>Turn off</b> instead.</p>
      <label class="ga-check"><input type="checkbox" name="mailbox" required> Yes, delete the mailbox and all its email</label>` : `<p>They can’t sign in to any app afterwards.</p>`}
      <p><button class="cl-btn cl-btn-danger" type="submit" data-confirm-ok="Remove">Remove ${esc(p.displayName)}</button></p>
    </form>`}
  </div>
</div>`}`, { csrf, admin: true, pending });
}

// Apps: which apps have joined, which wait to be allowed.
function appsPage({ csrf, apps, flashMsg, flashKind, selfUrl, pending }) {
  const order = { pending: 0, approved: 1, denied: 2 };
  const list = [...apps].sort((a, b) => (order[a.status] - order[b.status]) || a.name.localeCompare(b.name));
  const rows = list.map((a) => `<tr class="${a.status === 'pending' ? 'ga-pending' : ''}">
    <td class="nowrap">${appLogo(a.app)} <b>${esc(a.name)}</b><div class="cl-small cl-muted">${esc(P.appInfo(a.app).about || a.app)}</div></td>
    <td>${/^172\.(1[6-9]|2\d|3[01])\./.test(a.ip) ? 'This server' : `<span class="cl-code">${esc(a.ip)}</span>`}</td>
    <td>${a.status === 'approved' ? pill('Allowed', 'ok') : a.status === 'pending' ? pill('Waiting', 'warn') : pill('Refused', 'bad')}</td>
    <td class="nowrap cl-small cl-muted">${a.lastSeen ? esc(fmtTime(a.lastSeen)) : ''}</td>
    <td class="actions nowrap">
      ${a.status !== 'approved' ? `<form method="post" action="/apps/${esc(a.id)}/allow" class="ga-inline">${hidden(csrf)}<button class="cl-btn cl-btn-small cl-btn-primary" type="submit">Allow</button></form>` : ''}
      ${a.status === 'pending' ? `<form method="post" action="/apps/${esc(a.id)}/deny" class="ga-inline">${hidden(csrf)}<button class="cl-btn cl-btn-small" type="submit">Refuse</button></form>` : ''}
      <form method="post" action="/apps/${esc(a.id)}/remove" class="ga-inline" data-confirm="Remove ${esc(a.name)} at ${esc(a.ip)} from Accounts? It stops getting sign-ins from here until it asks again and you allow it.">${hidden(csrf)}<button class="cl-btn cl-btn-small cl-btn-danger" type="submit">Remove</button></form>
    </td>
  </tr>`).join('');
  return shell('Apps', 'apps', `
${flash(flashMsg, flashKind)}
<div class="cl-box">
  <div class="cl-box-title">Connected apps</div>
  <div class="cl-box-body cl-small cl-muted">Apps ask to connect by themselves. Allow the ones you recognise: an allowed app checks sign-ins here and keeps a scrambled copy of the passwords of the people who may use it, so it still works while Accounts is off.</div>
  ${list.length ? `<table class="cl-table"><thead><tr><th>App</th><th>From</th><th>Status</th><th>Last contact</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="cl-box-body"><p class="cl-muted">No app has asked to connect yet.</p></div>'}
</div>
<div class="cl-box">
  <div class="cl-box-title">Connecting an app</div>
  <div class="cl-box-body">
    <ol class="cl-steps">
      <li>In the app's settings (ZimaOS: the app's Settings), set <span class="cl-code">ACCOUNTS_URL</span> to <span class="cl-code">${esc(selfUrl)}</span> and save. The app restarts.</li>
      <li>Within a minute it appears above as <b>Waiting</b>. Press <b>Allow</b>.</li>
      <li>From then on, people sign in to it with their home account. Without Accounts (removed, or switched off) the app goes on checking sign-ins against its copy, then against WebMail.</li>
    </ol>
  </div>
</div>`, { csrf, admin: true, pending });
}

// Activity.
function activityPage({ csrf, log, pending }) {
  const rows = log.map((l) => `<tr><td class="nowrap cl-muted">${esc(fmtTime(l.at))}</td><td class="ga-grow">${esc(l.text)}</td></tr>`).join('');
  return shell('Activity', 'activity', `
<div class="cl-box">
  <div class="cl-box-title">Activity</div>
  ${log.length ? `<table class="cl-table"><tbody>${rows}</tbody></table>` : '<div class="cl-box-body"><p class="cl-muted">Nothing yet.</p></div>'}
</div>`, { csrf, admin: true, pending });
}

// My account: for everyone. Choose a password (forced after a one-time password).
function mePage({ csrf, p, admin, webmail, flashMsg, flashKind, forced, pending }) {
  const all = P.allApps();
  const appIds = Object.keys(all).filter((a) => P.roleFor(p, a) !== 'none');
  const isAdmin = p.username === 'admin';
  const canChange = !(isAdmin && webmail.configured) && (!p.mailbox || webmail.linked);
  return shell('My account', 'me', `
${flash(flashMsg, flashKind)}
${forced ? flash('You signed in with a one-time password. Choose your own password to continue.', 'warn') : ''}
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('user')} ${esc(p.displayName)}</div>
  <div class="cl-box-body">
    <table class="ga-facts"><tbody>
      <tr><th>User name</th><td class="cl-code">${esc(p.username)}</td></tr>
      ${p.email ? `<tr><th>Email</th><td class="cl-code">${esc(p.email)}</td></tr>` : ''}
      <tr><th>Your apps</th><td>${appIds.map((a) => `<span class="ga-appname">${appLogo(a)} ${esc(all[a].name)}</span>`).join(' ') || '<span class="cl-muted">None yet</span>'}</td></tr>
    </tbody></table>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('key')} ${forced ? 'Choose your password' : 'Change your password'}</div>
  <div class="cl-box-body">
    ${canChange ? `<form method="post" action="/me/password" class="ga-form" autocomplete="off">
      ${hidden(csrf)}
      ${forced ? '' : '<label class="cl-field"><span>Current password:</span><input class="cl-input" name="current" type="password" autocomplete="current-password" required></label>'}
      <label class="cl-field"><span>New password:</span><input class="cl-input" name="password" type="password" autocomplete="new-password" minlength="10" required></label>
      <label class="cl-field"><span>Retype new password:</span><input class="cl-input" name="confirm" type="password" autocomplete="new-password" minlength="10" required></label>
      <p><button class="cl-btn cl-btn-primary" type="submit">Save password</button></p>
    </form>
    <p class="cl-small cl-muted">The new password works in every home app${p.mailbox ? ', in WebMail and in mail apps' : ''}.</p>` : isAdmin ? '<p>The administrator\u2019s password is the WebMail admin password.</p>' : '<p>Change your password in WebMail (Password, at the top of the page). Accounts and the other apps pick it up straight away.</p>'}
  </div>
</div>`, { csrf, admin, pending });
}

// First start without WebMail: create the admin password.
// ---- First-use setup ----
// The steps, as a row of labels at the top of each first-use page.
function stepper(on) {
  const steps = [['start', 'Welcome'], ['admin', 'Administrator'], ['apps', 'Apps'], ['people', 'People']];
  const at = steps.findIndex((x) => x[0] === on);
  return `<ol class="cl-stepper">${steps.map(([id, label], i) => `<li class="${i === at ? 'on' : i < at ? 'done' : ''}">${i + 1}. ${label}</li>`).join('')}</ol>`;
}

// Before anyone can sign in: welcome, then how the administrator signs in.
function welcomeStartPage({ csrf, step, error, webmailUrl = '' }) {
  if (step !== 'admin') {
    return signinPage('Welcome to Accounts', `${stepper('start')}
<p><b>${esc(BRAND)}</b> keeps one list of the people in your home and which home apps each of them may use: WebMail, Arcade, Podcasts, Wiki, Backups, NetBoot, Network, Virtual Machines, and any app built with the Accounts API.</p>
<ul class="cl-welcome-next">
  <li>One user name and password for every app.</li>
  <li>Choose, per person, which apps they can use, and as what.</li>
  <li>One-time passwords for new people: they choose their own at their first sign-in, in any app.</li>
  <li>Every app keeps working on its own if Accounts is off.</li>
</ul>
<p><a class="cl-btn cl-btn-primary" href="/welcome?step=admin">Get started</a></p>`, { wide: true });
  }
  return signinPage('Set up the administrator', `${stepper('admin')}${flash(error, 'error')}
<h2 class="cl-welcome-h">If you use WebMail</h2>
<p class="cl-small cl-muted">People with a mailbox then sign in everywhere with their WebMail password, and the administrator with WebMail's admin password. You can also give new people an email address from here.</p>
<form method="post" action="/welcome/webmail" autocomplete="off">
  ${hidden(csrf)}
  <label class="cl-field"><span>WebMail address:</span><input name="webmailUrl" value="${esc(webmailUrl)}" placeholder="http://192.168.1.10:8085" inputmode="url" autocapitalize="none" spellcheck="false" required></label>
  <p><button class="cl-btn" type="submit">Use WebMail</button></p>
</form>
<h2 class="cl-welcome-h">Or Accounts on its own</h2>
<p class="cl-small cl-muted">Choose the administrator's password. You sign in with the user name <b>admin</b>.</p>
<form method="post" action="/welcome/admin" autocomplete="off">
  ${hidden(csrf)}
  <label class="cl-field"><span>Password:</span><input name="password" type="password" autocomplete="new-password" minlength="10" required></label>
  <label class="cl-field"><span>Retype password:</span><input name="confirm" type="password" autocomplete="new-password" minlength="10" required></label>
  <p><button class="cl-btn cl-btn-primary" type="submit">Create</button></p>
</form>`, { wide: true });
}

// Signed in: connecting the apps.
function welcomeAppsPage({ csrf, apps, selfUrl, webmail, flashMsg, flashKind, pending }) {
  const list = [...apps].sort((a, b) => a.name.localeCompare(b.name));
  const rows = list.map((a) => `<tr>
    <td class="nowrap">${appLogo(a.app)} <b>${esc(a.name)}</b></td>
    <td>${a.status === 'approved' ? pill('Allowed', 'ok') : a.status === 'pending' ? pill('Waiting', 'warn') : pill('Refused', 'bad')}</td>
    <td class="actions">${a.status !== 'approved' ? `<form method="post" action="/apps/${esc(a.id)}/allow" class="ga-inline">${hidden(csrf)}<input type="hidden" name="back" value="/welcome/apps"><button class="cl-btn cl-btn-small cl-btn-primary" type="submit">Allow</button></form>` : ''}</td>
  </tr>`).join('');
  return shell('Set up: apps', '', `${stepper('apps')}${flash(flashMsg, flashKind)}
<div class="cl-box">
  <div class="cl-box-title">Connect your apps</div>
  <div class="cl-box-body">
    <p>Each home app connects by itself once it knows where Accounts is. Accounts' address: <span class="cl-code">${esc(selfUrl)}</span></p>
    <ol class="cl-steps">
      <li><b>A new app:</b> on its first-use screen, choose <b>Sign in with your home accounts</b> and type the address above.</li>
      <li><b>An app that's already running:</b> set <span class="cl-code">ACCOUNTS_URL</span> to the address above in its settings (ZimaOS: the app's Settings) and save.</li>
      <li>Within a minute it appears below as <b>Waiting</b>. Press <b>Allow</b> for the apps you recognise.</li>
    </ol>
    ${webmail.configured ? `<p class="cl-small cl-muted">WebMail: ${esc(webmail.url)} &mdash; ${webmail.linked ? 'connected, so you can give new people an email address.' : 'connect it too (set ACCOUNTS_URL in WebMail), and allow it here, to give new people an email address.'}</p>` : ''}
  </div>
  ${list.length ? `<table class="cl-table"><thead><tr><th>App</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="cl-box-body"><p class="cl-muted">No app has asked to connect yet. This list updates when you reload the page.</p></div>'}
</div>
<p><a class="cl-btn cl-btn-primary" href="/welcome/people">Next: people</a> <a class="cl-btn" href="/welcome/apps">Reload</a></p>`, { csrf, admin: true, pending });
}

// Signed in: adding people, then done.
function welcomePeoplePage({ csrf, people, pending }) {
  const others = people.filter((p) => p.username !== 'admin');
  return shell('Set up: people', '', `${stepper('people')}
<div class="cl-box">
  <div class="cl-box-title">Add the people in your home</div>
  <div class="cl-box-body">
    <p>${others.length ? `${others.length} ${others.length === 1 ? 'person is' : 'people are'} on the list already (from WebMail, or added here).` : 'Nobody is on the list yet besides the administrator.'}</p>
    <ol class="cl-steps">
      <li>On the <b>People</b> page, add each person with a name, a user name and the apps they can use.</li>
      <li>Give them the one-time password Accounts shows. At their first sign-in, in any app, they choose their own.</li>
    </ol>
  </div>
</div>
<form method="post" action="/welcome/finish">${hidden(csrf)}<button class="cl-btn cl-btn-primary" type="submit">Finish and open People</button></form>`, { csrf, admin: true, pending });
}

function errorPage({ csrf, admin, title, message }) {
  return shell(title, '', `${flash(message, 'error')}<p><a href="/">Back</a></p>`, { csrf, admin });
}

// The sign-in page design, used by lib/signin.js for its forms.
function signinPage(title, inner, { wide = false } = {}) {
  return page(title, `
<div class="cl-signin-page">
  <div class="cl-signin-brand">${brandHtml()}</div>
  <div class="cl-signin-card${wide ? ' wide' : ''}">
    <h1>${esc(title)}</h1>
    <div class="cl-box-body">${inner}</div>
  </div>
  <div class="cl-signin-foot">One sign-in for all your home apps &middot; ${esc(BRAND)}</div>
</div>`);
}

module.exports = { signinPage, welcomeStartPage, welcomeAppsPage, welcomePeoplePage, peoplePage, personPage, appsPage, activityPage, mePage, errorPage };
