#!/usr/bin/env python3
"""一步点日志接收端（PLAN v1.8 步骤 2）。只用标准库。
POST /yb/report   头 X-Token；body = JSON {dev,ver,model,os,wx,src,kind,ts,log}，log 是新增的日志行文本。
GET  /yb/devices?token=..          每台设备：最后一次报告时间、机型、一步点版本、来源
GET  /yb/file/<dev>/<name>?token=  name ∈ reports.jsonl / yibudian.log / check.txt
每次收到带 log 的报告，都对该设备的 yibudian.log 跑一次 check_diag.py，结果写 check.txt（步骤 6：自动读）。
不收截图/文件，body ≤ 200KB，每台设备目录 ≤ 5MB。"""

import json, os, re, subprocess, sys, time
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

    def do_POST(self):
        u = urlparse(self.path)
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
