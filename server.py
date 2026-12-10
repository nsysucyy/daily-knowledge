import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "0.0.0.0"
PORT = 3000
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
INDEX_FILE = BASE_DIR / "index.html"


def validate_item(item, source_file):
    required = ["id", "category", "title", "summary", "content", "quiz"]
    for key in required:
        if key not in item:
            return False, f"{source_file}: 缺少必要欄位 '{key}'"

    if not isinstance(item["content"], list) or len(item["content"]) == 0:
        return False, f"{source_file} ({item.get('id')}): content 必須為非空陣列"

    if not isinstance(item["quiz"], list) or len(item["quiz"]) == 0:
        return False, f"{source_file} ({item.get('id')}): quiz 必須為非空陣列"

    for idx, q in enumerate(item["quiz"]):
        if not all(k in q for k in ("question", "options", "answer_index", "explanation")):
            return False, f"{source_file} ({item['id']}): 第 {idx+1} 題缺少必要欄位"
        if not isinstance(q["options"], list) or len(q["options"]) < 2:
            return False, f"{source_file} ({item['id']}): 第 {idx+1} 題 options 至少需 2 個選項"
        ans = q["answer_index"]
        if not isinstance(ans, int) or not (0 <= ans < len(q["options"])):
            return False, f"{source_file} ({item['id']}): 第 {idx+1} 題 answer_index 超出範圍"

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


class KnowledgeHandler(BaseHTTPRequestHandler):
    def _send_bytes(self, status, content_type, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            if not INDEX_FILE.exists():
                self._send_bytes(404, "text/plain; charset=utf-8", b"index.html not found")
                return
            self._send_bytes(200, "text/html; charset=utf-8", INDEX_FILE.read_bytes())
        elif self.path == "/api/knowledge":
            payload = json.dumps(load_database(), ensure_ascii=False).encode("utf-8")
            self._send_bytes(200, "application/json; charset=utf-8", payload)
        else:
            self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found")

    def log_message(self, format, *args):
        print(f"[{self.address_string()}] {format % args}")


if __name__ == "__main__":
    DATA_DIR.mkdir(exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), KnowledgeHandler)
    print(f"Daily Knowledge Server running at http://localhost:{PORT}")
    print(f"Drop .json files into: {DATA_DIR}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")