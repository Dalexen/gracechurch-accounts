"""
accounts_client.py — sign people in with Gracechurch Accounts from your own
app. One file, Python 3.8 or newer, standard library only.

    from accounts_client import AccountsClient

    accounts = AccountsClient(
        url="http://192.168.1.20:8094",     # where Accounts runs
        app="recipes",                      # your app's id: a-z, 0-9 and "-"
        name="Recipes",                     # shown on Accounts' Apps page
        about="Family recipes",             # optional, shown next to it
        state_file="data/accounts.json",    # where the app's key is kept
    )
    accounts.connect()                      # ask to connect (an admin presses Allow)
    r = accounts.sign_in("noah", "their password")
    if r["ok"]:
        user = r["user"]                    # {username, displayName, email, role}
    elif r.get("choose_password"):
        # ask for a new password, then:
        accounts.choose_password("noah", "the one-time password", "new password")

What it does for you:
  * makes the app's key (kept in state_file, readable by your app only) and
    sends Accounts only its SHA-256;
  * keeps a copy of the people who may use your app, with scrambled
    passwords, so sign-in keeps working while Accounts is off;
  * asks to connect again if an administrator removed the app.
The protocol is in docs/protocol.md.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.error
import urllib.request


def _sha256(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


class AccountsClient:
    def __init__(self, url, app, name, state_file, about="", admin_only=False, timeout=8):
        import re
        if not re.fullmatch(r"[a-z0-9-]{1,30}", app or ""):
            raise ValueError('app must be 1-30 characters: a-z, 0-9 and "-".')
        self.url = url.rstrip("/")
        self.app = app
        self.name = name[:40]
        self.about = about[:60]
        self.admin_only = bool(admin_only)
        self.state_file = state_file
        self.timeout = timeout
        try:
            with open(state_file, encoding="utf-8") as f:
                saved = json.load(f)
        except (OSError, ValueError):
            saved = {}
        # id, key: this app's identity. status: new | pending | approved | denied. people: the offline copy.
        self.state = {"id": "", "key": "", "status": "new", "people": [], "syncedAt": 0, **saved}

    # Save the state (the key is a secret: only this app's user can read the file).
    def save(self):
        folder = os.path.dirname(os.path.abspath(self.state_file))
        os.makedirs(folder, exist_ok=True)
        tmp = self.state_file + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self.state, f, indent=1)
        os.replace(tmp, self.state_file)

    # One call to Accounts. Returns {"reachable": False} if it's off or answers
    # with a server error, otherwise {"reachable": True, "status": …, **json}.
    def call(self, method, path, body=None):
        headers = {"Content-Type": "application/json"}
        if self.state["key"]:
            headers["Authorization"] = "Bearer %s.%s" % (self.state["id"], self.state["key"])
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(self.url + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                status, text = r.status, r.read()
        except urllib.error.HTTPError as e:
            status, text = e.code, e.read()
        except (urllib.error.URLError, OSError):
            return {"reachable": False}
        if status >= 500 or status == 404:
            return {"reachable": False}
        try:
            j = json.loads(text or b"{}")
        except ValueError:
            j = {}
        return {"reachable": True, "status": status, **j}

    # Ask to connect (safe to call at every start). Returns the status:
    # "pending" (waiting for an administrator to press Allow), "approved",
    # "denied", or "unreachable".
    def connect(self):
        if not self.state["key"]:
            self.state["id"] = secrets.token_hex(6)                                   # 12 hex characters
            self.state["key"] = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")  # never leaves this app
            self.state["status"] = "new"
            self.save()
        r = self.call("POST", "/api/apps/join", {
            "id": self.state["id"], "app": self.app, "name": self.name, "about": self.about,
            "adminOnly": self.admin_only, "keyHash": _sha256(self.state["key"]),
        })
        if not r["reachable"]:
            return "unreachable"
        if r["status"] == 409:                      # id taken: make a new one
            self.state["key"] = ""
            self.save()
            return self.connect()
        if r["status"] >= 400:
            raise RuntimeError(r.get("error") or "Accounts refused (%s)." % r["status"])
        self.state["status"] = r.get("appStatus", "pending")
        self.save()
        return self.state["status"]

    # Copy the people who may use this app (for signing in while Accounts is off).
    # Returns the list, or None if it couldn't.
    def sync(self):
        r = self.call("GET", "/api/directory")
        if not r["reachable"]:
            return None
        if r["status"] == 401:
            self.state.update(status="new", key="")
            self.save()
            self.connect()
            return None
        if r["status"] == 403:
            self.state["status"] = r.get("appStatus", "pending")
            self.save()
            return None
        if r["status"] != 200 or not isinstance(r.get("people"), list):
            return None
        self.state.update(status="approved", people=r["people"], syncedAt=int(time.time() * 1000))
        self.save()
        return r["people"]

    # Check a user name (or email address) and password. Returns one of:
    #   {"ok": True, "user": {username, displayName, email, role}}     role: "user" or "admin"
    #   {"ok": False, "choose_password": True, "error": …}               a right one-time password
    #   {"ok": False, "not_allowed": True, "error": …}                   this app isn't allowed in Accounts
    #   {"ok": False, "status": …, "error": …}                           wrong, can't use this app, too many tries
    # While Accounts can't be reached, it checks the offline copy (user["offline"] = True).
    def sign_in(self, username, password):
        name = (username or "").strip().lower()
        r = self.call("POST", "/api/auth/check", {"username": name, "password": password or ""})
        if not r["reachable"]:
            user = self.check_offline(name, password)
            if user:
                return {"ok": True, "user": {**user, "offline": True}}
            return {"ok": False, "status": 503, "error": "Accounts can't be reached, and this sign-in isn't remembered here."}
        if r.get("code") == "app-not-allowed":
            return {"ok": False, "status": 403, "not_allowed": True,
                    "error": "This app isn't allowed in Accounts. An administrator can allow it on Accounts' Apps page."}
        if r.get("ok") and r.get("user"):
            return {"ok": True, "user": r["user"]}
        if r.get("code") == "choose-password":
            return {"ok": False, "choose_password": True, "error": r.get("error", "")}
        return {"ok": False, "status": r["status"], "error": r.get("error") or "That user name or password isn't right."}

    # After a one-time password: save the person's own password (in Accounts,
    # and WebMail if they have a mailbox). Returns like sign_in; a password
    # that's too weak gives {"ok": False, "weak_password": True, "error": …}.
    def choose_password(self, username, one_time_password, new_password):
        r = self.call("POST", "/api/auth/choose", {
            "username": (username or "").strip().lower(), "password": one_time_password or "", "newPassword": new_password or "",
        })
        if not r["reachable"]:
            return {"ok": False, "status": 503, "error": "Accounts can't be reached right now. Try again in a minute."}
        if r.get("ok") and r.get("user"):
            self.sync()
            return {"ok": True, "user": r["user"]}
        return {"ok": False, "status": r["status"], "weak_password": r.get("code") == "weak-password",
                "error": r.get("error") or "That didn't work."}

    # The offline check: the person from the last copy whose scrambled
    # password matches, or None. (scrypt, N=16384, r=8, p=1, 32 bytes.)
    def check_offline(self, username, password):
        name = (username or "").strip().lower()
        for p in self.state.get("people") or []:
            names = [str(n).lower() for n in (p.get("names") or [p.get("username")])]
            if name not in names:
                continue
            v = p.get("verifier") or {}
            if not v.get("salt") or not v.get("hash"):
                return None
            got = hashlib.scrypt((password or "").encode("utf-8"), salt=bytes.fromhex(v["salt"]), n=16384, r=8, p=1, dklen=32)
            if not hmac.compare_digest(got, bytes.fromhex(v["hash"])):
                return None
            return {"username": p["username"], "displayName": p.get("displayName", ""), "email": p.get("email", ""), "role": p.get("role", "user")}
        return None

    @property
    def status(self):
        """ "new", "pending", "approved" or "denied". """
        return self.state["status"]
