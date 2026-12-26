"""原型结果表：读手机日志（route_*.js 写的 trial 行），出两条路的对照表。

用法：python3 summarize_routes.py <手机日志>
"""

import re
import statistics
import sys

CLIENT_030_MS = 225  # 客户 0.30 上点圆到表情的中位（任务单给的基准）


def trials(log):
    for line in log.splitlines():
        # phone_common.log puts "HH:MM:SS " in front of every line
        line = re.sub(r"^\d\d:\d\d:\d\d ", "", line)
        if not line.startswith("trial "):
            continue
        kv = dict(re.findall(r"(\S+)=(\S+)", line))
        steps = {
            k: int(v) for k, v in kv.items() if k not in ("route", "n", "sent", "fail")
        }
        yield kv["route"], int(kv["n"]), kv["sent"] == "1", kv["fail"], steps


def summarize(log):
    out = {}
    for route, n, sent, fail, steps in trials(log):
        r = out.setdefault(
            route, {"tries": 0, "sent": 0, "steps": {}, "totals": [], "first_fail": "-"}
        )
        r["tries"] += 1
        for k, v in steps.items():
            r["steps"].setdefault(k, []).append(v)
        if sent:
            r["sent"] += 1
            r["totals"].append(sum(steps.values()))
        elif r["first_fail"] == "-":
            r["first_fail"] = f"第{n}次 {fail}"
    for r in out.values():
        r["median"] = {k: statistics.median(v) for k, v in r["steps"].items()}
        r["median_total"] = statistics.median(r["totals"]) if r["totals"] else None
    return out


def block_line(log):
    return next(
        (ln for ln in log.splitlines() if ln.split(" ", 1)[-1].startswith("block ")), ""
    ).split(" ", 1)[-1]


def table(summary):
    rows = [
        "| 路线 | 发成 | 发成时总毫秒中位 | 比 0.30 的 225ms | 第一次没发成 | 每步中位 ms |",
        "|---|---|---|---|---|---|",
    ]
    for route, r in summary.items():
        total = r["median_total"]
        vs = "-" if total is None else f"{total - CLIENT_030_MS:+g}"
        steps = " ".join(f"{k}={v:g}" for k, v in r["median"].items())
        rows.append(
            f"| {route} | {r['sent']}/{r['tries']} | {'-' if total is None else f'{total:g}'} | {vs} | {r['first_fail']} | {steps} |"
        )
    return "\n".join(rows)


if __name__ == "__main__":
    text = open(sys.argv[1], encoding="utf-8").read()
    print(block_line(text) or "没有 block 行：先跑 block_probe.js")
    print(table(summarize(text)))
