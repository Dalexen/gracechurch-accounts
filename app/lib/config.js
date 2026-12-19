'use strict';
// ============================================================================
// config.js — every setting Accounts (codename Gracechurch) reads from its
// environment. All are optional; the defaults suit the ZimaOS install.
// ============================================================================

// An environment variable, trimmed, or a default.
function env(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

module.exports = {
  APP_NAME: env('APP_NAME', 'Accounts'),                   // name in the header
  WEB_PORT: Number(env('WEB_PORT', '8094')),               // the pages and the API for the other apps
  DATA_DIR: env('DATA_DIR', '/data'),                      // accounts.json and the sign-ins
  ALLOW_PUBLIC: env('ALLOW_PUBLIC', 'false') === 'true',   // false: only home-network and VPN addresses may connect
  // WebMail's address. With it, people with a mailbox sign in with their
  // WebMail password, "admin" with the WebMail admin password, and adding a
  // person here can give them an email address. Empty = Accounts on its own.
  WEBMAIL_URL: env('WEBMAIL_URL', ''),
  OTP_DAYS: Number(env('OTP_DAYS', '7')),                  // how long a one-time password works
  SYNC_MINUTES: Number(env('SYNC_MINUTES', '5')),          // how often WebMail's mailboxes are compared with the list
};
