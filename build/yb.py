#!/usr/bin/env python3
"""从 Mac 终端看、点测试机（远程线，工单 #6）：终端 → 我们的日志服务器 → 手机 → 结果回终端。
只用标准库。手机要在 main.js 的 TEST_PHONES 名单里，并且装的是 0.33 起的脚本。

    python3 yb.py <手机> on | off | state
    python3 yb.py <手机> info | shot | logs [行数] | tap x y | swipe x1 y1 x2 y2 [毫秒] | send-test | open-wechat | back | reload

<手机> = 服务器上的编号（如 9X 的 c97b0bc3a0aag2）。截图存成当前目录的 shot_<手机>_<编号>.jpg。
环境变量：YB_ADMIN_TOKEN（必填，服务器上那个，不是手机脚本里的口令）、YB_SERVER（默认 http://203.0.113.10:8791）。
口令只放在请求头里，不打印。退出码：0 成功，1 手机/服务器说失败，2 用法不对。"""

import json, os, sys, time, urllib.error, urllib.request

SERVER = "http://203.0.113.10:8791"
# 手机开着时 2 秒问一次；截图第一次要等司机点「允许」，测试发送要等表情出现
WAIT_S = {"shot": 90, "send-test": 30, "reload": 30}
NUMS = {"logs": (0, 1), "tap": (2, 2), "swipe": (4, 5)}
PHONE_CMDS = {
    "info",
    "shot",
    "logs",
    "tap",
    "swipe",
    "send-test",
    "open-wechat",
    "back",
    "reload",
}


class Api:
    def __init__(self, env):
        self.base = env.get("YB_SERVER", SERVER).rstrip("/")
        self.token = env.get("YB_ADMIN_TOKEN", "")

    def __call__(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        req.add_header("X-Admin-Token", self.token)
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()
        except (urllib.error.URLError, OSError) as e:
            # 断网、超时、服务器没开：说一句人话，不吐一屏 traceback（12-29 实见）
            why = getattr(e, "reason", e)
            return 0, json.dumps({"err": "连不上服务器 %s" % why}).encode()


def err_text(raw):
    try:
        return json.loads(raw).get("err") or ""
    except ValueError:
        return ""


def usage():
    print(__doc__.split("\n\n")[1])
    return 2


def main(argv, env):
    if len(argv) < 2:
        return usage()
    phone, cmd, rest = argv[0], argv[1], argv[2:]
    if not env.get("YB_ADMIN_TOKEN"):
        print("没设 YB_ADMIN_TOKEN")
        return 2
    api = Api(env)
    if cmd in ("on", "off"):
        code, raw = api("POST", "/yb/admin/switch", {"dev": phone, "on": cmd == "on"})
        print(
            "远程线 " + ("开" if cmd == "on" else "关")
            if code == 200
            else "失败 %d %s" % (code, err_text(raw))
        )
        if code == 200 and cmd == "on":
            print("手机关着时 30 秒问一次，最多等半分钟才连上")
        return 0 if code == 200 else 1
    if cmd == "state":
        code, raw = api("GET", "/yb/admin/state/" + phone)
        if code != 200:
            print("失败 %d %s" % (code, err_text(raw)))
            return 1
        st = json.loads(raw)
        ago = (
            "没问过"
            if not st["last_poll"]
            else "%d 秒前" % (time.time() - st["last_poll"])
        )
        print(
            "远程线 %s  排着 %d 条  手机上次来问：%s"
            % ("开" if st["on"] else "关", st["queued"], ago)
        )
        return 0
    if cmd not in PHONE_CMDS:
        return usage()
    lo, hi = NUMS.get(cmd, (0, 0))
    try:
        args = [int(a) for a in rest]
    except ValueError:
        return usage()
    if not lo <= len(args) <= hi:
        return usage()
    code, raw = api("POST", "/yb/admin/cmd", {"dev": phone, "cmd": cmd, "args": args})
    if code != 200:
        print("没排上 %d %s" % (code, err_text(raw)))
        return 1
    cid = json.loads(raw)["id"]
    step = float(env.get("YB_WAIT_STEP", "1"))
    deadline = time.time() + WAIT_S.get(cmd, 20)
    while time.time() < deadline:
        code, raw = api("GET", "/yb/admin/result/%s/%s" % (phone, cid))
        if code != 200:
            print("取结果失败 %d %s" % (code, err_text(raw)))
            return 1
        r = json.loads(raw)
        if r.get("state") == "expired":
            print("手机一分钟内没来取，命令作废")
            return 1
        if r.get("state") == "done":
            print(r["out"])
            if r.get("img"):
                code, jpg = api("GET", "/yb/admin/shot/%s/%s" % (phone, cid))
                if code != 200:
                    print("截图下载失败 %d %s" % (code, err_text(jpg)))
                    return 1
                path = "shot_%s_%s.jpg" % (phone, cid)
                with open(path, "wb") as f:
                    f.write(jpg)
                print("截图存在 " + path)
            return 0 if r["ok"] else 1
        time.sleep(step)
    print("等了 %d 秒没结果（状态：%s）" % (WAIT_S.get(cmd, 20), r.get("state", "?")))
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
