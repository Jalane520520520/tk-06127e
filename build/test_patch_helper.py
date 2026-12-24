#!/usr/bin/env python3
"""patch_helper.py 的检查（12-22 微信 8.0.81：辅助服务要能申请触摸浏览，evidence/verify/wechat_8081_1222/结果.md）。
用法：python3 test_patch_helper.py    退出码 0 = 过
"""

import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import patch_helper as ph

# 1) 命令行：--force-te 放在哪都只是开关，不会被当成文件路径
a = ph.parse_args(["base.apk", "out_TEST.apk", "dist", "--force-te"])
assert (
    os.path.basename(a.base),
    os.path.basename(a.out),
    os.path.basename(a.dist),
    a.force_te,
) == (
    "base.apk",
    "out_TEST.apk",
    "dist",
    True,
), a
a = ph.parse_args(["--force-te", "base.apk", "out_TEST.apk"])
assert (os.path.basename(a.base), os.path.basename(a.out), a.dist, a.force_te) == (
    "base.apk",
    "out_TEST.apk",
    None,
    True,
), a
a = ph.parse_args(["base.apk", "out.apk"])
assert a.force_te is False and a.dist is None, a
# 测试包（安卓10也开触摸浏览）不能发客户：输出文件名不带 TEST 就拒绝
try:
    ph.parse_args(["base.apk", "一步点_v0.32.apk", "--force-te"])
    raise AssertionError("--force-te 输出名不带 TEST 竟然放行了")
except SystemExit as e:
    assert "TEST" in str(e.code), e.code

# 2) 生成的辅助服务用真的 Android SDK 编得过，两种包里 FORCE_TE 的值对（发布包 false：安卓10不开触摸浏览）
import subprocess, tempfile


def compiled_force_te(force_te):
    with tempfile.TemporaryDirectory(prefix="ybd_test_") as w:
        cls = ph.compile_helper(w, force_te)
        out = subprocess.run(
            ["javap", "-constants", cls], capture_output=True, text=True
        ).stdout
    line = [x for x in out.splitlines() if "FORCE_TE =" in x]
    assert line, "编出来的类里没有 FORCE_TE:\n" + out
    return line[0].strip()


release, test_build = compiled_force_te(False), compiled_force_te(True)
assert release.endswith("FORCE_TE = false;"), release
assert test_build.endswith("FORCE_TE = true;"), test_build

# 3) 辅助服务配置声明能申请触摸浏览（没有它系统不给开，9X 实测 capabilities=33 → 35）
import xml.etree.ElementTree as ET

ANDROID = "{http://schemas.android.com/apk/res/android}"
cfg = ET.fromstring(ph.CONFIG.encode("utf-8")).attrib
assert cfg.get(ANDROID + "canRequestTouchExplorationMode") == "true", cfg
assert cfg.get(ANDROID + "canRetrieveWindowContent") == "true", cfg

print("test_patch_helper: PASS")
