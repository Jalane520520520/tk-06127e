#!/usr/bin/env python3
"""v0.16 设置面板：依次点 3 个大小、6 个颜色，每下截图并记日志（只在桌面做，不发东西）。
用法：python3 panel_check.py <证据目录>（面板须已打开；坐标来自 11-17 荣耀9X 截图，1080 宽）"""

import os, subprocess, sys, time

S = os.environ.get("YBD_SERIAL", "TEST_DEVICE_SERIAL")
LOG = "/sdcard/Download/yibudian.log"


def sh(*a):
    return subprocess.run(["adb", "-s", S, *a], capture_output=True, text=True).stdout


out = sys.argv[1]
n0 = int(sh("shell", f"wc -l < {LOG}").strip())


def shot(name):
    sh("shell", "screencap", "-p", "/sdcard/a.png")
    sh("pull", "/sdcard/a.png", os.path.join(out, name + ".png"))


steps = [("3_size_小", 234, 706), ("3_size_中", 495, 706), ("3_size_大", 759, 706)]
steps += [
    (f"4_color_{i}_{n}", x, 1067)
    for i, (n, x) in enumerate(
        [("绿", 171), ("蓝", 324), ("橙", 482), ("紫", 639), ("粉", 796), ("黑", 950)]
    )
]
for name, x, y in steps:
    sh("shell", "input", "tap", str(x), str(y))
    time.sleep(0.8)
    shot(name)
    print("点", name, x, y)
log = sh("shell", f"tail -n +{n0 + 1} {LOG}")
open(os.path.join(out, "panel_taps.log"), "w", encoding="utf-8").write(log)
print(log)
