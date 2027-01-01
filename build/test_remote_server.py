#!/usr/bin/env python3
"""远程线服务器那头（工单 #6）：按手机开关、命令队列、收结果和截图；口令不进任何文件。
起一个真的 log_receiver 在本机随便一个端口，手机那头用 HTTP 假装，终端那头跑真的 yb.py。
用法：python3 test_remote_server.py    退出码 0 = 过"""

import base64, contextlib, io, json, os, sys, tempfile, threading, time, unittest
import unittest.mock
import urllib.request, urllib.error
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import log_receiver  # noqa: E402
import yb  # noqa: E402

PHONE_TK, ADMIN_TK, DEV = "phone-token-1234", "admin-token-5678", "87e99dd8722ag2"


def call(base, method, path, body=None, headers=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            raw = r.read()
            return r.status, raw
    except urllib.error.HTTPError as e:
        return e.code, e.read()


class Server(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        log_receiver.DATA = self.tmp
        log_receiver.TOKEN = PHONE_TK
        log_receiver.ADMIN_TOKEN = ADMIN_TK
        log_receiver.CMD_TTL = 60
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), log_receiver.H)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = "http://127.0.0.1:%d" % self.srv.server_port

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    # 手机那头
    def poll(self, dev=DEV, token=PHONE_TK):
        code, raw = call(
            self.base, "POST", "/yb/remote/poll", {"dev": dev}, {"X-Token": token}
        )
        return code, (json.loads(raw) if code == 200 else None)

    def result(self, cid, ok=True, out="好", img="", token=PHONE_TK):
        body = {"dev": DEV, "id": cid, "ok": ok, "out": out, "img": img}
        return call(self.base, "POST", "/yb/remote/result", body, {"X-Token": token})[0]

    # 终端那头
    def admin(self, method, path, body=None, token=ADMIN_TK):
        code, raw = call(self.base, method, path, body, {"X-Admin-Token": token})
        return code, raw

    def switch(self, on):
        return self.admin("POST", "/yb/admin/switch", {"dev": DEV, "on": on})[0]

    def cmd(self, cmd, *args):
        code, raw = self.admin(
            "POST", "/yb/admin/cmd", {"dev": DEV, "cmd": cmd, "args": list(args)}
        )
        return code, (json.loads(raw).get("id") if code == 200 else None)

    def test_off_by_default_and_no_commands_while_off(self):
        self.assertEqual(self.poll(), (200, {"on": False, "cmds": []}))
        self.assertEqual(self.cmd("info")[0], 409)

    def test_switch_on_queue_deliver_once_and_collect_result(self):
        self.assertEqual(self.switch(True), 200)
        code, cid = self.cmd("tap", 540, 1200)
        self.assertEqual(code, 200)
        code, d = self.poll()
        self.assertTrue(d["on"])
        self.assertEqual(d["cmds"], [{"id": cid, "cmd": "tap", "args": [540, 1200]}])
        self.assertEqual(self.poll()[1]["cmds"], [], "一条命令只给一次")
        self.assertEqual(self.result(cid, out="点了 540,1200"), 200)
        code, raw = self.admin("GET", "/yb/admin/result/%s/%s" % (DEV, cid))
        r = json.loads(raw)
        self.assertEqual(
            (r["state"], r["ok"], r["out"]), ("done", True, "点了 540,1200")
        )

    def test_screenshot_upload_and_download(self):
        self.switch(True)
        _, cid = self.cmd("shot")
        self.poll()
        jpg = b"\xff\xd8\xff\xe0fakejpeg"
        self.assertEqual(self.result(cid, img=base64.b64encode(jpg).decode()), 200)
        code, raw = self.admin("GET", "/yb/admin/shot/%s/%s" % (DEV, cid))
        self.assertEqual((code, raw), (200, jpg))

    def test_only_fixed_commands_with_numbers(self):
        self.switch(True)
        for c, args in [
            ("eval", ["1+1"]),
            ("tap", [1]),
            ("tap", ["1", 2]),
            ("swipe", [1, 2, 3]),
            ("logs", [1, 2]),
            ("tap", [True, 2]),
            ("tap", [float("nan"), 2]),
            ("swipe", [1, 2, 3, float("inf")]),
            ("open-wechat", [1]),
            ("back", [1]),
            ("reload", [1]),
        ]:
            self.assertEqual(self.cmd(c, *args)[0], 400, (c, args))
        for c, args in [
            ("info", []),
            ("shot", []),
            ("logs", []),
            ("logs", [50]),
            ("tap", [1, 2]),
            ("swipe", [1, 2, 3, 4]),
            ("swipe", [1, 2, 3, 4, 300]),
            ("send-test", []),
            ("open-wechat", []),
            ("back", []),
            ("reload", []),
        ]:
            self.assertEqual(self.cmd(c, *args)[0], 200, (c, args))

    def test_bad_request_says_why(self):
        def raw_post(data):
            req = urllib.request.Request(
                self.base + "/yb/remote/poll", data=data, method="POST"
            )
            req.add_header("X-Token", PHONE_TK)
            try:
                urllib.request.urlopen(req, timeout=5)
            except urllib.error.HTTPError as e:
                with e:
                    return e.code, json.loads(e.read())["err"]

        self.assertEqual(raw_post(b"{not json"), (400, "不是 JSON"))
        self.assertEqual(raw_post(b"[1]"), (400, "不是 JSON 对象"))
        self.assertEqual(raw_post(b'{"dev":"../x"}'), (400, "dev 不对"))

    def test_phone_token_cannot_drive_the_phone(self):
        # 手机口令写在公开脚本里，谁都能看到：它不能开线、排命令、看结果
        self.assertEqual(
            self.admin("POST", "/yb/admin/switch", {"dev": DEV, "on": True}, PHONE_TK)[
                0
            ],
            403,
        )
        self.switch(True)
        _, cid = self.cmd("shot")
        self.assertEqual(
            self.admin(
                "POST",
                "/yb/admin/cmd",
                {"dev": DEV, "cmd": "info", "args": []},
                PHONE_TK,
            )[0],
            403,
        )
        self.assertEqual(
            self.admin("GET", "/yb/admin/shot/%s/%s" % (DEV, cid), None, PHONE_TK)[0],
            403,
        )
        self.assertEqual(self.poll(token="wrong")[0], 403)

    def test_no_admin_token_configured_means_no_remote(self):
        log_receiver.ADMIN_TOKEN = ""
        self.assertEqual(
            self.admin("POST", "/yb/admin/switch", {"dev": DEV, "on": True}, "")[0], 403
        )

    def test_result_only_for_a_command_that_was_sent(self):
        self.switch(True)
        _, cid = self.cmd("info")
        self.assertEqual(self.result(cid), 404, "还没送到手机")
        self.poll()
        self.assertEqual(self.result("0123456789abcdef"), 404)
        self.assertEqual(self.result("../../x"), 404)
        self.assertEqual(self.result(cid), 200)

    def test_switch_off_drops_queue_and_old_commands_expire(self):
        self.switch(True)
        self.cmd("tap", 1, 2)
        self.switch(False)
        self.switch(True)
        self.assertEqual(self.poll()[1]["cmds"], [])
        log_receiver.CMD_TTL = -1
        _, cid = self.cmd("tap", 1, 2)
        self.assertEqual(self.poll()[1]["cmds"], [], "过期的点击不再送")
        r = json.loads(self.admin("GET", "/yb/admin/result/%s/%s" % (DEV, cid))[1])
        self.assertEqual(r["state"], "expired")

    def test_keeps_only_recent_results(self):
        self.switch(True)
        for _ in range(log_receiver.KEEP_RESULTS + 5):
            self.cmd("info")
        files = os.listdir(os.path.join(self.tmp, "_remote", DEV))
        self.assertLessEqual(
            len([f for f in files if f.endswith(".json") and f != "state.json"]),
            log_receiver.KEEP_RESULTS,
        )

    def test_state_shows_switch_and_last_poll(self):
        self.switch(True)
        self.poll()
        r = json.loads(self.admin("GET", "/yb/admin/state/%s" % DEV)[1])
        self.assertTrue(r["on"])
        self.assertIsNotNone(r["last_poll"])

    def test_tokens_never_written_anywhere(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.switch(True)
            _, cid = self.cmd("logs", 20)
            self.poll()
            self.result(cid, out="日志")
            call(
                self.base,
                "POST",
                "/yb/report",
                {"dev": DEV, "log": "x\n"},
                {"X-Token": PHONE_TK},
            )
        for root, _, files in os.walk(self.tmp):
            for f in files:
                with open(os.path.join(root, f), "rb") as fh:
                    text = fh.read()
                self.assertNotIn(PHONE_TK.encode(), text, f)
                self.assertNotIn(ADMIN_TK.encode(), text, f)
        self.assertNotIn(PHONE_TK, err.getvalue())
        self.assertNotIn(ADMIN_TK, err.getvalue())

    # ---- 终端：yb.py 真跑，手机这头用一条线程假装 ----
    def fake_phone(self, answer, stop):
        def loop():
            while not stop.is_set():
                code, d = self.poll()
                for c in (d or {}).get("cmds", []):
                    self.result(c["id"], **answer(c))
                time.sleep(0.05)

        threading.Thread(target=loop, daemon=True).start()

    def yb(self, *argv):
        env = {
            "YB_SERVER": self.base,
            "YB_ADMIN_TOKEN": ADMIN_TK,
            "YB_WAIT_STEP": "0.05",
        }
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = yb.main(list(argv), env)
        return code, out.getvalue()

    def test_terminal_says_server_unreachable_without_a_traceback(self):
        env = {"YB_SERVER": "http://127.0.0.1:9", "YB_ADMIN_TOKEN": ADMIN_TK}
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = yb.main([DEV, "info"], env)
        self.assertEqual(code, 1)
        self.assertIn("连不上服务器", out.getvalue())

    def test_terminal_on_info_tap_off(self):
        stop = threading.Event()
        self.fake_phone(
            lambda c: {
                "out": "版本 0.33"
                if c["cmd"] == "info"
                else "点了 %d,%d" % tuple(c["args"])
            },
            stop,
        )
        try:
            self.assertEqual(self.yb(DEV, "on")[0], 0)
            code, out = self.yb(DEV, "info")
            self.assertEqual(code, 0)
            self.assertIn("版本 0.33", out)
            code, out = self.yb(DEV, "tap", "540", "1200")
            self.assertEqual((code, "点了 540,1200" in out), (0, True))
            self.assertEqual(self.yb(DEV, "off")[0], 0)
            self.assertNotIn(ADMIN_TK, out)
        finally:
            stop.set()

    def test_terminal_shot_saves_jpg(self):
        jpg = b"\xff\xd8\xff\xe0jpeg"
        stop = threading.Event()
        self.fake_phone(
            lambda c: {"out": "截图", "img": base64.b64encode(jpg).decode()}, stop
        )
        try:
            self.yb(DEV, "on")
            here = os.getcwd()
            os.chdir(self.tmp)
            try:
                code, out = self.yb(DEV, "shot")
            finally:
                os.chdir(here)
            self.assertEqual(code, 0, out)
            path = out.strip().splitlines()[-1].split("截图存在 ")[-1]
            with open(os.path.join(self.tmp, path), "rb") as fh:
                self.assertEqual(fh.read(), jpg)
        finally:
            stop.set()

    def test_terminal_failure_and_bad_usage(self):
        stop = threading.Event()
        self.fake_phone(lambda c: {"ok": False, "out": "在一步点的圆上，不点"}, stop)
        try:
            self.yb(DEV, "on")
            code, out = self.yb(DEV, "tap", "1", "2")
            self.assertEqual(code, 1)
            self.assertIn("在一步点的圆上", out)
            self.assertEqual(self.yb(DEV, "tap", "x", "2")[0], 2)
            self.assertEqual(self.yb(DEV, "rm")[0], 2)
            self.assertEqual(self.yb()[0], 2)
        finally:
            stop.set()

    def test_terminal_remote_off_says_so(self):
        code, out = self.yb(DEV, "info")
        self.assertEqual(code, 1)
        self.assertIn("远程线没开", out)

    def fake_server(self, answers):
        """yb.py 对着一个按路径前缀回固定答案的假服务器。"""

        class Api:
            def __init__(self, env):
                pass

            def __call__(self, method, path, body=None):
                for prefix, reply in answers:
                    if path.startswith(prefix):
                        return reply
                return 404, b"{}"

        return Api

    def test_terminal_server_error_while_waiting_is_reported_not_waited_out(self):
        answers = [
            ("/yb/admin/cmd", (200, b'{"ok":true,"id":"00000000000000aa"}')),
            ("/yb/admin/result/", (500, b'{"ok":false,"err":"boom"}')),
        ]
        with unittest.mock.patch.object(yb, "Api", self.fake_server(answers)):
            t = time.time()
            code, out = self.yb(DEV, "info")
        self.assertEqual(code, 1)
        self.assertIn("500", out)
        self.assertIn("boom", out)
        self.assertLess(time.time() - t, 5)

    def test_terminal_failed_screenshot_download_is_not_saved(self):
        done = {"state": "done", "ok": True, "out": "截图", "img": True}
        answers = [
            ("/yb/admin/cmd", (200, b'{"ok":true,"id":"00000000000000bb"}')),
            ("/yb/admin/result/", (200, json.dumps(done).encode())),
            ("/yb/admin/shot/", (404, b'{"ok":false}')),
        ]
        here = os.getcwd()
        os.chdir(self.tmp)
        try:
            with unittest.mock.patch.object(yb, "Api", self.fake_server(answers)):
                code, out = self.yb(DEV, "shot")
        finally:
            os.chdir(here)
        self.assertEqual(code, 1)
        self.assertIn("404", out)
        self.assertFalse([f for f in os.listdir(self.tmp) if f.endswith(".jpg")])


if __name__ == "__main__":
    unittest.main(verbosity=1)
