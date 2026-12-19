"""Run over SSH. Dev provisioning uses sudo; Prod promotion runs as ubuntu."""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request

HOME = Path("/home/ubuntu")
PROD = HOME / "habittracker"
DEV = Path("/srv/habittracker-dev")
USER = "habittracker-dev"
NODE = HOME / ".nvm/versions/node/v22.22.3/bin/node"


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(value):
    require(re.fullmatch("[0-9a-f]{64}", value), "Expected exact SHA-256 or AUD")
    return value


def verified(path, sha):
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == digest(sha), "Hash mismatch")
    return data


def config(root):
    return dict(line.split("=", 1) for line in (root / "config/app.env").read_text().splitlines()
                if "=" in line and not line.startswith("#"))


def write_config(values):
    path = DEV / "config/app.env"
    temp = path.with_suffix(".tmp")
    temp.write_text("".join(f"{k}={v}\n" for k, v in values.items()))
    temp.chmod(0o600)
    temp.replace(path)


def service(root, action):
    prefix = ["sudo", "-n"] if root == PROD else []
    name = "habittracker" if root == PROD else USER
    subprocess.run(prefix + ["systemctl", action, name], check=True, timeout=40)


def provision(unit):
    try:
        account = pwd.getpwnam(USER)
    except KeyError:
        subprocess.run(["useradd", "--system", "--user-group", "--no-create-home",
                        "--home-dir", str(DEV), "--shell", "/usr/sbin/nologin", USER], check=True)
        account = pwd.getpwnam(USER)
    require(account.pw_dir == str(DEV) and account.pw_uid != 0, "Unexpected service account")
    for name in ["", "releases", "config", "data", "archives"]:
        folder = DEV / name
        folder.mkdir(exist_ok=True)
        require(folder.resolve() == folder, "Unexpected symlink")
        folder.chmod(0o700 if name in ("data", "config") else 0o755)
    os.chown(DEV / "data", account.pw_uid, account.pw_gid)
    if not (DEV / "node").exists():
        shutil.copyfile(NODE, DEV / "node")
        (DEV / "node").chmod(0o755)
    if not (DEV / "config/app.env").exists():
        p = config(PROD)
        write_config(dict(APP_ENV="dev", PORT="3189", PUBLIC_URL="https://habit-tracker-dev.jrstudio-sw.com",
                          DATABASE_PATH=str(DEV / "data/habittracker.sqlite"), DATA_OWNER_ID=USER,
                          ACCESS_TEAM_DOMAIN=p["ACCESS_TEAM_DOMAIN"], ACCESS_ALLOWED_EMAIL=p["ACCESS_ALLOWED_EMAIL"],
                          PROD_AUDIENCE=digest(p["ACCESS_AUDIENCE"]), ACCESS_AUDIENCE="",
                          HERMES_API_URL="http://127.0.0.1:8642", HERMES_API_KEY=p["HERMES_API_KEY"]))
    target = Path("/etc/systemd/system/habittracker-dev.service")
    if not target.exists() or target.read_bytes() != unit:
        target.write_bytes(unit)
        target.chmod(0o644)
        subprocess.run(["systemctl", "daemon-reload"], check=True)


def unpack(root, sha, data):
    dest = root / "releases" / digest(sha)
    if dest.exists():
        require(dest.is_dir() and not dest.is_symlink(), "Invalid release")
        return dest
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        folder = Path(tmp) / "app"
        folder.mkdir()
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            for member in tar.getmembers():
                require(member.isfile() or member.isdir(), "Unexpected archive member")
                require(not member.name.endswith((".sqlite", ".env", ".pem")), "Unexpected private file")
            tar.extractall(folder, filter="data")
        for file in [folder, *folder.rglob("*")]:
            file.chmod(0o755 if file.is_dir() else 0o644)
        for name in ("server/ubuntu.cjs", "dist/client/sw.js", "dist/server/records-api.js"):
            require((folder / name).is_file(), "Incomplete release")
        folder.rename(dest)
    return dest


def health(root):
    dev = root == DEV
    base = "http://127.0.0.1:" + ("3189" if dev else "3187")
    settings = config(root)
    for _ in range(40):
        try:
            with urllib.request.urlopen(base + "/health", timeout=2) as response:
                status = json.load(response)
            break
        except OSError:
            time.sleep(.25)
    else:
        raise RuntimeError("Service not reachable")
    require(status.get("status") == "ok" and status.get("authenticationConfigured") is
            (bool(settings["ACCESS_AUDIENCE"]) if dev else True), "Access readiness failure")
    request = urllib.request.Request(base + "/api/expenses/status",
                                    headers={"Host": settings["PUBLIC_URL"].split("//")[1]})
    try:
        urllib.request.urlopen(request, timeout=3)
    except urllib.error.HTTPError as error:
        require(error.code == 401, "Unexpected API result")
    else:
        raise RuntimeError("Unprotected API")
    print("Healthy; Access configured:", status["authenticationConfigured"], "unauthenticated API: 401")


def link(root, name, dest):
    tmp = root / (name + "-" + str(time.time_ns()))
    tmp.symlink_to(dest)
    tmp.replace(root / name)


def switch(root, dest):
    current = root / "current"
    previous = current.resolve(strict=True) if current.is_symlink() else None
    if previous:
        require(previous.parent == root / "releases", "Invalid previous version")
    link(root, "current", dest)
    try:
        service(root, "restart")
        health(root)
    except Exception:
        if previous:
            link(root, "current", previous)
            service(root, "restart")
            health(root)
        else:
            service(root, "stop")
            current.unlink()
        raise
    if previous and previous != dest:
        link(root, "previous", previous)
    print("Running", dest.name)

def production(action, sha, flag):
    require(flag == "--confirm-prod" and os.getuid() == pwd.getpwnam("ubuntu").pw_uid, "Explicit promotion only")
    current = (PROD / "current").resolve(strict=True)
    require(current.parent == PROD / "releases" and (current / "server/ubuntu.cjs").is_file(), "Rollback unavailable")
    settings = config(PROD)
    db = PROD / "data/habittracker.sqlite"
    require(settings["DATABASE_PATH"] == str(db) and settings["PORT"] == "3187" and
            settings["PUBLIC_URL"] == "https://habit-tracker.jrstudio-sw.com", "Wrong production settings")
    if action == "promote":
        require((DEV / "accepted-candidate").read_text().strip() == digest(sha), "Not the tested Dev release")
        require((DEV / "current").resolve(strict=True) == DEV / "releases" / sha, "Dev version changed")
        data = verified(DEV / "archives" / (sha + ".tgz"), sha)
        require(not (PROD / "releases" / sha).exists(), "Use rollback for an existing release")
        dest = unpack(PROD, sha, data)
    else:
        require(current.name == digest(sha), "Specify running release to roll back")
        dest = (PROD / "previous").resolve(strict=True)
        require(dest.parent == PROD / "releases" and (dest / "server/ubuntu.cjs").is_file(), "Invalid rollback")
    backup = PROD / "data/backups" / ("before-" + action + "-" + str(time.time_ns()) + ".sqlite")
    backup.parent.mkdir(exist_ok=True)
    with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True) as source, sqlite3.connect(backup) as copy:
        source.backup(copy)
        require(copy.execute("pragma quick_check").fetchone()[0] == "ok", "Invalid backup")
    print("Verified snapshot", backup.name)
    switch(PROD, dest)


def fixtures(action):
    # Execute as the sandboxed user, never open a Dev-controlled database as root.
    path = DEV / "data/habittracker.sqlite"
    require(path.is_file() and path.resolve() == path, "Missing Dev database")
    with sqlite3.connect(path) as db:
        if action == "reset":
            db.execute("DELETE FROM account_records WHERE user_id=?", (USER,))
        else:
            task = dict(id="dev-example", title="DEV Test", frequency="daily", coins=10,
                        note="", category="生活", createdAt="2026-01-01", completed=[])
            data = dict(version=1, demo=False, tasks=[task])
            require(not db.execute("SELECT 1 FROM account_records WHERE user_id=? AND kind='tasks'",(USER,)).fetchone(), "Dev tasks already exist")
            db.execute("INSERT INTO account_records(user_id,kind,revision,data) VALUES(?,?,?,?)",
                       (USER, "tasks", 1, json.dumps(data)))
        print("Dev fixtures:", action)


def main(action, *args):
    os.umask(0o077)
    if action in ("promote","rollback"):
        with (PROD / ".release-lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            production(action, *args)
        return
    require(os.getuid() == 0, "Dev provisioning requires sudo")
    with Path("/run/habittracker-dev.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if action == "deploy":
            sha, unit = map(digest, args)
            archive = HOME / ("habit-dev-" + sha + ".tgz")
            unit_path = HOME / ("habit-dev-" + unit + ".service")
            data = verified(archive, sha)
            provision(verified(unit_path, unit))
            saved = DEV / "archives" / (sha + ".tgz")
            saved.write_bytes(data)
            saved.chmod(0o644)
            switch(DEV, unpack(DEV, sha, data))
            marker = DEV / "accepted-candidate"
            marker.write_text(sha)
            marker.chmod(0o644)
            archive.unlink()
            unit_path.unlink()
        elif action == "status":
            subprocess.run(["systemctl","show",USER,"-p","ActiveState","-p","ActiveEnterTimestamp",
                            "-p","RuntimeMaxUSec","-p","MemoryCurrent","-p","MemoryMax","-p","CPUQuotaPerSecUSec"],check=True)
            print("Dev release", (DEV / "current").resolve().name, "Access configured", bool(config(DEV)["ACCESS_AUDIENCE"]))
        elif action == "stop":
            service(DEV, "stop")
        elif action in ("start", "access"):
            if action == "access":
                aud = digest(args[0])
                values = config(DEV)
                require(aud != values["PROD_AUDIENCE"], "Prod AUD forbidden")
                write_config({**values, "ACCESS_AUDIENCE":aud})
            service(DEV, "restart")
            health(DEV)
        elif action in ("seed", "reset"):
            require(action=="seed" or args==("--confirm-dev",), "Dev reset confirmation missing")
            service(DEV, "stop")
            try:
                os.setgroups([])
                pid = os.fork()
                if pid == 0:
                    u = pwd.getpwnam(USER)
                    os.setgid(u.pw_gid)
                    os.setuid(u.pw_uid)
                    fixtures(action)
                    sys.stdout.flush()
                    os._exit(0)
                require(os.waitpid(pid,0)[1]==0, "Dev fixture operation failed")
            finally:
                if os.getuid()==0:
                    service(DEV, "start")
                    health(DEV)
        else:
            raise ValueError("Unsupported action")


if __name__ == "__main__":
    main(*sys.argv[1:])
