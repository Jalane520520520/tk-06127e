#!/usr/bin/env python3
"""一步点 真发一批（仅测试号 File Transfer，每批最多 10 次）：开 → N 次「打标记 + 点大圆」→ 停 → 拉原始文件 → 汇总。

用法：python3 send_batch.py <证据目录> --circle X,Y --switch X,Y [--n 10] [--prefix V15]
前提（脚本会核对）：微信停在 File Transfer 聊天页（先截图人工确认标题）、一步点在「停」状态。
判对：每个标记下方恰好 1 个贴图气泡（id 以 /tf6 结尾），同 summarize_v11.py。
"""

import argparse, csv, json, os, re, statistics, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
SERIAL = os.environ.get("YBD_SERIAL", "TEST_DEVICE_SERIAL")
LOG = "/sdcard/Download/yibudian.log"
DL = "/sdcard/Download"
DRV = "/sdcard/脚本/yibudian/verify_driver.js"


def sh(*a, t=30):
    p = subprocess.run(
        ["adb", "-s", SERIAL, *a], capture_output=True, text=True, timeout=t
    )
    return p.stdout + p.stderr


def say(s):
    print(time.strftime("%H:%M:%S"), s, flush=True)


def log_lines():
    return sh("shell", "cat", LOG).splitlines()


def tap(xy):
    sh("shell", "input", "tap", *map(str, xy))


def state():
    """本次启动以来最后一个「开/停」；启动后没点过 = 停（默认）。
    11-17：重装后旧日志最后一行是上次的「开」，按整份日志看会以为已开、一下没点。"""
    ls = log_lines()
    k = max([i for i, l in enumerate(ls) if re.search(r"\s启动 v", l)], default=-1)
    last = [l for l in ls[k + 1 :] if re.search(r"\s(开|停)$", l)]
    return last[-1][-1] if last else "停"


def switch_to(xy, want):
    """点开关，直到本次启动以来最后一个「开/停」= want。"""
    for _ in range(2):
        if state() == want:
            return True
        tap(xy)
        time.sleep(1.2)
    return state() == want


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--circle", required=True)
    ap.add_argument("--switch", required=True)
    ap.add_argument("--n", type=int, default=10)
    ap.add_argument("--prefix", default="V15")
    a = ap.parse_args()
    if not 1 <= a.n <= 10:
        sys.exit("每批最多 10 次")
    circle = tuple(map(int, a.circle.split(",")))
    switch = tuple(map(int, a.switch.split(",")))
    os.makedirs(a.out, exist_ok=True)

    act = sh("shell", "dumpsys activity activities | grep -m1 mResumedActivity")
    if not any(
        k in act
        for k in (
            "com.tencent.mm/.ui.LauncherUI",
            "com.tencent.mm/.ui.chatting.ChattingUI",
        )
    ):
        sys.exit("微信不在前台聊天页：" + act.strip())
    start = len(log_lines())

    drv = open(os.path.join(HERE, "verify_driver.js"), encoding="utf-8").read()
    drv = re.sub(r"BASE='V\d+-'", f"BASE='{a.prefix}-'", drv)
    drv = re.sub(r"N=\d+;", f"N={a.n};", drv, count=1)
    tmp = os.path.join(a.out, "driver_used.js")
    open(tmp, "w", encoding="utf-8").write(drv)
    sh("push", tmp, DRV)
    sh(
        "shell",
        "rm",
        "-f",
        f"{DL}/ybd_ready",
        f"{DL}/ybd_go",
        f"{DL}/ybd_done",
        f"{DL}/ybd_verify.json",
    )

    if not switch_to(switch, "开"):
        sys.exit("开不了（日志里没有「开」）")
    say("已开")
    sh(
        "shell",
        "am",
        "start",
        "-n",
        "org.autojs.autoxjs.v6/org.autojs.autojs.external.shortcut.ShortcutActivity",
        "--es",
        "path",
        DRV,
    )
    seen, end = None, time.time() + 25 * a.n + 30
    taps = []
    while time.time() < end:
        r = sh(
            "shell",
            f"cat {DL}/ybd_ready 2>/dev/null; echo; ls {DL}/ybd_done 2>/dev/null",
        ).split()
        if any(x.endswith("ybd_done") for x in r):
            break
        if r and r[0].isdigit() and r[0] != seen:
            seen = r[0]
            sh("shell", f"input tap {circle[0]} {circle[1]}; touch {DL}/ybd_go")
            taps.append((int(seen), time.strftime("%H:%M:%S")))
            say(f"第 {int(seen) + 1} 次：已点大圆")
        time.sleep(0.15)
    else:
        say("超时，没等到 ybd_done")
    time.sleep(1)
    ok_stop = switch_to(switch, "停")
    say("已停" if ok_stop else "停不下来！")

    sh("pull", f"{DL}/ybd_verify.json", os.path.join(a.out, "trials.json"))
    lines = log_lines()[start:]
    open(os.path.join(a.out, "trials.log"), "w", encoding="utf-8").write(
        "\n".join(lines) + "\n"
    )
    sh("shell", "screencap", "-p", "/sdcard/ybd_last.png")
    sh("pull", "/sdcard/ybd_last.png", os.path.join(a.out, "last.png"))
    print(summarize(a.out))
    if not ok_stop:
        sys.exit(2)


def summarize(out):
    """只读原始 trials.json / trials.log 出结果；可单独重跑：python3 send_batch.py --summarize <目录>"""
    rows = json.load(open(os.path.join(out, "trials.json"), encoding="utf-8"))
    log = open(os.path.join(out, "trials.log"), encoding="utf-8").read()
    times = list(map(int, re.findall(r"已注入_未验证发送 起点\d+ 总(\d+)ms", log)))
    res = []
    for i, r in enumerate(rows):
        ns = r.get("after", [])
        mk = next((n for n in ns if n["text"] == r["tag"]), None)
        cnt = sum(
            n["id"].endswith("/tf6") and bool(mk) and n["top"] >= mk["bottom"] - 5
            for n in ns
        )
        res.append(
            {
                "marker": r["tag"],
                "sticker_bubbles_after_marker": cnt,
                "injection_ms": times[i] if i < len(times) else "",
                "error": r.get("error", ""),
            }
        )
    with open(os.path.join(out, "results.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=res[0].keys())
        w.writeheader()
        w.writerows(res)
    good = sum(r["sticker_bubbles_after_marker"] == 1 and not r["error"] for r in res)
    s = [f"次数 {len(res)}；恰好一张 {good}/{len(res)}；注入次数 {len(times)}"]
    if times:
        s.append(
            f"注入毫秒：首下 {times[0]}，中位 {statistics.median(times):g}，最慢 {max(times)}；全部 {times}"
        )
    s.append(
        "开/停：" + " ".join(re.findall(r"\d\d:\d\d:\d\d\.\d+ (?:开|停)$", log, re.M))
    )
    s.append("BATCH " + ("PASS" if good == len(res) == len(times) and res else "FAIL"))
    return "\n".join(s)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--summarize":
        print(summarize(sys.argv[2]))
    else:
        main()
