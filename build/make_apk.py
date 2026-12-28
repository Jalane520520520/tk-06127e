#!/usr/bin/env python3
"""一步点 APK 一键打包：pkg/（make_dist.py --package 出的：dist + 上报地址口令）→ 测试机 AutoX「Packaged Apps」→ 拉回 build/apk/ → 核对 APK 里的脚本 = pkg。

用法：python3 make_apk.py   （自己先做 make_dist.py --package：从 report.local.json 现填 pkg/；版本号从 pkg/main.js 的 VERSION 读）
每一下都先 dump 屏幕、按文字找元素再点，不用记住的坐标（11-16 缺陷：旧坐标点进了拨号盘）。
来由：11-16 时间审计——手工点打包表单 188 秒/次，且易点错。
"""

import hashlib, json, os, re, subprocess, sys, tempfile, time, zipfile

import make_dist

HERE = os.path.dirname(os.path.abspath(__file__))
PKG_DIR = str(make_dist.PKG)  # 不打 dist/：dist 里没有上报地址和口令
OUT = os.path.join(HERE, "apk")
SERIAL = os.environ.get("YBD_SERIAL", "TEST_DEVICE_SERIAL")
AUTOX = "org.autojs.autoxjs.v6"
PH_DIR = "/storage/emulated/0/脚本/yibudian_dist"
PH_PKG = "/storage/emulated/0/脚本/pkg"
APP, PKG = "一步点", "com.yibudian.app"
TICKS = [
    "Hide log",
    "Accessibility Services Required",
    "Floating window permission required",
]
TMP = tempfile.mkdtemp(prefix="ybd_apk_")


def sh(*a, t=30):
    p = subprocess.run(
        ["adb", "-s", SERIAL, *a], capture_output=True, text=True, timeout=t
    )
    return p.stdout + p.stderr


def log(s):
    print(time.strftime("%H:%M:%S"), s, flush=True)


def dump():
    for _ in range(3):
        sh("shell", "uiautomator", "dump", "/sdcard/ybd_ui.xml")
        x = os.path.join(TMP, "ui.xml")
        sh("pull", "/sdcard/ybd_ui.xml", x)
        try:
            raw = open(x, encoding="utf-8").read()
        except OSError:
            raw = ""
        nodes = []
        for n in re.findall(r"<node [^>]+>", raw):
            g = lambda k, n=n: (re.search(k + r'="([^"]*)"', n) or [None, ""])[1]
            b = list(map(int, re.findall(r"\d+", g("bounds")))) or [0, 0, 0, 0]
            nodes.append(
                dict(
                    text=g("text"),
                    desc=g("content-desc"),
                    id=g("resource-id").split("/")[-1],
                    b=b,
                    cx=(b[0] + b[2]) // 2,
                    cy=(b[1] + b[3]) // 2,
                    checkable=g("checkable") == "true",
                    checked=g("checked") == "true",
                    cls=g("class"),
                )
            )
        if nodes:
            return nodes
        time.sleep(1)
    return []


def find(nodes, text=None, id=None, rx=None):
    for n in nodes:
        if text is not None and n["text"] != text and n["desc"] != text:
            continue
        if id is not None and n["id"] != id:
            continue
        if rx is not None and not re.search(rx, n["text"] or n["desc"]):
            continue
        return n
    return None


def tap(n, why):
    sh("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    log(f"点 {why} @({n['cx']},{n['cy']})")


def wait_for(pred, secs, step=1.0):
    end = time.time() + secs
    while time.time() < end:
        ns = dump()
        r = pred(ns)
        if r:
            return ns, r
        time.sleep(step)
    return dump(), None


def die(msg):
    sh("shell", "screencap", "-p", "/sdcard/ybd_fail.png")
    sh("pull", "/sdcard/ybd_fail.png", os.path.join(OUT, "make_apk_fail.png"))
    log("失败：" + msg + "（截图 apk/make_apk_fail.png）")
    sys.exit(1)


def sha(b):
    return hashlib.sha256(b).hexdigest()


BT = "/opt/homebrew/share/android-commandlinetools/build-tools/36.1.0"
KEYS = os.path.join(HERE, "keys")


def sign(apk):
    """11-17：AutoX 打的包用它自带的公用测试证书（CN=Test），华为联网安装检查报「恶意应用」、装好后被「风险管控」
    （无障碍/后台弹窗不许开）。同一个包换成我们自己的证书，9X 联网检查只剩「未备案」提示、有安装按钮。
    证书在 keys/（不进 git，丢了以后的安装包就得先卸载旧的）。"""
    ks, pw = (
        os.path.join(KEYS, "yibudian.jks"),
        open(os.path.join(KEYS, "pass.txt")).read().strip(),
    )
    al = apk + ".aligned"
    for cmd in (
        [f"{BT}/zipalign", "-f", "-p", "4", apk, al],
        [
            f"{BT}/apksigner",
            "sign",
            "--ks",
            ks,
            "--ks-key-alias",
            "yibudian",
            "--ks-pass",
            f"pass:{pw}",
            "--key-pass",
            f"pass:{pw}",
            "--out",
            apk,
            al,
        ],
    ):
        p = subprocess.run(cmd, capture_output=True, text=True)
        if p.returncode:
            sys.exit("签名失败：" + p.stderr)
    os.remove(al)
    out = subprocess.run(
        [f"{BT}/apksigner", "verify", "--print-certs", apk],
        capture_output=True,
        text=True,
    ).stdout
    if "CN=Yibudian" not in out:
        sys.exit("签名后证书不对：" + out)
    log("已用自己的证书签名（CN=Yibudian）")


def to_file_list():
    """把 AutoX 退回到 yibudian_dist 文件列表（AutoX 会恢复上次的打包页）。"""
    sh("shell", "monkey", "-p", AUTOX, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(3)
    for _ in range(8):
        ns = dump()
        loader = find(ns, text="loader", id="name")
        if loader and find(ns, text="main", id="name"):
            return ns
        ex = find(ns, text="Exit directly")
        if ex:
            tap(ex, "Exit directly（不保存打包页）")
            time.sleep(1.5)
            continue
        d = find(ns, text="yibudian_dist", id="name")
        if d:
            tap(d, "文件夹 yibudian_dist")
            time.sleep(1.5)
            continue
        sh("shell", "input", "keyevent", "KEYCODE_BACK")
        log("返回一层")
        time.sleep(1.5)
    die("回不到 yibudian_dist 文件列表")


def main():
    # 每次现填：pkg/ 可能是旧 dist 填出来的，拿它打包就是把旧脚本当新版发出去
    try:
        src = make_dist.package()
    except (ValueError, OSError) as e:
        sys.exit("不出包：%s" % e)
    ver = re.search(r'let VERSION = "([\d.]+)"', src).group(1)
    code = str(int(round(float(ver) * 100)))
    name = f"{APP}_v{ver}.apk"
    log(f"版本 {ver} / {code}")

    # 1 推 pkg，核对手机上的哈希
    local = {
        f: sha(open(os.path.join(PKG_DIR, f), "rb").read())
        for f in ("main.js", "loader.js")
    }
    sh("shell", "mkdir", "-p", PH_DIR, PH_PKG)
    for f in local:
        sh("push", os.path.join(PKG_DIR, f), f"{PH_DIR}/{f}")
        ph = sh("shell", "sha256sum", f"{PH_DIR}/{f}").split()[0]
        if ph != local[f]:
            die(f"{f} 推到手机后哈希不一致")
    log("pkg 已推到手机，哈希一致")
    sh("shell", "rm", "-f", f"{PH_PKG}/{name}")
    # 11-17：装好的一步点悬浮方块挡住 AutoX 菜单（More 点到方块上）→ 打包前先关掉它。
    # force-stop 会把它从「已开的无障碍」里删掉，所以先记下，退出时原样放回。
    import atexit

    acc = sh(
        "shell", "settings", "get", "secure", "enabled_accessibility_services"
    ).strip()

    def put_back():
        if acc and acc != "null":
            sh(
                "shell",
                "settings",
                "put",
                "secure",
                "enabled_accessibility_services",
                f"'{acc}'",
            )
            log("无障碍列表已放回")

    atexit.register(put_back)
    sh("shell", "am", "force-stop", PKG)
    log(f"已关 {PKG}（悬浮方块不挡菜单）")

    # 2 文件列表 → loader 的 ⋮ → More → Packaged Apps
    ns = to_file_list()
    loader = find(ns, text="loader", id="name")
    more = min(
        (n for n in ns if n["id"] == "more"),
        key=lambda n: abs(n["cy"] - loader["cy"]),
        default=None,
    )
    if not more or abs(more["cy"] - loader["cy"]) > 120:
        die("找不到 loader 那一行的 ⋮")
    tap(more, "loader 的 ⋮")
    ns, it = wait_for(lambda ns: find(ns, text="More"), 5)
    if not it:
        die("菜单里没有 More")
    tap(it, "More")
    ns, it = wait_for(lambda ns: find(ns, text="Packaged Apps"), 5)
    if not it:
        die("菜单里没有 Packaged Apps")
    tap(it, "Packaged Apps")
    ns, ok = wait_for(lambda ns: find(ns, text="Application Name"), 10)
    if not ok:
        die("没进入打包表单")

    # 3 用 AutoX 自己的 setText 填表（输入法打不了中文）
    fill = f"""let want=[[/.*yibudian_dist\\/loader\\.js$/,"{PH_DIR}"],[/^\\/storage\\/emulated\\/0\\/脚本\\/yibudian_dist$/,"{PH_PKG}"],
[/^loader$/,"{APP}"],[/^com\\.script\\.loader$/,"{PKG}"],[/^1\\.0\\.0$/,"{ver}"],[/^1$/,"{code}"]];let out=[];
want.forEach(function(w){{let e=className("EditText").packageName("{AUTOX}").textMatches(w[0]).findOnce();
if(e){{e.setText(w[1]);out.push("ok "+w[1]);}}else out.push("MISS "+w[0]);}});
files.write("/sdcard/Download/ybd_fill.txt",out.join("\\n"));"""
    fj = os.path.join(TMP, "ybd_fill.js")
    open(fj, "w", encoding="utf-8").write(fill)
    sh("push", fj, "/sdcard/脚本/ybd_fill.js")
    sh("shell", "rm", "-f", "/sdcard/Download/ybd_fill.txt")
    sh(
        "shell",
        "am",
        "start",
        "-n",
        f"{AUTOX}/org.autojs.autojs.external.shortcut.ShortcutActivity",
        "--es",
        "path",
        "/sdcard/脚本/ybd_fill.js",
    )
    time.sleep(4)
    ns = dump()
    want = {
        PH_DIR: "源目录",
        PH_PKG: "保存位置",
        APP: "应用名",
        PKG: "包名",
        ver: "版本名",
        code: "版本号",
    }
    miss = [v for k, v in want.items() if not find(ns, text=k)]
    if miss:
        die(
            "表单没填上："
            + "、".join(miss)
            + " / "
            + sh("shell", "cat", "/sdcard/Download/ybd_fill.txt")
        )
    log("表单已填并在屏幕上核对：" + "、".join(f"{v}={k}" for k, v in want.items()))

    # 4 勾三项：往下翻，按勾选框后面那行字找
    done = {}
    for _ in range(8):
        ns = dump()
        for i, n in enumerate(ns):
            if n["checkable"] and i + 1 < len(ns) and ns[i + 1]["text"] in TICKS:
                lab = ns[i + 1]["text"]
                if not n["checked"]:
                    tap(n, "勾 " + lab)
                    time.sleep(0.6)
                    n2 = [
                        m
                        for m in dump()
                        if m["checkable"] and abs(m["cy"] - n["cy"]) < 10
                    ]
                    if not (n2 and n2[0]["checked"]):
                        die("勾不上：" + lab)
                done[lab] = True
        if len(done) == len(TICKS) and find(ns, text="Finish"):
            break
        sh("shell", "input", "swipe", "540", "1800", "540", "900", "400")
        time.sleep(1)
    if len(done) != len(TICKS):
        die("没找到这几项：" + "、".join(t for t in TICKS if t not in done))
    log("三项已勾并核对：" + "、".join(TICKS))

    # 5 Finish，等「Packaged successfully」
    ns = dump()
    fin = find(ns, text="Finish")
    if not fin:
        die("找不到 Finish")
    tap(fin, "Finish")
    ns, ok = wait_for(lambda ns: find(ns, text="Packaged successfully"), 180, 3)
    if not ok:
        die("3 分钟内没有出现 Packaged successfully")
    log("AutoX：Packaged successfully")

    # 6 拉回，等大小稳定，核对 APK 里的脚本 = pkg
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, name)
    last = None
    for _ in range(10):
        s = sh("shell", "stat", "-c", "%s", f"{PH_PKG}/{name}").strip()
        if s == last and s.isdigit():
            break
        last = s
        time.sleep(2)
    sh("pull", f"{PH_PKG}/{name}", dst, t=120)
    data = open(dst, "rb").read()
    if str(len(data)) != last:
        die(f"拉回大小 {len(data)} ≠ 手机 {last}")
    z = zipfile.ZipFile(dst)
    for f in local:
        if sha(z.read(f"assets/project/{f}")) != local[f]:
            die(f"APK 里的 {f} 和 pkg 不一样")
    pj = json.loads(z.read("assets/project/project.json"))
    checks = {"main": "loader.js", "name": APP, "packageName": PKG, "versionName": ver}
    bad = {k: pj.get(k) for k, v in checks.items() if pj.get(k) != v}
    perms = pj.get("launchConfig", pj).get("permissions", pj.get("permissions", []))
    if bad:
        die(f"project.json 不对：{bad}")
    sign(dst)
    data = open(dst, "rb").read()
    log(f"产物 {dst}")
    print(f"大小 {len(data)} 字节\nsha256 {sha(data)}")
    for f in local:
        print(f"assets/project/{f} = pkg/{f} = {local[f][:16]}")
    print(
        "project.json",
        json.dumps({k: pj.get(k) for k in checks}, ensure_ascii=False),
        "hideLogs",
        json.dumps(pj, ensure_ascii=False).count('"hideLogs": true') > 0,
        "perms",
        perms,
    )
    sh("shell", "input", "keyevent", "KEYCODE_BACK")
    print("MAKE_APK PASS")


if __name__ == "__main__":
    if (
        len(sys.argv) == 3 and sys.argv[1] == "--sign"
    ):  # 只给已有的包换签名：make_apk.py --sign apk/一步点_v0.17.apk
        sign(sys.argv[2])
        print("sha256", sha(open(sys.argv[2], "rb").read()))
    else:
        main()
