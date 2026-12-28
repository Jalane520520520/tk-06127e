"""原型结果表：读手机日志（route_*.js 写的 trial 行），出两条路的对照表。

用法：python3 summarize_routes.py <手机日志>
"""

import re
import statistics
import sys

CLIENT_030_MS = 225  # 客户 0.30 上点圆到表情的中位（任务单给的基准）


def phone_lines(log):
    """手机日志每行去掉 phone_common.log 加的「HH:MM:SS 」时间。"""
    for line in log.splitlines():
        yield re.sub(r"^\d\d:\d\d:\d\d ", "", line)


def trials(log):
    for line in phone_lines(log):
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
            route, {"tries": 0, "sent": 0, "steps": {}, "totals": [], "fails": {}}
        )
        r["tries"] += 1
        for k, v in steps.items():
            r["steps"].setdefault(k, []).append(v)
        if sent:
            r["sent"] += 1
            r["totals"].append(sum(steps.values()))
        else:
            r["fails"].setdefault(fail, []).append(n)
    for r in out.values():
        r["median"] = {k: statistics.median(v) for k, v in r["steps"].items()}
        r["median_total"] = statistics.median(r["totals"]) if r["totals"] else None
    return out


def block_line(log):
    return next((ln for ln in phone_lines(log) if ln.startswith("block ")), "")


def table(summary, taps=None):
    """taps: 电脑每条路点了几下（分母）；不给就按手机记下的次数。"""
    taps = taps or {route: r["tries"] for route, r in summary.items()}
    empty = {"tries": 0, "sent": 0, "median": {}, "median_total": None, "fails": {}}
    rows = [
        "| 路线 | 发成/点了几下 | 发成时总毫秒中位 | 比 0.30 的 225ms | 没发成（第几次） | 每步中位 ms（含没发成的） |",
        "|---|---|---|---|---|---|",
    ]
    for route in [*taps, *(k for k in summary if k not in taps)]:
        r = summary.get(route, empty)
        tapped = taps.get(route, r["tries"])
        lost = tapped - r["tries"]
        count = f"{r['sent']}/{tapped}" + (f"（{lost} 下没记录）" if lost > 0 else "")
        total = r["median_total"]
        vs = "-" if total is None else f"{total - CLIENT_030_MS:+g}"
        fails = "；".join(
            f"{why}（第{'、'.join(map(str, ns))}次）" for why, ns in r["fails"].items()
        )
        steps = " ".join(f"{k}={v:g}" for k, v in r["median"].items())
        rows.append(
            f"| {route} | {count} | {'-' if total is None else f'{total:g}'} | {vs} | {fails or '-'} | {steps or '-'} |"
        )
    return "\n".join(rows)


if __name__ == "__main__":
    text = open(sys.argv[1], encoding="utf-8").read()
    print(block_line(text) or "没有 block 行：先跑 block_probe.js")
    print(table(summarize(text)))
