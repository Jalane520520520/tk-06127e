"""原型跑法（荣耀 9X 插在这台电脑上）：证明被挡 → 每条路点圆 10 次 → 拉日志和截图 → 出表。

用法：python3 run_routes.py <证据目录> --只发文件传输助手
跑前人要做：微信打开「文件传输助手」，表情面板收起；先在手机上跑过一次 setup_positions.js（记位置）。
点圆用 adb input tap（和手指一样，不开触摸浏览）。
"""

import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import summarize_routes

SERIAL = os.environ.get(
    "YBD_SERIAL", "TEST_DEVICE_SERIAL"
)  # 荣耀 9X，和 precheck.py 一样
AUTOX_RUN = [
    "am",
    "start",
    "-n",
    "org.autojs.autoxjs.v6/org.autojs.autojs.external.shortcut.ShortcutActivity",
    "--es",
    "path",
]
# 和 phone_common.js 的 DIR、LOG 是同一个地方：改一边要改另一边
PHONE_DIR = "/sdcard/Download/ybd_proto/"
PHONE_LOG = PHONE_DIR + "ybd_proto.log"
HERE = Path(__file__).resolve().parent
SCRIPTS = [
    "blocked_send_core.js",
    "phone_common.js",
    "circle.js",
    "block_probe.js",
    "route_image.js",
    "route_fixed.js",
    "route_pixel.js",
    "setup_positions.js",
]
TRIES, GAP_S = 10, 5


def adb(*a, t=30, text=True):
    return subprocess.run(
        ["adb", "-s", SERIAL, *a],
        check=True,
        capture_output=True,
        text=text,
        timeout=t,
    ).stdout


def phone_log():
    return adb("shell", "cat", PHONE_LOG)


def wait_for(text, deadline):
    end = time.time() + deadline
    while time.time() < end:
        if text in phone_log():
            return
        time.sleep(1)
    raise SystemExit(f"等 {text!r} 超时：看手机屏幕")


def circle_center(log, route):
    """circle.js 在 ready 行写出圆的位置，这里不再抄一份。"""
    m = re.search(rf"ready route={route} circle=(\{{.*\}})", log)
    c = json.loads(m.group(1))
    return c["x"] + c["size"] // 2, c["y"] + c["size"] // 2


def main(out):
    out.mkdir(parents=True, exist_ok=True)
    for f in SCRIPTS:
        adb("push", str(HERE / f), PHONE_DIR + f)
    adb("shell", "rm", "-f", PHONE_LOG)
    (out / "block_wechat.png").write_bytes(
        adb("exec-out", "screencap", "-p", text=False)
    )
    adb("shell", *AUTOX_RUN, PHONE_DIR + "block_probe.js")
    wait_for("DONE block", 30)
    taps = {}  # 每条路电脑真点了几下：表的分母
    for route in ("image", "fixed", "pixel"):
        adb("shell", *AUTOX_RUN, PHONE_DIR + f"route_{route}.js")
        wait_for(f"ready route={route}", 30)
        center = circle_center(phone_log(), route)
        time.sleep(2)
        taps[route] = 0
        for _ in range(TRIES):
            adb("shell", "input", "tap", *map(str, center))
            taps[route] += 1
            time.sleep(GAP_S)
            if f"STOP route={route}" in phone_log():
                break
        adb("shell", "am", "force-stop", "org.autojs.autoxjs.v6")
        time.sleep(2)
    adb("pull", PHONE_DIR, str(out / "phone"))
    text = phone_log()
    (out / "ybd_proto.log").write_text(text, encoding="utf-8")
    result = (
        summarize_routes.block_line(text)
        + "\n\n"
        + summarize_routes.table(summarize_routes.summarize(text), taps)
        + "\n"
    )
    (out / "结果.md").write_text(result, encoding="utf-8")
    print(result)


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[2] != "--只发文件传输助手":
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]).resolve())
