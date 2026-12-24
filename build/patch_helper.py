#!/usr/bin/env python3
"""给一步点 APK 加「一步点辅助」无障碍服务（类名 com.google.android.accessibility.selecttospeak.SelectToSpeakService），用同一把证书重新签名。

来由：微信 8.0.52–8.0.80 只对类名是系统读屏类服务的无障碍服务交出界面树，客户手机上只有 AutoX 服务 → 微信窗口节点数=1 → 点不到。
做法出处（不是自创）：掘金 2025-03-26《AccessibilityService微信自动化节点元素混淆问题解决》（Assists 开源库）、GitHub jev-chat-jarvis（微信 8.0.78 实测）。
研究原文：evidence/research_pplx/对照.md。9X 上证实：evidence/verify/svc_exp/结果.md。
微信 8.0.81 起类名不够了（白名单核包名+签名+系统应用），改靠触摸浏览：见下面 java_src 的说明和 evidence/verify/wechat_8081_1222/结果.md。

用法：python3 patch_helper.py <基础APK> <输出APK> [dist目录] [--force-te]
        --force-te：测试包，Android 10 也开触摸浏览（只给 9X 验证用，不能发客户；输出文件名必须带 TEST）
        基础APK = make_apk.py 出的包（签名会被替换成 keys/yibudian.jks，证书和以前相同，可覆盖安装）
"""

import os, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SDK = os.environ.get(
    "ANDROID_SDK", "/opt/homebrew/share/android-commandlinetools"
)  # CI (Linux) passes its own SDK path
BT = SDK + "/build-tools/36.1.0"
AJ = SDK + "/platforms/android-35/android.jar"
CLS_PKG = "com.google.android.accessibility.selecttospeak"
CLS = "SelectToSpeakService"
KS = os.path.join(HERE, "keys", "yibudian.jks")
FORCE_TE_FLAG = "--force-te"


def keystore_password():  # 只在真打包时读（keys/ 不进 git，测试不需要它）
    return open(os.path.join(HERE, "keys", "pass.txt")).read().split("\n")[0].strip()


# 12-22：微信 8.0.81 不再认类名（白名单要包名+签名MD5+系统应用，evidence/verify/wechat_8081_1222/结果.md），
# 但「系统触摸浏览开着」时照样交出界面树。所以辅助服务在连上时打开触摸浏览，并把整屏设成「直通区」，
# 让司机的手指照常点（setTouchExplorationPassthroughRegion 只有 Android 11/API 30 起才有）。
# Android 10 及以下没有直通区，开触摸浏览会让单击变成「选中」，所以默认不开；--force-te 只给测试机（9X 是 Android 10）。
def java_src(force_te):
    return f"""package {CLS_PKG};
import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.graphics.Region;
import android.content.Context;
import android.os.Build;
import android.util.Log;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
public class {CLS} extends AccessibilityService {{
    static final boolean FORCE_TE = {"true" if force_te else "false"};
    static final int WHOLE_SCREEN_PX = 100000;   // 比任何屏都大 = 整屏
    AccessibilityManager.TouchExplorationStateChangeListener teListener;
    @Override protected void onServiceConnected() {{
        if (Build.VERSION.SDK_INT < 30 && !FORCE_TE) return;
        AccessibilityServiceInfo info = getServiceInfo();
        if (info == null) return;
        // 触摸浏览是系统异步打开的：等它真开了再设直通区（不靠猜时间）；已经开着就马上设
        AccessibilityManager am = (AccessibilityManager) getSystemService(Context.ACCESSIBILITY_SERVICE);
        teListener = enabled -> {{ if (enabled) passWholeScreen(); }};
        am.addTouchExplorationStateChangeListener(teListener);
        info.flags |= AccessibilityServiceInfo.FLAG_REQUEST_TOUCH_EXPLORATION_MODE;
        setServiceInfo(info);
        if (am.isTouchExplorationEnabled()) passWholeScreen();
    }}
    // 触摸浏览下系统有两层：触摸浏览（单击变选中）和手势识别（滑动变读屏手势）。两层都直通，手指才和平常一样。
    void passWholeScreen() {{
        if (Build.VERSION.SDK_INT < 30) return;
        Region whole = new Region(0, 0, WHOLE_SCREEN_PX, WHOLE_SCREEN_PX);
        try {{
            setTouchExplorationPassthroughRegion(Display.DEFAULT_DISPLAY, whole);
            setGestureDetectionPassthroughRegion(Display.DEFAULT_DISPLAY, whole);
        }} catch (Throwable t) {{ Log.w("YbdHelper", "passthrough", t); }}
    }}
    @Override public boolean onUnbind(android.content.Intent intent) {{
        if (teListener != null) ((AccessibilityManager) getSystemService(Context.ACCESSIBILITY_SERVICE)).removeTouchExplorationStateChangeListener(teListener);
        return super.onUnbind(intent);
    }}
    @Override public void onAccessibilityEvent(AccessibilityEvent e) {{}}
    @Override public void onInterrupt() {{}}
}}
"""


# 读窗口内容 + 手势 + 允许申请触摸浏览（真正申请在 java_src 里按系统版本决定）
CONFIG = """<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeAllMask"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault"
    android:notificationTimeout="100"
    android:canRetrieveWindowContent="true"
    android:canRequestTouchExplorationMode="true"
    android:canPerformGestures="true" />
"""
SERVICE = f"""        <service android:exported="true" android:label="一步点辅助" android:name="{CLS_PKG}.{CLS}" android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService"/>
            </intent-filter>
            <meta-data android:name="android.accessibilityservice" android:resource="@xml/helper_service_config"/>
        </service>
"""


def run(cmd, **kw):
    p = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if p.returncode != 0:
        sys.exit(
            f"失败：{' '.join(map(str, cmd))[:200]}\n{p.stdout[-800:]}\n{p.stderr[-800:]}"
        )
    return p.stdout + p.stderr


def parse_args(argv):
    """<基础APK> <输出APK> [dist目录] [--force-te]；--force-te 放在哪都行。"""
    from types import SimpleNamespace

    pos = [x for x in argv if x != FORCE_TE_FLAG]
    if len(pos) not in (2, 3):
        sys.exit(__doc__)
    args = SimpleNamespace(
        base=os.path.abspath(pos[0]),
        out=os.path.abspath(pos[1]),
        # 可选：dist 目录，把 APK 内置的 main.js/loader.js 换成它（手机不在手边时用；11-21 9X 掉线）
        dist=os.path.abspath(pos[2]) if len(pos) > 2 else None,
        force_te=FORCE_TE_FLAG in argv,
    )
    if args.force_te and "TEST" not in os.path.basename(args.out):
        sys.exit(
            f"{FORCE_TE_FLAG} 是测试包（安卓10也开触摸浏览，单击会失灵），输出文件名必须带 TEST"
        )
    return args


def compile_helper(workdir, force_te):
    """把辅助服务编成 class，返回 class 文件路径（打包和测试共用这一步）。"""
    src = os.path.join(workdir, "src", *CLS_PKG.split("."))
    os.makedirs(src, exist_ok=True)
    os.makedirs(os.path.join(workdir, "cls"), exist_ok=True)
    open(os.path.join(src, CLS + ".java"), "w").write(java_src(force_te))
    run(
        [
            "javac",
            "--release",
            "8",
            "-cp",
            AJ,
            "-d",
            os.path.join(workdir, "cls"),
            os.path.join(src, CLS + ".java"),
        ]
    )
    return os.path.join(workdir, "cls", *CLS_PKG.split("."), CLS + ".class")


def main():
    args = parse_args(sys.argv[1:])
    base, out, dist, force_te = args.base, args.out, args.dist, args.force_te
    w = tempfile.mkdtemp(
        prefix="ybd_patch_", dir="/tmp"
    )  # javac 在默认的 /var/folders 临时目录里写不了 class 文件（本机实测）
    dec = os.path.join(w, "out")
    run(["apktool", "d", "-s", "-f", "-o", dec, base])  # -s：不拆 dex，保持原样
    if dist:
        for f in ("main.js", "loader.js"):
            shutil.copy(
                os.path.join(dist, f), os.path.join(dec, "assets", "project", f)
            )
        # 脚本换了：build_id（AutoX 只在它变了才重新解压 assets/project）、版本号都跟着脚本走（11-21 9X 实测：同 build_id 覆盖安装仍跑旧副本）
        import json, re

        dsrc = open(os.path.join(dist, "main.js"), encoding="utf-8").read()
        ver = re.search(r'\bVERSION\s*=\s*"([^"]+)"', dsrc).group(1)
        bld = re.search(r'^let BUILD = "([0-9a-f]{8})";$', dsrc, re.M).group(
            1
        )  # make_dist.py 盖的章；没有就不出包
        code = int(ver.split(".")[-1])
        pj = os.path.join(dec, "assets", "project", "project.json")
        j = json.load(open(pj, encoding="utf-8"))
        j["build"]["build_id"] = bld.upper() + "-" + str(code)
        j["build"]["build_number"] = code
        j["versionName"] = ver
        j["versionCode"] = code
        json.dump(j, open(pj, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        ay = os.path.join(dec, "apktool.yml")
        y = open(ay, encoding="utf-8").read()
        y2, n = re.subn(r"(versionCode:\s*)'?\d+'?", r"\g<1>%d" % code, y)
        assert n == 1, "apktool.yml 里找不到 versionCode"
        open(ay, "w", encoding="utf-8").write(y2)
        print(
            "版本",
            ver,
            "BUILD",
            bld,
            "build_id",
            j["build"]["build_id"],
            "versionCode",
            code,
        )
    # 1) 辅助服务的 dex（javac --release 8 + d8）
    print(
        "辅助服务触摸浏览:",
        "任何系统都开（测试包）" if force_te else "Android 11+ 才开",
    )
    helper_class = compile_helper(w, force_te)
    run(
        [
            BT + "/d8",
            "--min-api",
            "21",
            "--lib",
            AJ,
            "--output",
            w,
            helper_class,
        ]
    )
    n = 2
    while os.path.exists(os.path.join(dec, f"classes{n}.dex")):
        n += 1
    shutil.copy(os.path.join(w, "classes.dex"), os.path.join(dec, f"classes{n}.dex"))
    # 2) 服务配置 + manifest
    open(
        os.path.join(dec, "res", "xml", "helper_service_config.xml"),
        "w",
        encoding="utf-8",
    ).write(CONFIG)
    mp = os.path.join(dec, "AndroidManifest.xml")
    s = open(mp, encoding="utf-8").read()
    assert CLS not in s, "基础包里已经有辅助服务"
    key = '        <service android:exported="false" android:foregroundServiceType="mediaProjection"'
    assert s.count(key) == 1, "manifest 里找不到插入点（基础包结构变了）"
    open(mp, "w", encoding="utf-8").write(s.replace(key, SERVICE + key, 1))
    # 3) 重打包、对齐、用同一把证书签名
    pw = keystore_password()
    run(["apktool", "b", "-o", os.path.join(w, "unsigned.apk"), dec])
    run(
        [
            BT + "/zipalign",
            "-f",
            "-p",
            "4",
            os.path.join(w, "unsigned.apk"),
            os.path.join(w, "aligned.apk"),
        ]
    )
    run(
        [
            BT + "/apksigner",
            "sign",
            "--ks",
            KS,
            "--ks-key-alias",
            "yibudian",
            "--ks-pass",
            "pass:" + pw,
            "--key-pass",
            "pass:" + pw,
            "--out",
            out,
            os.path.join(w, "aligned.apk"),
        ]
    )
    v = run([BT + "/apksigner", "verify", "--print-certs", out])
    print([l for l in v.splitlines() if "SHA-256" in l or "DN" in l][:2])
    print("dex:", f"classes{n}.dex", "输出:", out, os.path.getsize(out), "bytes")
    if dist:  # 核对：输出包里的脚本 = dist
        import hashlib, zipfile

        z = zipfile.ZipFile(out)
        for f in ("main.js", "loader.js"):
            a = hashlib.sha256(z.read("assets/project/" + f)).hexdigest()
            b = hashlib.sha256(open(os.path.join(dist, f), "rb").read()).hexdigest()
            assert a == b, f"APK 里的 {f} 和 dist 不一样"
            print(f"assets/project/{f} = dist/{f} = {a[:16]}")
        print("sha256", hashlib.sha256(open(out, "rb").read()).hexdigest())
    shutil.rmtree(w, ignore_errors=True)


if __name__ == "__main__":
    main()
