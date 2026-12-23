#!/usr/bin/env python3
"""Push cards to the running site without the web UI.

Usage (on the NUC):
  python3 tools/push.py PACK [file.json|-] [--dry-run] [--delete ID ...]
The JSON is a list of cards (or {"items": [...]}). The token is read from .env (DK_PUSH_TOKEN),
so it never appears on the command line. Cards are upserted by id into data/PACK.json.
"""
import json, os, sys, urllib.request, urllib.error
from pathlib import Path

base = Path(__file__).resolve().parent.parent
env = {}
for line in (base / ".env").read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
token = env.get("DK_PUSH_TOKEN") or os.environ.get("DK_PUSH_TOKEN", "")
port = os.environ.get("PORT") or env.get("PORT") or "8004"

args = sys.argv[1:]
if not args:
    sys.exit(__doc__)
dry = "--dry-run" in args
deletes = []
if "--delete" in args:
    i = args.index("--delete"); deletes = args[i + 1:]; args = args[:i]
args = [a for a in args if a != "--dry-run"]
pack = args[0]
items = []
if len(args) > 1:
    raw = sys.stdin.read() if args[1] == "-" else Path(args[1]).read_text(encoding="utf-8")
    data = json.loads(raw)
    items = data.get("items", []) if isinstance(data, dict) else data
body = json.dumps({"pack": pack, "items": items, "delete": deletes, "dry_run": dry}, ensure_ascii=False).encode()
req = urllib.request.Request(f"http://127.0.0.1:{port}/api/push", data=body, method="POST",
                             headers={"Content-Type": "application/json", "Authorization": "Bearer " + token,
                                      "X-Forwarded-Proto": "https", "X-Forwarded-Host": "dailyknowledge.onlte.com"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        print(json.dumps(json.loads(r.read()), ensure_ascii=False, indent=1))
except urllib.error.HTTPError as e:
    print(e.read().decode("utf-8", "replace")); sys.exit(1)
