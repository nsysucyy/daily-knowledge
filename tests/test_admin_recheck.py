"""管理功能每次都要重新問登入服務：權限被收回、帳號停用、登出之後，舊的登入紀錄不能再用。
跑：python3 tests/test_admin_recheck.py"""
import contextlib, importlib.util, io, os, sys
sys.dont_write_bytecode = True
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
spec = importlib.util.spec_from_file_location("dk_server", os.path.join(root, "server.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
H = next(c for c in vars(m).values() if isinstance(c, type) and hasattr(c, "_require_admin"))

BOSS = {"user_id": "boss", "username": "boss", "email": "boss@example.com", "role": "admin"}
OK = {"authenticated": True, "username": "boss", "role": "admin"}


def ask(answer, user=BOSS, cookie="sid=x; on4g_sso=abc123", call=lambda h: h._require_admin(), headers=None):
    h, code, asked = H.__new__(H), [], []
    h.path, h.headers = "/api/admin/item", {"Cookie": cookie, **(headers or {})}
    h._get_current_user = lambda: user
    h._send_json = lambda c, o: code.append(c)
    h._read_json_body = lambda **k: (None, "讀到內容了")

    def fake(url, data=None, headers=None):
        asked.append(headers)
        if isinstance(answer, Exception):
            raise answer
        return answer
    old, m.http_json_request = m.http_json_request, fake
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            res = call(h)
    finally:
        m.http_json_request = old
    return res, code, asked


res, code, asked = ask(OK)
assert res == BOSS and code == [], "現在還是管理員要放行"
assert asked == [{"Cookie": "on4g_sso=abc123"}], "只能送登入服務自己的 cookie"
for why, ans in {
    "權限被收回": {**OK, "role": "user"},
    "已登出或停用": {"authenticated": False},
    "換了別的帳號": {**OK, "username": "other"},
    "問不到": OSError("down"),
    "回傳奇怪的東西": ["x"],
}.items():
    res, code, _ = ask(ans)
    assert res is None and code == [403], (why, res, code)
for ck in ("", "sid=x", "on4g_sso=", "on4g_sso=a\r\nX-Evil: 1"):
    res, code, asked = ask(OK, cookie=ck)
    assert res is None and code == [403] and not asked, ck
# 本來就不是管理員的，不用去問
assert ask(OK, user={**BOSS, "role": "user"})[2] == []

# 上傳跟其他管理功能走同一套檢查
up = lambda h: h._handle_upload()
js = {"Content-Type": "application/json", "Host": "exam.onlte.com"}
assert ask({**OK, "role": "user"}, call=up, headers=js)[1] == [403]
assert ask(OK, call=up, headers={**js, "Origin": "https://other.onlte.com"})[1] == [403], "別的網站不能代替管理員上傳"
assert ask(OK, call=up, headers={**js, "Content-Type": "text/plain"})[1] == [415]
assert ask(OK, call=up, headers={**js, "Origin": "https://exam.onlte.com"})[1] == [400], "正常上傳要進到讀內容那一步"
print("ok 管理員重新確認")
