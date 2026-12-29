#!/usr/bin/env python3
"""一步点日志接收端（PLAN v1.8 步骤 2）。只用标准库。
POST /yb/report   头 X-Token；body = JSON {dev,ver,model,os,wx,src,kind,ts,log}，log 是新增的日志行文本。
GET  /yb/devices?token=..          每台设备：最后一次报告时间、机型、一步点版本、来源
GET  /yb/file/<dev>/<name>?token=  name ∈ reports.jsonl / yibudian.log / check.txt
每次收到带 log 的报告，都对该设备的 yibudian.log 跑一次 check_diag.py，结果写 check.txt（步骤 6：自动读）。
不收截图/文件，body ≤ 200KB，每台设备目录 ≤ 5MB。

远程线（工单 #6，只有脚本里 TEST_PHONES 名单上的手机会来问）：
POST /yb/remote/poll    头 X-Token；{dev}            → {on, cmds}；开着才给命令，一条只给一次，超过 CMD_TTL 秒的不给
POST /yb/remote/result  头 X-Token；{dev,id,ok,out,img} 只收送出去过的命令的结果；img = base64 jpg
终端（yb.py）用另一个口令 X-Admin-Token（环境变量 YB_ADMIN_TOKEN，不在手机脚本里；没设 = 远程线整个关）：
POST /yb/admin/switch {dev,on}    POST /yb/admin/cmd {dev,cmd,args}    GET /yb/admin/state/<dev>
GET  /yb/admin/result/<dev>/<id>  GET  /yb/admin/shot/<dev>/<id>
手机口令写在公开脚本里，所以它只能问命令、交结果，不能开线、排命令、看结果和截图。
远程线的东西放 DATA/_remote/<dev>/，不占手机日志那 5MB；只留最近 KEEP_RESULTS 条结果。口令不写进任何文件。"""

import base64, binascii, hmac, json, math, os, re, secrets, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

DATA = os.environ.get("YB_DATA", "/srv/yibudian_logs")
TOKEN = os.environ.get("YB_TOKEN", "")
PORT = int(os.environ.get("YB_PORT", "8791"))
CHECK = os.environ.get(
    "YB_CHECK",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_diag.py"),
)
DEV_RE = re.compile(r"^[a-z0-9]{8,32}$")
MAX_BODY, MAX_DIR = 200_000, 5_000_000
ADMIN_TOKEN = os.environ.get("YB_ADMIN_TOKEN", "")
# 命令名 → 数字参数个数（最少, 最多）。手机脚本 remoteCmd 认的也只有这几种。
COMMANDS = {
    "info": (0, 0),
    "shot": (0, 0),
    "logs": (0, 1),
    "tap": (2, 2),
    "swipe": (4, 5),
    "send-test": (0, 0),
    "open-wechat": (0, 0),
    "back": (0, 0),
    "reload": (0, 0),
}
CMD_TTL = 60  # 排了没人取的点击过一分钟就作废，免得手机连上时突然点一串旧的
MAX_RESULT = 3_000_000
KEEP_RESULTS = 40
ID_RE = re.compile(r"^[0-9a-f]{16}$")
LOCK = threading.Lock()


def remote_dir(dev):
    return os.path.join(DATA, "_remote", dev)


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def write_json(path, d):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(tmp, path)


def state_path(dev):
    return os.path.join(remote_dir(dev), "state.json")


def load_state(dev):
    return read_json(state_path(dev), {"on": False, "queue": [], "last_poll": None})


def cmd_path(dev, cid):
    return os.path.join(remote_dir(dev), cid + ".json")


def args_ok(cmd, args):
    if cmd not in COMMANDS or not isinstance(args, list):
        return False
    lo, hi = COMMANDS[cmd]
    # bool 也是 int 的子类，不收；NaN/Infinity 回给手机就成了 JSON 解不开的一次查询
    nums = all(type(a) in (int, float) and math.isfinite(a) for a in args)
    return lo <= len(args) <= hi and nums


def prune(dev):
    d = remote_dir(dev)
    ids = [f[:-5] for f in os.listdir(d) if ID_RE.match(f[:-5]) and f.endswith(".json")]
    ids.sort(key=lambda i: os.path.getmtime(cmd_path(dev, i)))
    for cid in ids[: max(0, len(ids) - KEEP_RESULTS)]:
        for ext in (".json", ".jpg"):
            p = os.path.join(d, cid + ext)
            if os.path.exists(p):
                os.remove(p)


def dir_size(p):
    return (
        sum(os.path.getsize(os.path.join(p, f)) for f in os.listdir(p))
        if os.path.isdir(p)
        else 0
    )


class H(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        b = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass

    def _tok_ok(self, q=None):
        t = self.headers.get("X-Token") or ((q or {}).get("token") or [""])[0]
        return bool(TOKEN) and t == TOKEN

    def _admin_ok(self):
        t = self.headers.get("X-Admin-Token") or ""
        return bool(ADMIN_TOKEN) and hmac.compare_digest(t, ADMIN_TOKEN)

    def _body(self, limit):
        """读 JSON body，dev 合格才返回；不合格自己回错误码，返回 None。"""
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > limit:
            self._send(413, '{"ok":false,"err":"size"}')
            return None
        try:
            d = json.loads(self.rfile.read(n).decode("utf-8"))
        except ValueError:  # UnicodeDecodeError 和 JSONDecodeError 都是 ValueError
            return self._json(400, {"ok": False, "err": "不是 JSON"})
        if not isinstance(d, dict):
            return self._json(400, {"ok": False, "err": "不是 JSON 对象"})
        if not DEV_RE.match(str(d.get("dev", ""))):
            return self._json(400, {"ok": False, "err": "dev 不对"})
        return d

    def _json(self, code, d):
        self._send(code, json.dumps(d, ensure_ascii=False))

    def remote_poll(self):
        d = self._body(MAX_BODY)
        if d is None:
            return
        dev, now = d["dev"], time.time()
        with LOCK:
            if not os.path.exists(state_path(dev)):
                return self._json(200, {"on": False, "cmds": []})
            st = load_state(dev)
            st["last_poll"] = now
            cmds = []
            for c in st["queue"] if st["on"] else []:
                r = read_json(cmd_path(dev, c["id"]), None)
                fresh = now - c["ts"] <= CMD_TTL
                if r is not None:
                    r["state"] = "sent" if fresh else "expired"
                    write_json(cmd_path(dev, c["id"]), r)
                if fresh:
                    cmds.append({"id": c["id"], "cmd": c["cmd"], "args": c["args"]})
            if st["on"]:
                st["queue"] = []
            write_json(state_path(dev), st)
        self._json(200, {"on": st["on"], "cmds": cmds})

    def remote_result(self):
        d = self._body(MAX_RESULT)
        if d is None:
            return
        dev, cid = d["dev"], str(d.get("id", ""))
        with LOCK:
            r = read_json(cmd_path(dev, cid), None) if ID_RE.match(cid) else None
            if r is None or r["state"] != "sent":
                return self._json(404, {"ok": False, "err": "no such command"})
            img = str(d.get("img") or "")
            if img:
                try:
                    raw = base64.b64decode(img, validate=True)
                except (binascii.Error, ValueError):
                    return self._json(400, {"ok": False, "err": "img"})
                with open(os.path.join(remote_dir(dev), cid + ".jpg"), "wb") as f:
                    f.write(raw)
            r.update(
                state="done",
                ok=bool(d.get("ok")),
                out=str(d.get("out", ""))[:200_000],
                img=bool(img),
                done_at=time.strftime("%Y-%m-%d %H:%M:%S"),
            )
            write_json(cmd_path(dev, cid), r)
        self._json(200, {"ok": True})

    def admin_post(self, path):
        d = self._body(MAX_BODY)
        if d is None:
            return
        dev = d["dev"]
        with LOCK:
            st = load_state(dev)
            if path == "/yb/admin/switch":
                st["on"] = bool(d.get("on"))
                st["queue"] = []  # 关了再开不补点以前排的
                write_json(state_path(dev), st)
                return self._json(200, {"ok": True, "on": st["on"]})
            cmd, args = str(d.get("cmd", "")), d.get("args", [])
            if not args_ok(cmd, args):
                return self._json(400, {"ok": False, "err": "命令或参数不对"})
            if not st["on"]:
                return self._json(409, {"ok": False, "err": "远程线没开"})
            cid = secrets.token_hex(8)
            st["queue"].append({"id": cid, "cmd": cmd, "args": args, "ts": time.time()})
            write_json(state_path(dev), st)
            r = {"id": cid, "cmd": cmd, "args": args, "state": "queued"}
            r["queued_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
            write_json(cmd_path(dev, cid), r)
            prune(dev)
        self._json(200, {"ok": True, "id": cid})

    def admin_get(self, path):
        m = re.match(r"^/yb/admin/state/([a-z0-9]{8,32})$", path)
        if m:
            st = load_state(m[1])
            return self._json(
                200,
                {
                    "on": st["on"],
                    "queued": len(st["queue"]),
                    "last_poll": st["last_poll"],
                },
            )
        m = re.match(r"^/yb/admin/(result|shot)/([a-z0-9]{8,32})/([0-9a-f]{16})$", path)
        if m:
            kind, dev, cid = m[1], m[2], m[3]
            if kind == "result":
                r = read_json(cmd_path(dev, cid), None)
                if r is not None:
                    return self._json(200, r)
            else:
                f = os.path.join(remote_dir(dev), cid + ".jpg")
                if os.path.isfile(f):
                    with open(f, "rb") as fh:
                        return self._send(200, fh.read(), "image/jpeg")
        self._send(404, '{"ok":false}')

    def do_POST(self):
        u = urlparse(self.path)
        if u.path in ("/yb/remote/poll", "/yb/remote/result"):
            if not self._tok_ok():
                return self._send(403, '{"ok":false}')
            if u.path.endswith("poll"):
                return self.remote_poll()
            return self.remote_result()
        if u.path in ("/yb/admin/switch", "/yb/admin/cmd"):
            if not self._admin_ok():
                return self._send(403, '{"ok":false}')
            return self.admin_post(u.path)
        if u.path != "/yb/report" or not self._tok_ok():
            return self._send(403, '{"ok":false}')
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BODY:
            return self._send(413, '{"ok":false,"err":"size"}')
        try:
            d = json.loads(self.rfile.read(n).decode("utf-8"))
            dev = str(d.get("dev", ""))
            if not DEV_RE.match(dev):
                raise ValueError("dev")
        except Exception:
            return self._send(400, '{"ok":false,"err":"bad"}')
        p = os.path.join(DATA, dev)
        os.makedirs(p, exist_ok=True)
        if dir_size(p) > MAX_DIR:
            return self._send(507, '{"ok":false,"err":"full"}')
        log = str(d.pop("log", "") or "")
        d["server_ts"] = time.strftime("%Y-%m-%d %H:%M:%S")
        d["log_bytes"] = len(log.encode("utf-8"))
        d["ip"] = self.client_address[0]
        with open(os.path.join(p, "reports.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps(d, ensure_ascii=False) + "\n")
        if log:
            with open(os.path.join(p, "yibudian.log"), "a", encoding="utf-8") as f:
                f.write(log if log.endswith("\n") else log + "\n")
            try:
                r = subprocess.run(
                    [sys.executable, CHECK, os.path.join(p, "yibudian.log")],
                    capture_output=True,
                    text=True,
                    timeout=20,
                )
                out = f"退出码 {r.returncode}（0 过；1 没过；2 没法判）\n{r.stdout}{r.stderr}"
            except Exception as e:
                out = f"check_diag 没跑起来：{e}"
            open(os.path.join(p, "check.txt"), "w", encoding="utf-8").write(out)
        self._send(200, '{"ok":true}')

    def do_GET(self):
        u = urlparse(self.path)
        if u.path.startswith("/yb/admin/"):
            if not self._admin_ok():
                return self._send(403, '{"ok":false}')
            return self.admin_get(u.path)
        q = parse_qs(u.query)
        if not self._tok_ok(q):
            return self._send(403, '{"ok":false}')
        if u.path == "/yb/devices":
            res = []
            for dev in sorted(os.listdir(DATA)) if os.path.isdir(DATA) else []:
                f = os.path.join(DATA, dev, "reports.jsonl")
                if os.path.isfile(f):
                    lines = open(f, encoding="utf-8").read().splitlines()
                    last = json.loads(lines[-1])
                    res.append(
                        {
                            "dev": dev,
                            "reports": len(lines),
                            "last": last.get("server_ts"),
                            "model": last.get("model"),
                            "ver": last.get("ver"),
                            "src": last.get("src"),
                            "os": last.get("os"),
                            "wx": last.get("wx"),
                        }
                    )
            return self._send(200, json.dumps(res, ensure_ascii=False))
        m = re.match(
            r"^/yb/file/([a-z0-9]{8,32})/(reports\.jsonl|yibudian\.log|check\.txt)$",
            u.path,
        )
        if m:
            f = os.path.join(DATA, m[1], m[2])
            if os.path.isfile(f):
                return self._send(
                    200, open(f, "rb").read(), "text/plain; charset=utf-8"
                )
        self._send(404, '{"ok":false}')


if __name__ == "__main__":
    os.makedirs(DATA, exist_ok=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), H).serve_forever()
