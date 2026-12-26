#!/usr/bin/env python3
"""出包前的离线检查：每一项都在 Mac 上就能查，不用上手机。有一项不过就不出包。
来由（11-21 老板指正）：根问题 = 分不清手机上跑的是哪份脚本。有 bug 的旧包和修好的新包日志都写「内置 0.24」，
包里脚本已是新的、手机仍跑旧解压副本。所以每个包必须自己说清是哪份：版本号递增 + 脚本内容哈希（BUILD）写进启动日志和上报。
用法：python3 check_release.py            查 dist
      python3 check_release.py <APK>      再查 APK 里的脚本、项目文件和签名
退出码 0 = 全过
"""

import hashlib, json, re, subprocess, sys, zipfile
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import make_dist  # noqa: E402  上面一行让它从 build/ 找到

CERT = "85ac2e32c2cc0c1f88b43519153ae1a4b7d24d5e45b3f8e8f572a4fe3ebecb2d"
BT = "/opt/homebrew/share/android-commandlinetools/build-tools/36.1.0"
fails = []


def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (("  " + detail) if detail else ""))
    if not cond:
        fails.append(name)


def vt(s):
    return tuple(int(x) for x in s.split("."))


def sha(b):
    return hashlib.sha256(b).hexdigest()


dist = (HERE / "dist" / "main.js").read_text()
dloader = (HERE / "dist" / "loader.js").read_text()

# 1 版本号：和版本表最上面一行一致，且比表里其它所有版本都大
ver = re.search(r'\bVERSION\s*=\s*"([^"]+)"', dist).group(1)
rows = re.findall(
    r"^\|\s*(\d+(?:\.\d+)+)(?:–[\d.]+)?\s*\|", (HERE / "版本.md").read_text(), re.M
)
ok(
    "版本号=版本.md 最上面一行",
    bool(rows) and rows[0] == ver,
    f"VERSION={ver} 版本.md 首行={rows[0] if rows else None}",
)
ok(
    "版本号比以前所有版本都大",
    bool(rows) and all(vt(ver) > vt(r) for r in rows[1:]),
    f"VERSION={ver} 其它行={rows[1:4]}…",
)

# 2 盖章：BUILD = 把 BUILD 那行清空后整份 dist 的 sha256 前 8 位
m = re.search(r'^let BUILD = "([0-9a-f]{8})";$', dist, re.M)
ok("dist 里有 BUILD 盖章（8 位十六进制）", bool(m))
if m:
    blank = dist.replace(m.group(0), 'let BUILD = "";', 1)
    ok(
        "BUILD = 内容哈希（重算一致）",
        sha(blank.encode())[:8] == m.group(1),
        f"盖章={m.group(1)} 重算={sha(blank.encode())[:8]}",
    )
build = m.group(1) if m else None

# 3 启动日志和上报都带 BUILD；上报地址和口令留空（出包时才填，仓库里不放）
ok(
    "启动日志写 脚本=BUILD",
    re.search(r'L\("启动 v" \+ VERSION \+ " 脚本=" \+ \(BUILD \|\| "源码"\)\)', dist)
    is not None,
)
ok("上报字段 build=BUILD", re.search(r"build: BUILD\b", dist) is not None)
ok("dist 里上报地址和口令是空的", dist.count(make_dist.BLANK_REPORT) == 1)

# 4 dist 不是过期的（和 main.js + panel_geometry.js 现合成的一样，只差 BUILD 那行）
fresh = make_dist.render()
if m:
    ok(
        "dist = 现合成（不是过期副本）",
        fresh == blank,
        "不一样：先跑 python3 make_dist.py",
    )

# 5 顶层常量先赋值再使用
r = subprocess.run(
    [sys.executable, str(HERE / "test_init_order.py"), str(HERE / "dist" / "main.js")],
    capture_output=True,
    text=True,
)
ok("test_init_order", r.returncode == 0, (r.stdout + r.stderr).strip()[:160])

# 6 APK
if len(sys.argv) > 1:
    apk = Path(sys.argv[1])
    z = zipfile.ZipFile(apk)
    # APK 里的是 make_dist.py --package 填过地址和口令的：把那一行换回空的，其余应和 dist 逐字一样
    amain = z.read("assets/project/main.js").decode()
    filled = re.search(
        r'^let RPT_URL = "(?:[^"\\]|\\.)+", RPT_TK = "(?:[^"\\]|\\.)+";', amain, re.M
    )
    ok("APK 内置 main.js 填了上报地址和口令", bool(filled))
    ok(
        "APK 内置 main.js = dist（除地址口令那一行）",
        bool(filled)
        and amain.replace(filled.group(0), make_dist.BLANK_REPORT, 1) == dist,
    )
    ok(
        "APK 内置 loader.js = dist",
        sha(z.read("assets/project/loader.js")) == sha(dloader.encode()),
    )
    pj = json.loads(z.read("assets/project/project.json"))
    ok(
        "APK build_id 随脚本变",
        build is not None and pj["build"]["build_id"].startswith(build.upper()),
        pj["build"]["build_id"],
    )
    ok(
        "APK versionName=VERSION",
        pj.get("versionName") == ver,
        str(pj.get("versionName")),
    )
    c = subprocess.run(
        [BT + "/apksigner", "verify", "--print-certs", str(apk)],
        capture_output=True,
        text=True,
    )
    ok(
        "APK 证书 = 以前的（可覆盖安装）",
        CERT in c.stdout,
        c.stdout.strip().splitlines()[0] if c.stdout.strip() else c.stderr[:100],
    )
    names = z.namelist()
    ok(
        "APK 有辅助服务 dex",
        any(n.startswith("classes") and n.endswith(".dex") for n in names),
    )
    ok(
        "APK manifest 含辅助服务",
        b"SelectToSpeakService"
        in b"".join(
            z.read(n) for n in names if n.startswith("classes") and n.endswith(".dex")
        ),
    )

print(
    "\n"
    + (
        "全部通过，可以出包/上手机"
        if not fails
        else "不过 %d 项：%s" % (len(fails), "、".join(fails))
    )
)
sys.exit(1 if fails else 0)
