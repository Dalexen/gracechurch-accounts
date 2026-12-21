# Gracechurch Accounts

**Accounts** (codename Gracechurch) keeps one list of people for all your
home apps (WebMail, Arcade, Podcasts, Wiki, Backups, NetBoot, Network and
Virtual Machines, plus your own through the [Accounts API](https://github.com/Dalexen/gracechurch-accounts-api)),
and which apps each person may use. Everyone signs in everywhere with the
same user name and password.

- **First-use setup**: a short welcome that walks you through the
  administrator's sign-in (WebMail's admin password, or one of its own),
  connecting the apps and adding people.
- **People**: add someone once, with a one-time password or one you set,
  and (with WebMail connected) an email address in WebMail at the same time.
  Reset passwords, turn people off and on, rename and remove them.
- **Access per app**: for each person and app, *No access*, *Can use* or
  *Administrator*. NetBoot and Network are for administrators only.
- **Apps connect by themselves**: set `ACCOUNTS_URL` in an app and it asks to
  connect; you press **Allow** on the Apps page.
- **Every app still runs on its own.** Each app keeps a scrambled copy of the
  passwords of the people who may use it, so sign-ins keep working while
  Accounts is off, and an app without `ACCOUNTS_URL` works as it always did
  (WebMail's sign-in, or its own admin password).
- **One-time passwords work everywhere**: at their first sign-in, in any home
  app, a new person chooses their own password right there. No WebMail
  needed.
- **My account**: everyone can change their own password; the new one works
  in every app, and in WebMail and mail apps if they have a mailbox.
- **Passwords are never stored**: only scrypt "verifiers". Apps prove who
  they are with a key Accounts keeps only a SHA-256 of.
- A classic late-2000s look (the "Classic Live" theme shared with
  [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail),
  [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot),
  [Rosings Arcade](https://github.com/Dalexen/rosings-arcade),
  [Longbourn Podcasts](https://github.com/Dalexen/longbourn-podcasts),
  [Lambton Wiki](https://github.com/Dalexen/lambton-wiki),
  [Meryton Network](https://github.com/Dalexen/meryton-network),
  [Hunsford Backups](https://github.com/Dalexen/hunsford-backups) and
  [Kympton Virtual Machines](https://github.com/Dalexen/kympton-vms)).
- Plain Node.js with no npm packages; every line is commented.


## What's new in 1.1.0

- **Updates itself**: an Updates page for administrators checks GitHub for new releases, installs one with a click, and can install them by itself at night (3–5 a.m.).
- **Remember this computer**: a box on the sign-in page keeps you signed in on that device for 30 days.
- **App access**: one grid of people and apps; close an app to everyone but administrators.
- **Guests**: guest accounts with an end date, using only the apps you pick (Arcade, Podcasts and Wiki by default).
- **Home page**: a customizable landing page for the home network (Wi-Fi details, links, a welcome message), with each person's apps as tiles; visitors see it too if you want.
- **Accounts API page**: the clients and the protocol for building your own apps, served by Accounts. The home apps on the same server connect to Accounts by themselves.

## Install on ZimaOS or CasaOS

App Store › Custom install › **Import**, paste [zimaos/compose.yaml](zimaos/compose.yaml),
set `WEBMAIL_URL` to your WebMail's address (or leave it empty), Install.
Open `http://<server>:8094`.

## First use

Without `WEBMAIL_URL`, the first visit shows a welcome and then asks how the
administrator signs in: type your WebMail's address (then sign in as
`admin` with WebMail's admin password), or choose a password for Accounts'
own administrator. After signing in, two more steps: **Apps** (how to
connect each app, with Allow buttons as they ask) and **People**. With
`WEBMAIL_URL` set, sign in as `admin` with WebMail's admin password and the
same two steps follow.

## Install with Docker Compose

```bash
git clone https://github.com/Dalexen/gracechurch-accounts.git
cd gracechurch-accounts
docker compose up -d
```

## Connect your apps

1. In each app's settings, set `ACCOUNTS_URL` to `http://<Accounts' server>:8094`
   (WebMail too). The app restarts and asks to connect.
2. Open Accounts › **Apps** and press **Allow** next to each app you recognise.
3. That's all. People you add in Accounts can now sign in to the apps they
   may use, and everyone with a WebMail mailbox is on the list already.

An app that runs on its own can be connected from its first-use screen too:
choose **Sign in with your home accounts** and type Accounts' address.

## Your own apps

Other apps can sign people in with the same accounts: see the
[Accounts API](https://github.com/Dalexen/gracechurch-accounts-api) (the
protocol, an OpenAPI description, and one-file clients for Node.js and
Python). Once allowed, they're listed on each person's page like the home
apps.

## Settings

As environment variables, all optional:

| Variable | Default | What it does |
| --- | --- | --- |
| `WEBMAIL_URL` | (none) | WebMail's address. People with a mailbox sign in with their WebMail password, `admin` with the WebMail admin password, and new people can get an email address. (Can also be typed during first-use setup; this setting wins.) |
| `WEB_PORT` | `8094` | The pages and the API for the other apps. |
| `DATA_DIR` | `/data` | `accounts.json` (the list) and the sign-ins. |
| `OTP_DAYS` | `7` | How long a one-time password works. |
| `SYNC_MINUTES` | `5` | How often WebMail's mailboxes are compared with the list. |
| `ALLOW_PUBLIC` | `false` | `true` answers any address (not recommended). The API for apps always answers only your own network. |
| `APP_NAME` | `Accounts` | The name in the header. |

## Documentation

- [docs/how-it-works.md](docs/how-it-works.md): people, passwords, how apps connect, and what happens when Accounts is off.
- [docs/files.md](docs/files.md): a guide to every file.

## License

MIT, see [LICENSE](LICENSE).
