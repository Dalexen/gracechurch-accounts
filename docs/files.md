# A guide to every file

Every source file starts with a header explaining its job, and the code is
commented throughout.

| File | What it does |
| --- | --- |
| `compose.yaml` | Docker Compose for any server: port 8094, `./data`. |
| `zimaos/compose.yaml` | The same for ZimaOS/CasaOS import; downloads the app code from the GitHub release; WebMail's address. |
| `Dockerfile` | `node:22-alpine` and the app code. Nothing else is needed. |
| `app/server.js` | The web server: the pages (People, a person, Apps, Activity, My account, first-use setup at /welcome) and the API for the other apps (join, directory, sign-in check, choosing a password after a one-time password, WebMail's password changes). |
| `app/lib/config.js` | Settings from environment variables. |
| `app/lib/util.js` | HTML escaping, reading forms and JSON, responses, CSRF tokens, the home-network check, app keys, rate limiting, one-time passwords and the password rule. |
| `app/lib/store.js` | `accounts.json`: people, apps and the activity list. |
| `app/lib/people.js` | The rules: the apps Accounts knows, roles, finding someone by name or address, checking passwords (with WebMail), setting passwords, and comparing the list with WebMail's mailboxes. |
| `app/lib/webmail.js` | Talking to WebMail: its sign-in check and its mailbox API. |
| `app/lib/signin.js` | The shared sign-in helper (the same file as in the other apps; here it uses Accounts' own check). Sign-ins are kept across restarts in `sessions.json` (hashed ids only). |
| `app/lib/views.js` | The HTML of every page. |
| `app/lib/icons.js` | The shared "Classic Live" icon set and app logos. |
| `app/public/classic.css` | The shared "Classic Live" theme. |
| `app/public/style.css` | This app's own styles. |
| `app/public/app.js` | Switches the password box on only for "Set it now" when adding someone. |
| `app/public/icons.js` | The icon set for the browser. |
| `app/public/dialog.js` | The shared "Are you sure?" and notice boxes, drawn inside the page in the classic look (the browser's own `confirm()` pop-ups don't show in some embedded browsers). Forms with `data-confirm` ask through it. |
| `app/public/icon.svg` | The app's icon (dashboard tile and browser tab). |
