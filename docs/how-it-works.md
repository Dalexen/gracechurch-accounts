# How Gracechurch Accounts works

## The list (lib/store.js)

Everything is in one file, `/data/accounts.json`, readable by this app only:

- **people**: user name, name, email address and aliases (for people with a
  WebMail mailbox), a password *verifier*, whether they're on a one-time
  password, whether they're turned off, and a role per app:
  `none`, `user` or `admin`. If no role is set for an app, people may use it,
  except the admin-only apps (NetBoot, Network). `admin` is administrator
  everywhere and can't be changed.
- **apps**: each app that asked to connect: its kind (`arcade`, `webmail`…),
  a SHA-256 of its key, its status (`pending`, `approved`, `denied`), where it
  called from and when.
- **log**: the newest 300 changes, shown on the Activity page.

## Passwords (lib/people.js)

Accounts never stores a password, only a **verifier**: scrypt of the
password with a random 16-byte salt (`{ salt, hash }` in hex; the same format
as the apps' `lib/signin.js`).

Who decides whether a password is right:

| Person | WebMail answering | WebMail off |
| --- | --- | --- |
| Has a WebMail mailbox | WebMail (`/api/auth/check`). A good answer updates the verifier; a wrong password that the verifier still accepts means it was changed in WebMail, so the verifier is dropped. | The verifier. |
| `admin`, with `WEBMAIL_URL` | WebMail (the WebMail admin password), learned the same way. | The verifier. |
| Everyone else ("app-only"), or no `WEBMAIL_URL` | The verifier. | The verifier. |

A name Accounts doesn't know yet is asked of WebMail too: if WebMail accepts
it (a mailbox made in WebMail a minute ago), the person is added at once.

A **one-time password** (three words and a number) stops working after
`OTP_DAYS`. It's always checked against Accounts' own verifier, even for
people with a mailbox, so WebMail isn't needed for it. Apps get
`403 { code: "choose-password" }` for it: their sign-in page asks the person
to choose their own password, and sends it with
`POST /api/auth/choose { username, password: <one-time>, newPassword }`.
Accounts saves it (and in WebMail, for people with a mailbox) and answers
like a sign-in. People can also choose it in WebMail or on Accounts' My
account page. Until then, apps get no verifier for them.

## How an app connects

Each app's `lib/signin.js` does this when `ACCOUNTS_URL` is set:

1. **Join.** It makes an id (12 hex) and a random key, keeps both in its own
   `signin.json`, and sends `POST /api/apps/join { id, app, name, keyHash }`,
   where `keyHash` is a SHA-256 of the key. The app appears on the Apps page
   as *Waiting*. At most 20 apps can wait at once.
2. **Allow.** The administrator presses Allow. From then on the app sends
   `Authorization: Bearer <id>.<key>` with every call; Accounts compares a
   SHA-256 of the key with the one it kept.
3. **Copy the list.** Every five minutes (every minute while waiting) the app
   calls `GET /api/directory` and keeps the answer: the people who may use
   it, each with their user name, other names (email address, aliases), name,
   role and verifier. People who lost access are signed out of the app.
4. **Check a sign-in.** `POST /api/auth/check { username, password }`.
   Accounts checks the password (above), whether the person is turned off,
   and their role for that app, and answers
   `{ ok: true, user: { username, displayName, email, role } }` or an error
   (`code: "choose-password"` for a right one-time password).

If an app's id is unknown (removed on the Apps page), it gets 401 and asks to
join again. An app that's waiting or refused gets `code: "app-not-allowed"`
and uses its other ways of signing people in.

All of `/api/` answers only home-network and VPN addresses. The protocol is
documented for other apps in the
[Accounts API](https://github.com/Dalexen/gracechurch-accounts-api)
repository; apps other than the home ones may send `about` and `adminOnly`
when they join, and once allowed they're listed on each person's page.

## When Accounts is off

Each app checks a sign-in against its copy of the list (the verifiers), so
the same user names and passwords keep working. People who aren't on the
copy (turned off, or without access to that app) aren't let in, even through
WebMail. An app that was never allowed uses WebMail's sign-in, or its own
admin password, as before Accounts existed.

## WebMail (lib/webmail.js)

WebMail joins like any other app, and also sends a second key, the
**provisioning key**, with its join request. Once allowed, Accounts uses
that key to manage mailboxes through WebMail's `/api/provision/...`:

- `GET users`: every mailbox. Every `SYNC_MINUTES` (and when the People page
  opens) Accounts adds new mailboxes to the list, refreshes names and
  aliases, and takes off the list anyone whose mailbox was removed in WebMail.
- `POST create`: "Give them an email address" when adding someone.
- `POST password`: resets and password changes for people with a mailbox
  (so WebMail, mail apps and every other app always agree).
- `POST name`: Rename.
- `POST remove`: removing someone who has a mailbox deletes it (after a tick
  box and an "Are you sure?").

In the other direction WebMail tells Accounts (`POST /api/apps/password`)
when someone changes their password in WebMail, and copies who is turned off:
those people can't open WebMail's pages, and WebMail no longer vouches for
them to other apps. Their mail still arrives.

## Signing in to Accounts

Accounts uses the same `lib/signin.js` as the other apps, with its own check
(`verify`). Everyone on the list may sign in to see My account; only people
with the Administrator role for Accounts see People, Apps and Activity.
## First-use setup

On a new install (no `WEBMAIL_URL` and no administrator password yet) every
page leads to `/welcome`: a welcome, then the administrator's sign-in. Either
WebMail's address (checked, then saved in `accounts.json` as
`settings.webmailUrl`; the `WEBMAIL_URL` setting wins over it) or a password
for Accounts' own `admin`. After signing in, the administrator sees
`/welcome/apps` (Accounts' address, how to connect each app, Allow buttons)
and `/welcome/people`, until **Finish** sets `onboarded`. Installs from before
this existed, with apps or people already, count as set up.
