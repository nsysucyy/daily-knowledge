import base64
import hashlib
import json
import os
import re
import secrets
import shutil
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
STATE_DIR = BASE_DIR / "state"
DB_PATH = STATE_DIR / "app.db"
INDEX_FILE = BASE_DIR / "index.html"
GAME_FILE = BASE_DIR / "night.html"
ENV_FILE = BASE_DIR / ".env"


def load_dotenv(path: Path):
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        os.environ.setdefault(key, val)


load_dotenv(ENV_FILE)

HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "3000"))
OIDC_CLIENT_ID = os.environ.get("OIDC_CLIENT_ID", "")
OIDC_CLIENT_SECRET = os.environ.get("OIDC_CLIENT_SECRET", "")
OIDC_AUTH_URL = os.environ.get("OIDC_AUTH_URL", "https://sso.onlte.com/oauth/authorize")
OIDC_TOKEN_URL = os.environ.get("OIDC_TOKEN_URL", "https://sso.onlte.com/oauth/token")
OIDC_USERINFO_URL = os.environ.get("OIDC_USERINFO_URL", "https://sso.onlte.com/oauth/userinfo")
# 查「這個人現在還是不是管理員」：帶訪客的登入 cookie 去問，要回 {authenticated, username, role}
SSO_ME_URL = os.environ.get("SSO_ME_URL", "") or "https://onlte.com/api/sso/me"
SSO_COOKIE_RE = re.compile(r"(?:^|;)\s*on4g_sso=([A-Za-z0-9]+)\s*(?:;|$)")
OIDC_SCOPES = os.environ.get("OIDC_SCOPES", "openid profile email")
PUBLIC_BASE_URL = os.environ.get("PUBLIC_BASE_URL", "").rstrip("/")
ADMIN_USERS = {
    u.strip().lower()
    for u in os.environ.get("ADMIN_USERS", "").split(",")
    if u.strip()
}
# Token for scripted pushes (POST /api/push). Empty = push API disabled. Never commit it.
PUSH_TOKEN = os.environ.get("DK_PUSH_TOKEN", "")
SPA_PREFIXES = ("/k/", "/c/")
# 舊的題庫 app（index.html）：今日一題搬到 /daily，/ 讓給遊戲
SPA_PATHS = ("/daily", "/index.html", "/library", "/upload", "/admin")
# 新的遊戲（night.html）
GAME_PATHS = ("/", "/night", "/night.html")
STATIC_DIR = BASE_DIR / "static"
MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".txt": "text/plain; charset=utf-8",
    ".ico": "image/x-icon",
}
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.\-]{0,95}$")

SESSION_COOKIE = "dk_session"
SESSION_TTL_SEC = 60 * 60 * 24 * 30  # 30 days
MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
BACKUP_DIR = STATE_DIR / "backups"
BACKUP_KEEP = 120
PACK_RE = re.compile(r"^[A-Za-z0-9_\-\u4e00-\u9fff][A-Za-z0-9_.\-\u4e00-\u9fff]{0,79}$")
WRITE_LOCK = threading.Lock()


def get_db():
    STATE_DIR.mkdir(exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS oauth_states (
                state TEXT PRIMARY KEY,
                code_verifier TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                sid TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL,
                email TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_progress (
                user_id TEXT NOT NULL,
                item_id TEXT NOT NULL,
                score INTEGER NOT NULL,
                total INTEGER NOT NULL,
                answers_json TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (user_id, item_id)
            );
            """
        )
        cols = {r[1] for r in conn.execute("PRAGMA table_info(sessions)")}
        if "role" not in cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN role TEXT NOT NULL DEFAULT ''")


def is_oauth_configured():
    return bool(OIDC_CLIENT_ID and OIDC_CLIENT_SECRET)


def can_user_upload(user):
    """Admins: SSO role 'admin', or an account listed in ADMIN_USERS."""
    if not user:
        return False
    if (user.get("role") or "").lower() == "admin":
        return True
    if not ADMIN_USERS:
        return False
    candidates = {
        (user.get("email") or "").lower(),
        (user.get("username") or "").lower(),
        (user.get("user_id") or "").lower(),
    }
    return bool(candidates & ADMIN_USERS)


def is_still_admin(user, cookie_header):
    """登入紀錄裡的權限是登入當下的，可能已經過期；管理功能每次都重新問登入服務。問不到就當作不是。"""
    tok = SSO_COOKIE_RE.search(cookie_header or "")
    if not user or not tok:
        return False
    try:
        me = http_json_request(SSO_ME_URL, headers={"Cookie": "on4g_sso=" + tok.group(1)})
    except Exception as e:
        print(f"SSO recheck failed: {type(e).__name__}", flush=True)
        return False
    if not isinstance(me, dict) or me.get("authenticated") is not True:
        return False
    # 要是同一個人，而且現在仍有權限
    if str(me.get("username") or "").lower() != str(user.get("user_id") or "").lower():
        return False
    return can_user_upload({**user, "role": str(me.get("role") or "")})


def validate_item(item, source_file):
    """Validate one card. Two shapes are accepted:
    - an article: content (paragraphs) + quiz
    - a question set (e.g. a mock exam): content may be empty or missing
    Questions are multiple choice (options + answer_index) or open answer (answer text).
    """
    for key in ("id", "category", "title"):
        if key not in item:
            return False, f"{source_file}: 缺少必要欄位 '{key}'"
    iid = str(item["id"])
    if not ID_RE.match(iid):
        return False, f"{source_file} ({iid}): id 只能用英數字、底線、點、連字號（最多 96 字）"
    content = item.get("content", [])
    if content is None:
        content = []
    if not isinstance(content, list) or not all(isinstance(c, str) for c in content):
        return False, f"{source_file} ({iid}): content 必須是文字陣列"
    item["content"] = content
    item.setdefault("summary", "")
    if item.get("quiz") is None:
        item["quiz"] = []
    if not isinstance(item["quiz"], list):
        return False, f"{source_file} ({iid}): quiz 必須是陣列"
    if not item["quiz"] and not content:
        return False, f"{source_file} ({iid}): 沒有內文也沒有題目"
    for idx, q in enumerate(item["quiz"]):
        if not isinstance(q, dict) or not isinstance(q.get("question"), str):
            return False, f"{source_file} ({iid}): 第 {idx + 1} 題缺少 question"
        if "options" in q:
            if not isinstance(q["options"], list) or len(q["options"]) < 2:
                return False, f"{source_file} ({iid}): 第 {idx + 1} 題 options 至少需 2 個選項"
            ans = q.get("answer_index")
            if not isinstance(ans, int) or isinstance(ans, bool) or not (0 <= ans < len(q["options"])):
                return False, f"{source_file} ({iid}): 第 {idx + 1} 題 answer_index 超出範圍"
        elif not isinstance(q.get("answer"), str) or not q["answer"].strip():
            return False, f"{source_file} ({iid}): 第 {idx + 1} 題要有 options+answer_index（選擇題）或 answer（問答題）"
    for key in ("collection", "summary"):
        if key in item and item[key] is not None and not isinstance(item[key], str):
            return False, f"{source_file} ({iid}): {key} 必須是文字"
    return True, None


def load_database():
    DATA_DIR.mkdir(exist_ok=True)
    items_by_id = {}
    errors = []

    for path in sorted(DATA_DIR.glob("*.json")):
        try:
            with path.open("r", encoding="utf-8") as f:
                raw = json.load(f)
        except Exception as e:
            errors.append(f"{path.name}: JSON 解析失敗 ({e})")
            continue

        records = raw if isinstance(raw, list) else [raw]
        for rec in records:
            if not isinstance(rec, dict):
                errors.append(f"{path.name}: 項目必須為 JSON 物件")
                continue
            ok, err = validate_item(rec, path.name)
            if not ok:
                errors.append(err)
                continue
            rec["_source"] = path.name
            items_by_id[str(rec["id"])] = rec

    return {"items": list(items_by_id.values()), "errors": errors}


def sanitize_filename(name: str) -> str:
    stem = Path(name or "uploaded").stem
    stem = re.sub(r"[^a-zA-Z0-9_\-\u4e00-\u9fff]+", "_", stem).strip("_.")
    if not stem:
        stem = f"pack_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
    return f"{stem[:80]}.json"


def unique_data_path(filename: str, overwrite: bool) -> Path:
    DATA_DIR.mkdir(exist_ok=True)
    safe = sanitize_filename(filename)
    target = DATA_DIR / safe
    if overwrite or not target.exists():
        return target
    stem = target.stem
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    candidate = DATA_DIR / f"{stem}_{stamp}.json"
    counter = 1
    while candidate.exists():
        candidate = DATA_DIR / f"{stem}_{stamp}_{counter}.json"
        counter += 1
    return candidate


def atomic_write_json(path: Path, data):
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, path)


def http_json_request(url: str, data: dict = None, headers: dict = None):
    req_headers = {"User-Agent": "DailyKnowledge-OAuthClient/1.0"}
    if headers:
        req_headers.update(headers)
    body = None
    if data is not None:
        body = urllib.parse.urlencode(data).encode("utf-8")
        req_headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=body, headers=req_headers)
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


# ---------------- admin helpers ----------------
class AdminError(Exception):
    pass


def pack_path(pack):
    pack = str(pack or "")
    if pack.endswith(".json"):
        pack = pack[:-5]
    if not PACK_RE.match(pack):
        return None
    return DATA_DIR / f"{pack}.json"


def read_pack(pack):
    p = pack_path(pack)
    if not p:
        raise AdminError("檔名只能用中英文、數字、底線、連字號")
    if not p.exists():
        return p, []
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
    except Exception as e:
        raise AdminError(f"{p.name} 讀取失敗：{e}")
    return p, [r for r in (raw if isinstance(raw, list) else [raw]) if isinstance(r, dict)]


def backup_file(p):
    if not p.exists():
        return
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    shutil.copy2(p, BACKUP_DIR / f"{p.stem}__{stamp}.json")
    olds = sorted(BACKUP_DIR.glob("*.json"), key=lambda x: x.stat().st_mtime)
    for old in olds[:-BACKUP_KEEP]:
        old.unlink(missing_ok=True)


def write_pack(p, records):
    backup_file(p)
    for r in records:
        r.pop("_source", None)
    if records:
        atomic_write_json(p, records)
    elif p.exists():
        p.unlink()


def all_packs():
    DATA_DIR.mkdir(exist_ok=True)
    return sorted(DATA_DIR.glob("*.json"))


def find_item(iid):
    iid = str(iid)
    for p in all_packs():
        try:
            _, recs = read_pack(p.stem)
        except AdminError:
            continue
        for r in recs:
            if str(r.get("id")) == iid:
                return p.stem, r
    return None


def admin_state():
    packs = []
    for p in all_packs():
        try:
            _, recs = read_pack(p.stem)
            bad = None
        except AdminError as e:
            recs, bad = [], str(e)
        st = p.stat()
        packs.append({
            "name": p.stem, "size": st.st_size, "mtime": int(st.st_mtime), "error": bad,
            "items": [{"id": str(r.get("id")), "title": r.get("title", ""), "category": r.get("category", ""),
                       "collection": r.get("collection") or "", "order": r.get("order"),
                       "q": len(r.get("quiz") or []), "paras": len(r.get("content") or [])} for r in recs],
        })
    backups = []
    if BACKUP_DIR.exists():
        for b in sorted(BACKUP_DIR.glob("*.json"), key=lambda x: x.stat().st_mtime, reverse=True)[:60]:
            backups.append({"file": b.name, "pack": b.stem.split("__")[0], "mtime": int(b.stat().st_mtime), "size": b.stat().st_size})
    return {"packs": packs, "backups": backups}


def index_by_pack():
    """{pack: (path, records)} for every readable pack."""
    out = {}
    for p in all_packs():
        try:
            out[p.stem] = read_pack(p.stem)
        except AdminError:
            pass
    return out


def admin_action(path, body):
    if path == "/api/admin/save":
        # upsert one card; orig_id lets the id change; pack may differ from the current one (= move)
        item = body.get("item")
        pack = str(body.get("pack") or "")
        orig = str(body.get("orig_id") or "")
        if not isinstance(item, dict):
            raise AdminError("item 必須是物件")
        item = dict(item)
        item.pop("_source", None)
        for k in ("collection", "summary"):
            if k in item and (item[k] is None or item[k] == ""):
                item.pop(k)
        if "order" in item and item["order"] in (None, ""):
            item.pop("order")
        if "order" in item:
            try:
                item["order"] = int(item["order"])
            except Exception:
                raise AdminError("排序必須是整數")
        ok, verr = validate_item(item, pack or "item")
        if not ok:
            raise AdminError(verr)
        if not item.get("summary"):
            item.pop("summary", None)
        new_id = str(item["id"])
        packs = index_by_pack()
        clash = [k for k, (_, recs) in packs.items() for r in recs if str(r.get("id")) == new_id]
        if clash and new_id != orig:
            raise AdminError(f"id「{new_id}」已經被 {clash[0]} 用了")
        target, trecs = read_pack(pack)
        # remove the old copy wherever it lives
        for k, (p, recs) in packs.items():
            keep = [r for r in recs if str(r.get("id")) not in (orig, new_id)]
            if len(keep) != len(recs) and p != target:
                write_pack(p, keep)
        pos = next((i for i, r in enumerate(trecs) if str(r.get("id")) in (orig, new_id)), None)
        trecs = [r for r in trecs if str(r.get("id")) not in (orig, new_id)]
        if pos is None:
            trecs.append(item)
        else:
            trecs.insert(pos, item)
        write_pack(target, trecs)
        return {"ok": True, "id": new_id, "pack": target.stem}

    if path == "/api/admin/delete":
        ids = {str(x) for x in (body.get("ids") or [])}
        if not ids:
            raise AdminError("沒有指定要刪除的文章")
        n = 0
        for k, (p, recs) in index_by_pack().items():
            keep = [r for r in recs if str(r.get("id")) not in ids]
            if len(keep) != len(recs):
                n += len(recs) - len(keep)
                write_pack(p, keep)
        return {"ok": True, "deleted": n}

    if path == "/api/admin/collection":
        # {name, new_name?, category?, order:[ids], remove:[ids]}
        name = str(body.get("name") or "")
        new_name = body.get("new_name")
        new_name = name if new_name is None else str(new_name).strip()
        category = body.get("category")
        order = [str(x) for x in (body.get("order") or [])]
        remove = {str(x) for x in (body.get("remove") or [])}
        if len(new_name) > 80:
            raise AdminError("系列名稱太長")
        if category is not None and (not isinstance(category, str) or not category.strip()):
            raise AdminError("分類不能空白")
        rank = {iid: i + 1 for i, iid in enumerate(order)}
        changed = 0
        for k, (p, recs) in index_by_pack().items():
            dirty = False
            for r in recs:
                iid = str(r.get("id"))
                member = (name and r.get("collection") == name) or iid in rank
                if not member:
                    continue
                if iid in remove:
                    r.pop("collection", None); r.pop("order", None)
                else:
                    if new_name:
                        r["collection"] = new_name
                    else:
                        r.pop("collection", None)
                    if iid in rank:
                        r["order"] = rank[iid]
                    if category:
                        r["category"] = category.strip()
                dirty = True
                changed += 1
            if dirty:
                write_pack(p, recs)
        return {"ok": True, "changed": changed, "name": new_name}

    if path == "/api/admin/pack":
        action = body.get("action")
        p, recs = read_pack(body.get("pack"))
        if not p.exists():
            raise AdminError("找不到檔案")
        if action == "delete":
            write_pack(p, [])
            return {"ok": True}
        if action == "rename":
            q = pack_path(body.get("new"))
            if not q:
                raise AdminError("新檔名只能用中英文、數字、底線、連字號")
            if q.exists():
                raise AdminError("新檔名已存在")
            backup_file(p)
            os.replace(p, q)
            return {"ok": True, "pack": q.stem}
        raise AdminError("未知的動作")

    if path == "/api/admin/restore":
        name = Path(str(body.get("file") or "")).name
        b = BACKUP_DIR / name
        if not name.endswith(".json") or "__" not in name or not b.exists():
            raise AdminError("找不到備份")
        p = pack_path(name.split("__")[0])
        if not p:
            raise AdminError("備份檔名不正確")
        try:
            raw = json.loads(b.read_text(encoding="utf-8"))
        except Exception as e:
            raise AdminError(f"備份讀取失敗：{e}")
        recs = raw if isinstance(raw, list) else [raw]
        # ids in the backup must not already live in a different pack
        ids = {str(r.get("id")) for r in recs if isinstance(r, dict)}
        for k, (q, others) in index_by_pack().items():
            if q != p and ids & {str(r.get("id")) for r in others}:
                raise AdminError(f"備份裡有文章目前在 {k}，請先處理重複")
        write_pack(p, recs)
        return {"ok": True, "pack": p.stem, "items": len(recs)}

    raise AdminError("未知的管理動作")


class KnowledgeHandler(BaseHTTPRequestHandler):
    def _base_url(self) -> str:
        if PUBLIC_BASE_URL:
            return PUBLIC_BASE_URL
        proto = self.headers.get("X-Forwarded-Proto", "http").split(",")[0].strip()
        host = (
            self.headers.get("X-Forwarded-Host")
            or self.headers.get("Host")
            or f"localhost:{PORT}"
        ).split(",")[0].strip()
        return f"{proto}://{host}"

    def _is_https(self) -> bool:
        return self._base_url().startswith("https://")

    def _send_static(self, path: str):
        """送 static/ 底下的檔案。網址都帶 ?v=，所以可以放心讓瀏覽器快取一陣子。"""
        rel = path[len("/static/"):]
        if not rel or rel.endswith("/"):
            self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found")
            return
        try:
            target = (STATIC_DIR / rel).resolve()
            target.relative_to(STATIC_DIR.resolve())
        except (ValueError, OSError):
            self._send_bytes(403, "text/plain; charset=utf-8", b"Forbidden")
            return
        if not target.is_file():
            self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found")
            return
        ctype = MIME.get(target.suffix.lower(), "application/octet-stream")
        body = target.read_bytes()
        etag = '"%s"' % hashlib.sha256(body).hexdigest()[:16]
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.end_headers()
            return
        # vendor（three.js、字型）很少變，其他的短一點；破快取靠網址的 ?v=
        max_age = 604800 if rel.startswith("vendor/") else 3600
        self._send_bytes(200, ctype, body, extra_headers=[
            ("Cache-Control", f"public, max-age={max_age}"),
            ("ETag", etag),
        ])

    def _send_bytes(self, status: int, content_type: str, body: bytes, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if not any(k.lower() == "cache-control" for k, _ in (extra_headers or [])):
            self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status: int, obj, extra_headers=None):
        payload = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, "application/json; charset=utf-8", payload, extra_headers)

    def _redirect(self, location: str, extra_headers=None):
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()

    def _read_json_body(self, max_bytes=MAX_UPLOAD_BYTES):
        raw_len = self.headers.get("Content-Length")
        if not raw_len:
            return None, "缺少 Content-Length"
        length = int(raw_len)
        if length > max_bytes:
            return None, f"資料量超過上限（最大 {max_bytes // (1024 * 1024)} MB）"
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8")), None
        except Exception as e:
            return None, f"請求 JSON 解析失敗：{e}"

    def _get_session_id(self):
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        cookie = SimpleCookie()
        cookie.load(raw_cookie)
        morsel = cookie.get(SESSION_COOKIE)
        return morsel.value if morsel else None

    def _get_current_user(self):
        sid = self._get_session_id()
        if not sid:
            return None
        now = int(time.time())
        with get_db() as conn:
            row = conn.execute(
                "SELECT sid, user_id, username, email, expires_at, role FROM sessions WHERE sid = ?",
                (sid,),
            ).fetchone()
            if not row:
                return None
            if row["expires_at"] < now:
                conn.execute("DELETE FROM sessions WHERE sid = ?", (sid,))
                return None
            return {
                "user_id": row["user_id"],
                "username": row["username"],
                "email": row["email"],
                "role": row["role"] or "",
            }

    def _cookie_header(self, value: str, max_age: int):
        parts = [
            f"{SESSION_COOKIE}={value}",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            f"Max-Age={max_age}",
        ]
        if self._is_https():
            parts.append("Secure")
        return ("Set-Cookie", "; ".join(parts))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path in GAME_PATHS:
            if not GAME_FILE.exists():
                self._send_bytes(404, "text/plain; charset=utf-8", b"night.html not found")
                return
            self._send_bytes(200, "text/html; charset=utf-8", GAME_FILE.read_bytes())
        elif path.startswith("/static/"):
            self._send_static(path)
        elif path in SPA_PATHS or path.startswith(SPA_PREFIXES):
            if not INDEX_FILE.exists():
                self._send_bytes(404, "text/plain; charset=utf-8", b"index.html not found")
                return
            self._send_bytes(200, "text/html; charset=utf-8", INDEX_FILE.read_bytes())
        elif path == "/api/knowledge":
            self._send_json(200, load_database())
        elif path == "/api/me":
            user = self._get_current_user()
            self._send_json(
                200,
                {
                    "oauth_configured": is_oauth_configured(),
                    "authenticated": bool(user),
                    "user": user,
                    "can_upload": can_user_upload(user),
                },
            )
        elif path == "/api/progress":
            user = self._get_current_user()
            if not user:
                self._send_json(200, {"authenticated": False, "progress": {}})
                return
            with get_db() as conn:
                rows = conn.execute(
                    """
                    SELECT item_id, score, total, answers_json, attempts, updated_at
                    FROM user_progress
                    WHERE user_id = ?
                    """,
                    (user["user_id"],),
                ).fetchall()
            progress = {}
            for r in rows:
                try:
                    answers = json.loads(r["answers_json"])
                except Exception:
                    answers = []
                progress[r["item_id"]] = {
                    "score": r["score"],
                    "total": r["total"],
                    "answers": answers,
                    "attempts": r["attempts"],
                    "updatedAt": r["updated_at"],
                }
            self._send_json(200, {"authenticated": True, "progress": progress})
        elif path.startswith("/api/admin/"):
            self._handle_admin_get(path, parsed.query)
        elif path == "/auth/login":
            self._handle_oauth_login(parsed.query)
        elif path == "/auth/callback":
            self._handle_oauth_callback(parsed.query)
        else:
            self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found")

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/auth/logout":
            sid = self._get_session_id()
            if sid:
                with get_db() as conn:
                    conn.execute("DELETE FROM sessions WHERE sid = ?", (sid,))
            self._send_json(200, {"ok": True}, [self._cookie_header("", 0)])
        elif path == "/api/progress":
            self._handle_save_progress()
        elif path == "/api/upload":
            self._handle_upload()
        elif path == "/api/push":
            self._handle_push()
        elif path.startswith("/api/admin/"):
            self._handle_admin_post(path)
        else:
            self._send_json(404, {"error": "Not Found"})

    def _handle_oauth_login(self, query_str: str = ""):
        if not is_oauth_configured():
            self._send_bytes(
                500,
                "text/plain; charset=utf-8",
                "尚未在 .env 設定 OIDC_CLIENT_ID 與 OIDC_CLIENT_SECRET".encode("utf-8"),
            )
            return

        state = secrets.token_urlsafe(24)
        verifier = secrets.token_urlsafe(64)
        challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest())
            .rstrip(b"=")
            .decode("ascii")
        )
        now = int(time.time())
        with get_db() as conn:
            conn.execute("DELETE FROM oauth_states WHERE created_at < ?", (now - 600,))
            conn.execute(
                "INSERT INTO oauth_states (state, code_verifier, created_at) VALUES (?, ?, ?)",
                (state, verifier, now),
            )

        redirect_uri = f"{self._base_url()}/auth/callback"
        params = urllib.parse.urlencode(
            {
                "response_type": "code",
                "client_id": OIDC_CLIENT_ID,
                "redirect_uri": redirect_uri,
                "scope": OIDC_SCOPES,
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        )
        nxt = urllib.parse.parse_qs(query_str).get("next", ["/"])[0]
        if not (nxt.startswith("/") and not nxt.startswith("//")) or any(c in nxt for c in "\r\n;,"):
            nxt = "/"
        next_cookie = ("Set-Cookie", f"dk_next={urllib.parse.quote(nxt, safe='/')}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=600")
        self._redirect(f"{OIDC_AUTH_URL}?{params}", [next_cookie])

    def _handle_oauth_callback(self, query_str: str):
        qs = urllib.parse.parse_qs(query_str)
        if "error" in qs:
            msg = qs.get("error_description", qs["error"])[0]
            self._send_bytes(400, "text/plain; charset=utf-8", f"OAuth2 授權失敗：{msg}".encode("utf-8"))
            return

        code = qs.get("code", [""])[0]
        state = qs.get("state", [""])[0]
        if not code or not state:
            self._send_bytes(400, "text/plain; charset=utf-8", "缺少 code 或 state 參數".encode("utf-8"))
            return

        now = int(time.time())
        with get_db() as conn:
            row = conn.execute(
                "SELECT code_verifier, created_at FROM oauth_states WHERE state = ?",
                (state,),
            ).fetchone()
            conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))

        if not row or now - row["created_at"] > 600:
            self._send_bytes(400, "text/plain; charset=utf-8", "登入狀態已過期或無效，請重新登入".encode("utf-8"))
            return

        redirect_uri = f"{self._base_url()}/auth/callback"
        try:
            token_res = http_json_request(
                OIDC_TOKEN_URL,
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "client_id": OIDC_CLIENT_ID,
                    "client_secret": OIDC_CLIENT_SECRET,
                    "code_verifier": row["code_verifier"],
                },
            )
            access_token = token_res.get("access_token")
            if not access_token:
                raise RuntimeError("Token 回應缺少 access_token")

            userinfo = http_json_request(
                OIDC_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="replace")
            self._send_bytes(
                502,
                "text/plain; charset=utf-8",
                f"向 SSO 交換憑證失敗 ({e.code})：{err_body}".encode("utf-8"),
            )
            return
        except Exception as e:
            self._send_bytes(502, "text/plain; charset=utf-8", f"向 SSO 驗證失敗：{e}".encode("utf-8"))
            return

        user_id = str(
            userinfo.get("sub")
            or userinfo.get("id")
            or userinfo.get("email")
            or userinfo.get("username")
            or ""
        )
        if not user_id:
            self._send_bytes(502, "text/plain; charset=utf-8", "無法從 UserInfo 取得使用者 ID".encode("utf-8"))
            return

        username = str(
            userinfo.get("preferred_username")
            or userinfo.get("username")
            or userinfo.get("name")
            or userinfo.get("email")
            or user_id
        )
        email = str(userinfo.get("email") or "")
        role = str(userinfo.get("role") or "")

        sid = secrets.token_urlsafe(32)
        expires_at = now + SESSION_TTL_SEC
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO sessions (sid, user_id, username, email, expires_at, role)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (sid, user_id, username, email, expires_at, role),
            )

        back = "/"
        try:
            c = SimpleCookie(); c.load(self.headers.get("Cookie", ""))
            if c.get("dk_next"):
                cand = urllib.parse.unquote(c["dk_next"].value)
                if cand.startswith("/") and not cand.startswith("//"):
                    back = cand
        except Exception:
            pass
        self._redirect(back, [self._cookie_header(sid, SESSION_TTL_SEC), ("Set-Cookie", "dk_next=; Path=/auth; Max-Age=0")])

    def _handle_save_progress(self):
        user = self._get_current_user()
        if not user:
            self._send_json(401, {"error": "請先登入"})
            return

        body, err = self._read_json_body(max_bytes=1024 * 1024)
        if err:
            self._send_json(400, {"error": err})
            return

        item_id = str(body.get("item_id", "")).strip()
        score = body.get("score")
        total = body.get("total")
        answers = body.get("answers", [])
        if not item_id or not isinstance(score, int) or not isinstance(total, int) or not isinstance(answers, list):
            self._send_json(400, {"error": "進度資料格式不正確"})
            return

        now_iso = datetime.now(timezone.utc).isoformat()
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO user_progress (user_id, item_id, score, total, answers_json, attempts, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?)
                ON CONFLICT(user_id, item_id) DO UPDATE SET
                    score = excluded.score,
                    total = excluded.total,
                    answers_json = excluded.answers_json,
                    attempts = user_progress.attempts + 1,
                    updated_at = excluded.updated_at
                """,
                (user["user_id"], item_id, score, total, json.dumps(answers), now_iso),
            )
            row = conn.execute(
                "SELECT attempts FROM user_progress WHERE user_id = ? AND item_id = ?",
                (user["user_id"], item_id),
            ).fetchone()

        self._send_json(200, {"ok": True, "attempts": row["attempts"], "updatedAt": now_iso})

    def _handle_upload(self):
        if not self._require_admin(post=True):
            return

        body, err = self._read_json_body(max_bytes=MAX_UPLOAD_BYTES)
        if err:
            self._send_json(400, {"error": err})
            return

        files = body.get("files")
        overwrite = bool(body.get("overwrite", False))
        if not isinstance(files, list) or len(files) == 0:
            self._send_json(400, {"error": "請至少提供一個 JSON 檔案或內容"})
            return

        saved_files = []
        errors = []
        total_items = 0
        total_questions = 0

        for idx, fobj in enumerate(files):
            if not isinstance(fobj, dict):
                errors.append(f"第 {idx + 1} 筆檔案資料格式錯誤")
                continue
            raw_name = str(fobj.get("filename") or f"upload_{idx + 1}.json")
            raw_text = fobj.get("content")
            if not isinstance(raw_text, str) or not raw_text.strip():
                errors.append(f"{raw_name}: 檔案內容為空")
                continue

            try:
                parsed = json.loads(raw_text)
            except Exception as e:
                errors.append(f"{raw_name}: JSON 語法錯誤 ({e})")
                continue

            records = parsed if isinstance(parsed, list) else [parsed]
            valid_records = []
            for rec in records:
                if not isinstance(rec, dict):
                    errors.append(f"{raw_name}: 陣列內必須都是 JSON 物件")
                    continue
                ok, verr = validate_item(rec, raw_name)
                if not ok:
                    errors.append(verr)
                    continue
                rec.pop("_source", None)
                valid_records.append(rec)

            if not valid_records:
                continue

            target_path = unique_data_path(raw_name, overwrite)
            backup_file(target_path)
            atomic_write_json(target_path, valid_records)
            q_count = sum(len(r["quiz"]) for r in valid_records)
            total_items += len(valid_records)
            total_questions += q_count
            saved_files.append(
                {
                    "filename": target_path.name,
                    "items": len(valid_records),
                    "questions": q_count,
                }
            )

        status = 200 if saved_files else 400
        self._send_json(
            status,
            {
                "ok": bool(saved_files),
                "saved_files": saved_files,
                "total_items": total_items,
                "total_questions": total_questions,
                "errors": errors,
            },
        )

    def _handle_push(self):
        """Scripted push: Authorization: Bearer <DK_PUSH_TOKEN>.
        body: {"pack": "ds-ch5-9", "items": [...], "delete": ["id", ...], "dry_run": false}
        Items are upserted by id into data/<pack>.json; other packs are untouched.
        """
        auth = self.headers.get("Authorization", "")
        tok = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        if not PUSH_TOKEN or not tok or not secrets.compare_digest(tok, PUSH_TOKEN):
            self._send_json(403, {"error": "push token 不正確或未啟用"})
            return
        body, err = self._read_json_body(max_bytes=MAX_UPLOAD_BYTES)
        if err or not isinstance(body, dict):
            self._send_json(400, {"error": err or "body 必須是 JSON 物件"})
            return
        pack = re.sub(r"[^A-Za-z0-9_\-]+", "_", str(body.get("pack") or "")).strip("_")[:80]
        if not pack:
            self._send_json(400, {"error": "需要 pack（存檔名稱，英數字）"})
            return
        items = body.get("items") or []
        deletes = {str(x) for x in (body.get("delete") or [])}
        if not isinstance(items, list):
            self._send_json(400, {"error": "items 必須是陣列"})
            return
        errors, valid = [], []
        for rec in items:
            if not isinstance(rec, dict):
                errors.append("items 內必須都是物件")
                continue
            ok, verr = validate_item(rec, pack)
            if ok:
                rec.pop("_source", None)
                valid.append(rec)
            else:
                errors.append(verr)
        if errors:
            self._send_json(400, {"ok": False, "errors": errors})
            return
        target = DATA_DIR / f"{pack}.json"
        existing = []
        if target.exists():
            try:
                raw = json.loads(target.read_text(encoding="utf-8"))
                existing = raw if isinstance(raw, list) else [raw]
            except Exception as e:
                self._send_json(500, {"error": f"現有檔案讀取失敗：{e}"})
                return
        by_id = {str(r.get("id")): r for r in existing if isinstance(r, dict)}
        added = sum(1 for r in valid if str(r["id"]) not in by_id)
        for r in valid:
            by_id[str(r["id"])] = r
        removed = [i for i in deletes if by_id.pop(i, None) is not None]
        base = self._base_url()
        result = {"ok": True, "pack": pack, "added": added, "updated": len(valid) - added,
                  "deleted": len(removed), "total_in_pack": len(by_id),
                  "urls": [f"{base}/k/{urllib.parse.quote(str(r['id']))}" for r in valid]}
        if body.get("dry_run"):
            result["dry_run"] = True
            self._send_json(200, result)
            return
        DATA_DIR.mkdir(exist_ok=True)
        backup_file(target)
        if by_id:
            atomic_write_json(target, list(by_id.values()))
        elif target.exists():
            target.unlink()
        self._send_json(200, result)


    # ---------------- admin: manage packs, series and cards ----------------
    def _log_denied(self, user):
        """登入了但沒權限：給 status.onlte.com 管理員區的「擋下紀錄」。cookie 和 ? 後面的內容不可以印"""
        if not user:
            return
        name = re.sub(r"[^\w.@-]", "_", str(user.get("username") or ""))[:60] or "?"
        ip = re.sub(r"[^0-9A-Fa-f.:]", "", (self.headers.get("X-Real-IP") or self.headers.get("X-Forwarded-For") or "").split(",")[0])[:45]
        print(f"deny user={name} ip={ip or '-'} path={self.path.split('?')[0][:80]}", flush=True)

    def _require_admin(self, post=False):
        user = self._get_current_user()
        if not can_user_upload(user):
            self._log_denied(user)
            self._send_json(403, {"error": "需要管理員權限（請用 SSO 管理員帳號登入）"})
            return None
        if not is_still_admin(user, self.headers.get("Cookie")):
            self._log_denied(user)
            self._send_json(403, {"error": "管理員身分要重新確認，請登出後再登入一次"})
            return None
        if post:
            # same-origin JSON only (a cross-site form cannot set this content type without a preflight)
            if "application/json" not in (self.headers.get("Content-Type") or ""):
                self._send_json(415, {"error": "需要 application/json"})
                return None
            origin = self.headers.get("Origin")
            if origin and urllib.parse.urlparse(origin).netloc != (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or ""):
                self._send_json(403, {"error": "來源不符"})
                return None
        return user

    def _handle_admin_get(self, path, query):
        if not self._require_admin():
            return
        qs = urllib.parse.parse_qs(query)
        if path == "/api/admin/state":
            self._send_json(200, admin_state())
        elif path == "/api/admin/item":
            iid = (qs.get("id") or [""])[0]
            found = find_item(iid)
            if not found:
                self._send_json(404, {"error": "找不到這篇"})
                return
            pack, rec = found
            self._send_json(200, {"pack": pack, "item": rec})
        elif path == "/api/admin/download":
            pack = (qs.get("pack") or [""])[0]
            p = pack_path(pack)
            if not p or not p.exists():
                self._send_json(404, {"error": "找不到檔案"})
                return
            self._send_bytes(200, "application/json; charset=utf-8", p.read_bytes(),
                             [("Content-Disposition", f"attachment; filename*=UTF-8''{urllib.parse.quote(p.name)}")])
        else:
            self._send_json(404, {"error": "Not Found"})

    def _handle_admin_post(self, path):
        user = self._require_admin(post=True)
        if not user:
            return
        body, err = self._read_json_body()
        if err or not isinstance(body, dict):
            self._send_json(400, {"error": err or "body 必須是 JSON 物件"})
            return
        try:
            with WRITE_LOCK:
                result = admin_action(path, body)
        except AdminError as e:
            self._send_json(400, {"error": str(e)})
            return
        print(f"[admin] {user.get('username')} {path} {json.dumps(result, ensure_ascii=False)[:200]}")
        self._send_json(200, result)

    def log_message(self, format, *args):
        print(f"[{self.address_string()}] {format % args}")


if __name__ == "__main__":
    DATA_DIR.mkdir(exist_ok=True)
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), KnowledgeHandler)
    print(f"Daily Knowledge Server running at http://localhost:{PORT}")
    print(f"OAuth2 configured: {is_oauth_configured()} | Data dir: {DATA_DIR}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")