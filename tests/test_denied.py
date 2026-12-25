"""登入了但不是管理員：記帳號（不記 cookie、不記 ? 後面）。跑：python3 tests/test_denied.py"""
import contextlib, importlib.util, io, os, sys
sys.dont_write_bytecode = True
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
spec = importlib.util.spec_from_file_location("dk_server", os.path.join(root, "server.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
m.is_still_admin = lambda user, cookie: True  # 重新確認身分由 test_admin_recheck.py 測
H = next(c for c in vars(m).values() if isinstance(c, type) and hasattr(c, "_require_admin"))


def ask(user, call="_require_admin", path="/api/admin/item?id=SECRET", ip="192.0.2.7, 10.0.0.1"):
    h, code = H.__new__(H), []
    h.path, h.headers = path, {"X-Forwarded-For": ip, "Cookie": "sid=TOPSECRET"}
    h._get_current_user = lambda: user
    h._send_json = lambda c, o: code.append(c)
    out = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        getattr(h, call)()
    return code, out.getvalue()


amy = {"user_id": "1", "username": "amy", "email": "", "role": "user"}
assert ask(amy) == ([403], "deny user=amy ip=192.0.2.7 path=/api/admin/item\n"), ask(amy)
assert ask(amy, "_handle_upload", "/api/upload")[1] == "deny user=amy ip=192.0.2.7 path=/api/upload\n"
assert ask(None) == ([403], ""), "沒登入的不記"
assert ask({**amy, "username": "boss", "role": "admin"}) == ([], ""), "管理員照常放行"
# 帳號、位址都不能拿來假造一行
code, out = ask({**amy, "username": "a b\ndeny user=x"}, ip="1.2.3.4\ndeny user=y")
assert out.count("\n") == 1 and out.startswith("deny user=a_b_deny_user_x ip="), out
print("ok 擋下紀錄")
