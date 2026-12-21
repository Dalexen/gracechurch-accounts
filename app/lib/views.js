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
        ${admin ? item('/access', 'access', 'App access', 'key') : ''}
        ${admin ? item('/apps', 'apps', 'Apps', 'network', pending ? `<span class="cl-count">${pending}</span>` : '') : ''}
        ${admin ? item('/landing', 'landing', 'Landing page', 'home') : ''}
        ${admin ? item('/activity', 'activity', 'Activity', 'server') : ''}
        ${item('/me', 'me', 'My account', 'user')}
        ${item('/home', 'home', 'Home page', 'globe')}
        ${admin ? item('/developers', 'developers', 'Accounts API', 'book') : ''}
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
  <div class="cl-box-title">${icons.svg('key')} ${otp.guest ? 'Sign-in details' : 'One-time password'} for ${esc(otp.displayName)}</div>
  <div class="cl-box-body">
    <p>Give ${esc(otp.displayName)} these details. This is the only time the password is shown.</p>
    <table class="ga-facts"><tbody>
      <tr><th>User name</th><td class="cl-code">${esc(otp.username)}</td></tr>
      ${otp.email ? `<tr><th>Email address</th><td class="cl-code">${esc(otp.email)}</td></tr>` : ''}
      <tr><th>${otp.guest ? 'Password' : 'One-time password'}</th><td><span class="cl-code ga-big">${esc(otp.password)}</span></td></tr>
      <tr><th>${otp.guest ? 'Account ends' : 'Works until'}</th><td>${otp.expires ? esc(fmtTime(otp.expires)) : 'When you remove it'}</td></tr>
    </tbody></table>
    <p class="cl-small cl-muted">${otp.guest ? 'This password works in the apps you chose for them, until the account ends.' : `They sign in to ${otp.email ? 'WebMail' : 'Accounts'} with it once and choose their own password, which then works in every app.`}</p>
  </div>
</div>`;
}

// The access choices for one app: a drop-down.
function roleSelect(appId, role, disabled, guest = false) {
  const info = P.appInfo(appId);
  const opts = guest ? (info.adminOnly ? [['none', 'No access (not for guests)']] : [['none', 'No access'], ['user', 'Can use']])
    : info.adminOnly ? [['none', 'No access'], ['admin', 'Administrator']] : [['none', 'No access'], ['user', 'Can use'], ['admin', 'Administrator']];
  return `<select class="cl-input ga-role" name="role_${esc(appId)}" ${disabled ? 'disabled' : ''} aria-label="${esc(info.name)}">${opts.map(([v, t]) => `<option value="${v}"${v === role ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
}

// People: everyone, and a form to add someone.
function peoplePage({ csrf, people, apps, webmail, mailDomain, flashMsg, flashKind, otp, pending, guestApps = P.GUEST_APPS }) {
  const all = P.allApps();
  const appIds = Object.keys(all);
  const rows = people.map((p) => {
    const allowed = appIds.filter((a) => P.roleFor(p, a) !== 'none');
    const last = Object.values(p.seen || {}).sort().pop();
    const state = p.disabled ? pill('Turned off', 'bad') : P.expired(p) ? pill('Guest: ended', 'bad') : p.guest ? pill(p.expires ? `Guest until ${fmtTime(p.expires)}` : 'Guest', 'blue') : p.mustChange ? pill('One-time password', 'warn') : p.username === 'admin' ? pill('Administrator', 'blue') : '';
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
</div>
${guestBox({ csrf, guestApps })}`, { csrf, admin: true, pending });
}

// "Add a guest": a visitor's account, with only some apps and an end date.
function guestBox({ csrf, guestApps }) {
  const all = P.allApps();
  const checks = Object.keys(all).filter((a) => a !== 'accounts' && !all[a].adminOnly).map((a) =>
    `<label class="ga-check"><input type="checkbox" name="app_${a}"${guestApps.includes(a) ? ' checked' : ''}> ${appLogo(a)} ${esc(all[a].name)}</label>`).join('');
  return `<div class="cl-box">
  <div class="cl-box-title">${icons.svg('user')} Add a guest</div>
  <div class="cl-box-body">
    <p class="cl-small cl-muted">For visitors: they get only the apps you tick, never anything for administrators, and their account can end by itself. They aren't asked to change the password.</p>
    <form method="post" action="/guests" class="ga-form" autocomplete="off">
      ${hidden(csrf)}
      <label class="cl-field"><span>Name:</span><input class="cl-input" name="displayName" placeholder="Sam (visiting)" maxlength="80" required></label>
      <label class="cl-field"><span>User name:</span><input class="cl-input" name="username" placeholder="guest-sam" pattern="[a-z0-9][a-z0-9._\\-]{0,40}" maxlength="41" autocapitalize="none" spellcheck="false" required></label>
      <label class="cl-field"><span>Password:</span><input class="cl-input" name="password" type="text" placeholder="Leave empty to make one" autocomplete="off"></label>
      <label class="cl-field"><span>Ends:</span><select class="cl-input" name="days"><option value="1">After 1 day</option><option value="3">After 3 days</option><option value="7" selected>After a week</option><option value="30">After a month</option><option value="0">Never (until removed)</option></select></label>
      <fieldset class="ga-fieldset"><legend>Apps they can use</legend>${checks}</fieldset>
      <p><button class="cl-btn cl-btn-primary" type="submit">Add guest</button></p>
    </form>
  </div>
</div>`;
}

// One person: details, access, password, turn off, remove.
function personPage({ csrf, p, webmail, flashMsg, flashKind, otp, pending }) {
  const isAdmin = p.username === 'admin';
  const all = P.allApps();
  const appIds = Object.keys(all);
  const access = appIds.map((a) => `<tr>
    <td class="nowrap">${appLogo(a)} <b>${esc(all[a].name)}</b> <span class="cl-small cl-muted">${esc(all[a].about)}</span></td>
    <td>${roleSelect(a, P.roleFor(p, a), isAdmin, p.guest)}${P.closed(a) && !isAdmin ? ' <span class="cl-small cl-muted">(closed to everyone but administrators)</span>' : ''}</td>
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
${p.guest ? `<div class="cl-box">
  <div class="cl-box-title">${icons.svg('clock')} Guest</div>
  <div class="cl-box-body">
    <p>${P.expired(p) ? `This guest account ended ${esc(fmtTime(p.expires))}.` : p.expires ? `This guest account ends ${esc(fmtTime(p.expires))}.` : 'This guest account has no end date.'}</p>
    <form method="post" action="/people/${encodeURIComponent(p.username)}/ends" class="ga-row">${hidden(csrf)}
      <select class="cl-input" name="days"><option value="1">1 day from now</option><option value="3">3 days from now</option><option value="7">A week from now</option><option value="30">A month from now</option><option value="0">Never</option><option value="-1">Now (end it)</option></select>
      <button class="cl-btn cl-btn-small" type="submit">Set the end</button>
    </form>
  </div>
</div>` : ''}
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
  <div class="cl-box-title">${icons.svg('book')} Accounts API</div>
  <div class="cl-box-body"><p>${pill('Built in and on', 'ok')} Other apps can use your home accounts through the Accounts API, which is part of Accounts: nothing to install. Home apps find Accounts by themselves. <a href="/developers">How to build an app with it</a>.</p></div>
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
<p><b>${esc(BRAND)}</b> keeps one list of the people in your home and which home apps each of them may use: WebMail, Arcade, Podcasts, Wiki, Backups, NetBoot, Network, Virtual Machines, Torrents, Assistant, and any app built with the Accounts API.</p>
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

// ---------------------------------------------------------------------------
// App access: everyone × every app, on one page.
// ---------------------------------------------------------------------------
function accessPage({ csrf, people, flashMsg, flashKind, pending, closedApps }) {
  const all = P.allApps();
  const ids = Object.keys(all).filter((a) => a !== 'accounts');
  const head = ids.map((a) => `<th class="ga-col" title="${esc(all[a].about)}">${appLogo(a)}<div class="cl-small">${esc(all[a].name)}</div></th>`).join('');
  const closedRow = ids.map((a) => `<td class="ga-cell"><label title="Closed: only administrators can use ${esc(all[a].name)}"><input type="checkbox" name="closed_${a}"${closedApps[a] ? ' checked' : ''}> <span class="cl-small">Closed</span></label></td>`).join('');
  const rows = people.filter((p) => p.username !== 'admin').map((p) => `<tr>
    <td class="nowrap"><a href="/people/${encodeURIComponent(p.username)}"><b>${esc(p.displayName)}</b></a>${p.guest ? ' ' + pill('Guest', 'blue') : ''}${p.disabled ? ' ' + pill('Off', 'bad') : ''}<div class="cl-small cl-muted">${esc(p.username)}</div></td>
    ${ids.map((a) => {
    const set = (p.roles || {})[a];
    const on = set ? set !== 'none' : P.roleFor(p, a) !== 'none';
    const blocked = p.guest && all[a].adminOnly;
    return `<td class="ga-cell"><input type="hidden" name="seen_${esc(p.username)}__${a}" value="1"><input type="checkbox" name="can_${esc(p.username)}__${a}" aria-label="${esc(p.displayName)}: ${esc(all[a].name)}"${on && !blocked ? ' checked' : ''}${blocked ? ' disabled title="Not for guests"' : ''}>${set === 'admin' || (all[a].adminOnly && on && !blocked) ? '<div class="cl-small cl-muted">admin</div>' : ''}</td>`;
  }).join('')}
  </tr>`).join('');
  return shell('App access', 'access', `${flash(flashMsg, flashKind)}
<form method="post" action="/access" class="cl-box">
  ${hidden(csrf)}
  <div class="cl-box-title">${icons.svg('key')} Who can use which app</div>
  <div class="cl-box-body cl-small cl-muted">Untick a box to take an app away from someone; they're signed out of it within five minutes. <b>Closed</b> shuts an app to everyone except administrators, without losing anyone's ticks. Administrator access is set on each person's page.</div>
  <div class="ga-scroll"><table class="cl-table ga-grid"><thead><tr><th></th>${head}</tr></thead><tbody>
    <tr class="ga-closed"><td class="cl-small"><b>Whole app</b></td>${closedRow}</tr>
    ${rows || `<tr><td colspan="${ids.length + 1}" class="cl-muted">Nobody besides the administrator yet.</td></tr>`}
  </tbody></table></div>
  <div class="cl-box-body"><button class="cl-btn cl-btn-primary" type="submit">Save</button></div>
</form>`, { csrf, admin: true, pending });
}

// ---------------------------------------------------------------------------
// Landing page settings (administrators).
// ---------------------------------------------------------------------------
function landingSettingsPage({ csrf, landing, appUrls, guestApps, flashMsg, flashKind, pending, homeHref }) {
  const all = P.allApps();
  const links = [...(landing.links || []), {}, {}, {}].slice(0, Math.max(3, (landing.links || []).length + 2));
  const linkRows = links.map((l, i) => `<tr>
    <td><input class="cl-input" name="link_label_${i}" value="${esc(l.label || '')}" placeholder="Jellyfin" maxlength="40"></td>
    <td><input class="cl-input ga-wide" name="link_url_${i}" value="${esc(l.url || '')}" placeholder="http://192.168.1.10:8096" maxlength="300" inputmode="url"></td>
    <td class="nowrap"><label class="ga-check"><input type="checkbox" name="link_guests_${i}"${l.guests ? ' checked' : ''}> Visitors too</label></td>
  </tr>`).join('');
  const urlRows = Object.keys(all).map((a) => `<tr><td class="nowrap">${appLogo(a)} ${esc(all[a].name)}</td>
    <td><input class="cl-input ga-wide" name="url_${a}" value="${esc((landing.urls || {})[a] || '')}" placeholder="${esc(appUrls[a] || 'Not connected')}" maxlength="300" inputmode="url"></td></tr>`).join('');
  const guestChecks = Object.keys(all).filter((a) => a !== 'accounts' && !all[a].adminOnly).map((a) =>
    `<label class="ga-check"><input type="checkbox" name="guest_${a}"${guestApps.includes(a) ? ' checked' : ''}> ${appLogo(a)} ${esc(all[a].name)}</label>`).join('');
  return shell('Landing page', 'landing', `${flash(flashMsg, flashKind)}
<form method="post" action="/landing" autocomplete="off">
${hidden(csrf)}
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('home')} Home network landing page</div>
  <div class="cl-box-body">
    <label class="ga-check"><input type="checkbox" name="enabled"${landing.enabled ? ' checked' : ''}> <b>Turn on the landing page</b></label>
    <p class="cl-small cl-muted">One page for everyone at home: each person sees the apps they can use (and can arrange their own page), guests see their apps, and visitors who don't sign in see the welcome for guests below. It's at <a href="${esc(homeHref)}">${esc(homeHref)}</a>${' '}and at <span class="cl-code">http://home.local</span> when the Network app has a "home" name for Accounts.</p>
    <label class="cl-field"><span>Title:</span><input class="cl-input" name="title" value="${esc(landing.title || '')}" placeholder="Our home network" maxlength="60"></label>
    <label class="cl-field"><span>Message for everyone:</span><textarea class="cl-input" name="message" rows="2" maxlength="400" placeholder="Welcome home!">${esc(landing.message || '')}</textarea></label>
    <label class="cl-field"><span>Welcome for guests and visitors:</span><textarea class="cl-input" name="guestMessage" rows="2" maxlength="400" placeholder="Welcome! Here's the Wi-Fi, and a few things you can use while you're here.">${esc(landing.guestMessage || '')}</textarea></label>
    <div class="ga-row">
      <label class="cl-field"><span>Wi-Fi name (optional):</span><input class="cl-input" name="wifiName" value="${esc(landing.wifiName || '')}" maxlength="64"></label>
      <label class="cl-field"><span>Wi-Fi password (optional):</span><input class="cl-input" name="wifiPassword" value="${esc(landing.wifiPassword || '')}" maxlength="64" autocomplete="off"></label>
    </div>
    <p class="cl-small cl-muted">The Wi-Fi details are shown on the page, to guests and visitors too. Leave them empty to keep them off it.</p>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('globe')} Links for everyone</div>
  <div class="cl-box-body cl-small cl-muted">Other things on your network (Jellyfin, a printer, the Speed Test…). Tick "Visitors too" to show a link before signing in.</div>
  <table class="cl-table"><thead><tr><th>Label</th><th>Address</th><th></th></tr></thead><tbody>${linkRows}</tbody></table>
</div>
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('user')} New guests get</div>
  <div class="cl-box-body">${guestChecks}</div>
</div>
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('network')} App addresses</div>
  <div class="cl-box-body cl-small cl-muted">Where each app's tile goes. Leave empty to use the address Accounts worked out (shown in grey).</div>
  <table class="cl-table"><tbody>${urlRows}</tbody></table>
</div>
<p><button class="cl-btn cl-btn-primary" type="submit">Save</button></p>
</form>`, { csrf, admin: true, pending });
}

// ---------------------------------------------------------------------------
// The landing page itself (/home, or http://home.local).
// ---------------------------------------------------------------------------
const THEMES = { sky: 'Sky', night: 'Night', meadow: 'Meadow', sunset: 'Sunset', plain: 'Plain' };
function homePage({ csrf, landing, person, tiles, links, customize = false, flashMsg, flashKind, signinHeader = '' }) {
  const mine = (person && person.home) || {};
  const theme = THEMES[mine.theme] ? mine.theme : 'sky';
  const name = person ? String(person.displayName || '').split(' ')[0] : '';
  const visitor = !person;
  const guest = Boolean(person && person.guest);
  const tile = (t) => `<a class="hp-tile" href="${esc(t.url)}"${t.external ? ' rel="noopener"' : ''}><span class="hp-logo">${icons.logo(t.logo)}</span><span class="hp-name">${esc(t.name)}</span>${t.about ? `<span class="hp-about">${esc(t.about)}</span>` : ''}</a>`;
  const wifi = landing.wifiName ? `<div class="hp-card hp-wifi"><b>Wi-Fi</b><div>${esc(landing.wifiName)}</div>${landing.wifiPassword ? `<div class="cl-small">Password: <span class="cl-code">${esc(landing.wifiPassword)}</span></div>` : ''}</div>` : '';
  const message = visitor || guest ? (landing.guestMessage || landing.message || '') : (landing.message || '');
  const custom = person && customize ? `<form method="post" action="/home/customize" class="hp-card hp-custom" autocomplete="off">${hidden(csrf)}
    <h2>Arrange your page</h2>
    <label class="cl-field"><span>Colours:</span><select class="cl-input" name="theme">${Object.entries(THEMES).map(([k, v]) => `<option value="${k}"${k === theme ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <fieldset class="ga-fieldset"><legend>Show these apps</legend>${tiles.filter((t) => t.id).map((t) => `<label class="ga-check"><input type="checkbox" name="show_${esc(t.id)}"${(mine.hidden || []).includes(t.id) ? '' : ' checked'}> ${esc(t.name)}</label>`).join('') || '<span class="cl-muted">No apps yet.</span>'}</fieldset>
    <fieldset class="ga-fieldset"><legend>Your own links</legend>${[...(mine.links || []), {}, {}].slice(0, Math.max(2, (mine.links || []).length + 1)).map((l, i) => `<div class="ga-row"><input class="cl-input" name="my_label_${i}" value="${esc(l.label || '')}" placeholder="Label" maxlength="40"><input class="cl-input ga-wide" name="my_url_${i}" value="${esc(l.url || '')}" placeholder="https://…" maxlength="300" inputmode="url"></div>`).join('')}</fieldset>
    <p><button class="cl-btn cl-btn-primary" type="submit">Save</button> <a class="cl-btn" href="/home">Cancel</a></p>
  </form>` : '';
  const shown = tiles.filter((t) => !t.id || !(mine.hidden || []).includes(t.id));
  const own = (mine.links || []).map((l) => ({ name: l.label, url: l.url, logo: 'link', external: true }));
  return page(landing.title || 'Home', `
<div class="hp hp-${theme}">
  <header class="hp-top"><span class="hp-brand">${icons.logo('accounts')}<span>${esc(landing.title || 'Home')}</span></span>
    <span class="hp-right">${person ? `${signinHeader}` : `<a class="cl-btn cl-btn-small" href="/login?next=%2Fhome">Sign in</a>`}</span></header>
  <main class="hp-main">
    <h1 class="hp-hello" data-hello="${esc(name)}">${visitor ? 'Welcome' : `Hello, ${esc(name)}`}</h1>
    <p class="hp-clock" data-clock></p>
    ${flash(flashMsg, flashKind)}
    ${message ? `<p class="hp-message">${esc(message)}</p>` : ''}
    ${custom}
    ${shown.length || own.length ? `<div class="hp-tiles">${shown.map(tile).join('')}${own.map(tile).join('')}</div>` : (visitor ? '' : '<p class="hp-message">No apps here yet. Ask your administrator.</p>')}
    ${links.length ? `<h2 class="hp-h2">Also on the network</h2><div class="hp-tiles small">${links.map((l) => tile({ name: l.label, url: l.url, logo: 'link', external: true })).join('')}</div>` : ''}
    <div class="hp-cards">${wifi}${visitor ? `<div class="hp-card"><b>Live here?</b><div>Sign in to see your own apps.</div><p><a class="cl-btn cl-btn-primary" href="/login?next=%2Fhome">Sign in</a></p></div>` : ''}</div>
    ${person && !customize ? `<p class="hp-foot"><a href="/home?customize=1">Arrange this page</a> &middot; <a href="/me">My account</a></p>` : ''}
  </main>
</div>`);
}

// ---------------------------------------------------------------------------
// The Accounts API: what it is and where to get the clients (built in).
// ---------------------------------------------------------------------------
function developersPage({ csrf, admin, selfUrl, pending }) {
  return shell('Accounts API', 'developers', `
<div class="cl-box">
  <div class="cl-box-title">${icons.svg('book')} Accounts API ${pill('Built in and on', 'ok')}</div>
  <div class="cl-box-body">
    <p>Build your own app on your home accounts: people sign in to it with the same user name and password as everywhere else, and you choose here who may use it. The API is part of Accounts, so there's nothing to install or turn on.</p>
    <table class="ga-facts"><tbody>
      <tr><th>Accounts' address</th><td class="cl-code">${esc(selfUrl)}</td></tr>
      <tr><th>The protocol</th><td><a href="https://github.com/Dalexen/gracechurch-accounts-api/blob/main/docs/protocol.md" target="_blank" rel="noopener">docs/protocol.md</a> and <a href="https://github.com/Dalexen/gracechurch-accounts-api/blob/main/openapi.yaml" target="_blank" rel="noopener">openapi.yaml</a></td></tr>
      <tr><th>Clients</th><td><a href="/developers/accounts-client.js" download>accounts-client.js</a> (Node.js 18+) &middot; <a href="/developers/accounts_client.py" download>accounts_client.py</a> (Python 3.8+), no packages needed</td></tr>
      <tr><th>Examples</th><td><a href="https://github.com/Dalexen/gracechurch-accounts-api/tree/main/examples" target="_blank" rel="noopener">Ten small apps</a> to copy from</td></tr>
    </tbody></table>
    <ol class="cl-steps">
      <li>Copy a client into your app and give it Accounts' address above.</li>
      <li>Start your app. It asks to connect by itself and appears on the <a href="/apps">Apps</a> page; press <b>Allow</b>.</li>
      <li>Choose who may use it on <a href="/access">App access</a>.</li>
    </ol>
  </div>
</div>`, { csrf, admin, pending });
}

module.exports = { signinPage, welcomeStartPage, welcomeAppsPage, welcomePeoplePage, peoplePage, personPage, appsPage, activityPage, mePage, errorPage, accessPage, landingSettingsPage, homePage, developersPage, THEMES };
