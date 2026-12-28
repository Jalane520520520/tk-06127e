#!/usr/bin/env python3
"""make_apk.py 推到手机的是现填的包（假地址假口令），不是 dist、也不是别的目录。
没有真手机：假 adb 只收 push、答 sha256sum，推完后第一条别的命令就叫停。
用法：python3 test_make_apk.py    退出码 0 = 过
"""

import functools, hashlib, os, shutil, sys, tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_apk, make_dist

FAKE_URL = "http://report.test.invalid:9/yb/report"
FAKE_TOKEN = "made-up-token-for-tests"

tmp = Path(tempfile.mkdtemp(prefix="ybd_apk_test_"))
config = tmp / "report.local.json"
config.write_text('{"url": "%s", "token": "%s"}' % (FAKE_URL, FAKE_TOKEN))
out = tmp / "pkg"
make_apk.PKG_DIR = str(out)
make_dist.package = functools.partial(make_dist.package, config, out)

pushed = {}


class Stop(Exception):
    pass


def fake_adb(*a, t=30):
    if a[0] == "push":
        pushed[a[2]] = Path(a[1]).read_bytes()
        return ""
    if a[:2] == ("shell", "mkdir"):
        return ""
    if a[:2] == ("shell", "sha256sum"):
        return hashlib.sha256(pushed[a[2]]).hexdigest() + "  " + a[2]
    raise Stop(a)


make_apk.sh = fake_adb
try:
    make_apk.main()
except Stop:
    pass

main_js = pushed[make_apk.PH_DIR + "/main.js"].decode()
assert 'let RPT_URL = "%s", RPT_TK = "%s";' % (FAKE_URL, FAKE_TOKEN) in main_js, (
    "推到手机的 main.js 应填了文件里的地址和口令"
)
assert main_js == (out / "main.js").read_text()
assert make_apk.PKG == "com.yibudian.app", "包名不能被包目录顶掉"
shutil.rmtree(tmp)
shutil.rmtree(make_apk.TMP)
print("PASS test_make_apk（推到手机的是现填的 pkg/main.js）")
