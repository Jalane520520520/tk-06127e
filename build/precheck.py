#!/usr/bin/env python3
"""一步点 开工检查：一次查完手机、网络、Gitee、广州服务器，缺什么一条通知列全。

用法：python3 precheck.py [--no-notify]
来由：11-16 时间审计——手机没连、空间满、锁屏、Gitee 登录过期都是干到一半才发现，
每次各等一轮用户。开工先跑这一个，缺的一次说清。
"""

import datetime, os, re, sqlite3, subprocess, sys
from urllib.parse import urlparse

SERIAL = os.environ.get("YBD_SERIAL", "TEST_DEVICE_SERIAL")  # 测试机 荣耀9X HLK-AL00
APP = "com.yibudian.app"
AUTOX = "org.autojs.autoxjs.v6"
FEED_HOST = "raw.giteeusercontent.com"
MIN_FREE_KB = 1_000_000  # 装 APK 至少 1GB（安卓自己留 ~500MB）
COOKIES = os.path.expanduser("~/.config/gitee-web/Default/Cookies")
GITEE_KEY = os.path.expanduser("~/.ssh/gitee_deploy")
CHINA_KEY = os.path.expanduser("~/.ssh/china_ip")
NOTIFY = os.path.expanduser("~/.otterbeam/bin/otar-main")


def china_host():
    """广州服务器就是上报服务器；地址不进仓库，从 report.local.json 的 url 里取。没有就返回 None。"""
    import make_dist

    try:
        url, _ = make_dist.read_report_config(make_dist.REPORT_CONFIG)
    except (ValueError, OSError):
        return None
    return "root@" + urlparse(url).hostname


def run(cmd, t=20):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=t)
        return p.returncode, (p.stdout + p.stderr).strip()
    except subprocess.TimeoutExpired:
        return 124, "timeout"


def adb(sh, t=15):
    return run(["adb", "-s", SERIAL, "shell", sh], t)


def checks():
    ok, bad = [], []  # bad: (问题, 怎么修)
    rc, out = run(["adb", "devices"])
    if not re.search(SERIAL + r"\s+device", out):
        state = re.search(SERIAL + r"\s+(\S+)", out)
        bad.append(
            (
                f"测试机没连上（{state.group(1) if state else '不在列表'}）",
                "插上 USB 线、解锁、点「允许USB调试」",
            )
        )
        phone = False
    else:
        ok.append("测试机已连")
        phone = True
    if phone:
        rc, out = adb("df /data | tail -1")
        m = re.search(r"\s(\d+)\s+\d+%", out)
        free = int(m.group(1)) if m else 0
        (
            ok.append(f"手机空间 {free // 1024}MB")
            if free >= MIN_FREE_KB
            else bad.append(
                (
                    f"手机空间只剩 {free // 1024}MB（装 APK 要 1GB）",
                    "我先跑 pm trim-caches；还不够就清微信缓存（要你点头）",
                )
            )
        )
        rc, out = adb(
            "dumpsys window | grep -E 'mShowingLockscreen|isStatusBarKeyguard|mDreamingLockscreen'"
        )
        locked = re.search(
            r"(isStatusBarKeyguard|mShowingLockscreen|mDreamingLockscreen)=true", out
        )
        rc2, scr = adb("dumpsys power | grep -m1 'mWakefulness='")
        if locked or "Asleep" in scr:
            bad.append(("手机锁屏/黑屏", "解锁一次；设置→显示→休眠改成 30 分钟"))
        else:
            ok.append("手机亮屏未锁")
        rc, out = adb(f"ping -c1 -W3 {FEED_HOST} >/dev/null && echo net_ok")
        (
            ok.append("手机能连 Gitee")
            if "net_ok" in out
            else bad.append(("手机连不上 Gitee（没网）", "手机连 Wi‑Fi 或开数据"))
        )
        rc, out = adb("settings get secure enabled_accessibility_services")
        for pkg, name in ((AUTOX, "AutoX"), (APP, "一步点")):
            rc2, inst = adb(f"pm path {pkg}")
            if "package:" not in inst:
                (
                    bad.append((f"{name} 没装", "我来装"))
                    if pkg == AUTOX
                    else ok.append("一步点未装（全新安装测试时正常）")
                )
            elif pkg in out:
                ok.append(f"{name} 无障碍已开")
            else:
                bad.append(
                    (
                        f"{name} 无障碍没开",
                        "设置→辅助功能→已安装的服务→打开（我能点就我点）",
                    )
                )
    rc, out = run(
        [
            "ssh",
            "-T",
            "-p",
            "443",
            "-i",
            GITEE_KEY,
            "-o",
            "IdentitiesOnly=yes",
            "-o",
            "ConnectTimeout=8",
            "-o",
            "BatchMode=yes",
            "git@ssh.gitee.com",
        ],
        20,
    )
    (
        ok.append("Gitee 推送钥匙可用")
        if "successfully authenticated" in re.sub(r"\x1b\[[0-9;]*m", "", out).lower()
        else bad.append(
            (
                "Gitee 推送钥匙不通：" + out[:80],
                "检查 ~/.ssh/gitee_deploy 是否还在仓库部署公钥里",
            )
        )
    )
    try:
        db = sqlite3.connect(f"file:{COOKIES}?immutable=1", uri=True)
        row = db.execute(
            "select expires_utc from cookies where host_key like '%gitee.com' "
            "and name='remember_user_token'"
        ).fetchone()
        exp = (
            datetime.datetime(1601, 1, 1) + datetime.timedelta(microseconds=row[0])
            if row
            else None
        )
    except Exception:
        exp = None
    days = (exp - datetime.datetime.utcnow()).days if exp else -1
    (
        ok.append(f"Gitee 网页登录还有 {days} 天")
        if days >= 3
        else bad.append(
            (
                f"Gitee 网页登录{'已过期' if days < 0 else f'只剩 {days} 天'}",
                "你在弹出的 Gitee 窗口里登录一次（建仓库/改设置才需要；推送不需要）",
            )
        )
    )
    host = china_host()
    if host is None:
        bad.append(
            (
                "缺少 report.local.json，不知道广州服务器地址",
                "照 report.example.json 填一份",
            )
        )
    else:
        rc, out = run(
            [
                "ssh",
                "-i",
                CHINA_KEY,
                "-o",
                "IdentitiesOnly=yes",
                "-o",
                "ConnectTimeout=8",
                "-o",
                "BatchMode=yes",
                host,
                f"curl -s -o /dev/null -w '%{{http_code}}' https://{FEED_HOST}/ --max-time 8",
            ],
            25,
        )
        (
            ok.append("广州服务器可用")
            if rc == 0
            else bad.append(
                ("广州服务器连不上：" + out[:60], "我查阿里云控制台/重启 ECS")
            )
        )
    return ok, bad


def main():
    ok, bad = checks()
    for s in ok:
        print("✓", s)
    for p, f in bad:
        print("✗", p, "→", f)
    if bad and "--no-notify" not in sys.argv:
        msg = "一步点开工检查缺 %d 项：" % len(bad) + "；".join(
            f"{p}→{f}" for p, f in bad
        )
        run([NOTIFY, "notify", msg])
        print("已通知手机")
    print("PRECHECK", "PASS" if not bad else f"FAIL {len(bad)}")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
