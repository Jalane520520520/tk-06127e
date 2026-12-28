"""把 main.js 和 panel_geometry.js 合成一个文件 dist/main.js（热更新只推一个文件；loader 用 execScript 跑代码时 require 相对路径不可用）。
并给它盖章：BUILD = 把 `let BUILD = "";` 那行清空后整份内容的 sha256 前 8 位。盖章后启动日志、上报都带它，
手机上看一行日志就知道跑的是哪份（11-21 根问题：分不清手机上跑的是哪份脚本）。
上报服务器的地址和口令不进仓库（dist 也不带）：出包（APK 或推 Gitee）前用 --package 从不进 git 的
report.local.json 填进 dist/main.js，写到 pkg/。BUILD 照旧按填之前的内容算，所以 check_release 的盖章核对不变。
    python3 make_dist.py             -> 打印 dist/main.js 的版本、BUILD 和 sha256
    python3 make_dist.py --package   -> pkg/main.js + pkg/loader.js（出包用这一份）
        [--config 文件] [--out 目录]   默认 report.local.json、pkg/（测试用假值时才换）
"""

import hashlib, json, re, sys
from pathlib import Path
from urllib.parse import urlparse

here = Path(__file__).parent
BLANK = 'let BUILD = "";'
BLANK_REPORT = 'let RPT_URL = "", RPT_TK = "";'
# report_line 写出来的样子（json.dumps 会转义引号和反斜杠）；check_release 认 APK 里填过的那一行用它
FILLED_REPORT = re.compile(
    r'^let RPT_URL = "(?:[^"\\]|\\.)+", RPT_TK = "(?:[^"\\]|\\.)+";', re.M
)
REPORT_CONFIG = here / "report.local.json"
PKG = here / "pkg"


def render_base():
    """合成业务源码；未加入诊断及BUILD盖章。"""
    main = (here / "main.js").read_text()
    geo = (here / "panel_geometry.js").read_text()
    line = "let Geometry = require('./panel_geometry.js');"
    assert main.count(line) == 1
    assert main.count(BLANK) == 1, "main.js 里要有且只有一行 " + BLANK
    inline = (
        "let Geometry = (function () { let module = { exports: {} };\n"
        + geo
        + "\nreturn module.exports; })();"
    )
    out = main.replace(line, inline)
    assert "require(" not in out, "还有 require，单文件跑不了"
    return out


def render():
    """合成诊断发布版但不盖章；check_release核对dist。"""
    out = render_base()
    if 'let VERSION = "0.28";' in out:
        from probe.make_timing import generate

        out = generate(
            out.replace('let VERSION = "0.28";', 'let VERSION = "0.27";', 1),
            production=True,
        )
    return out


def report_line(url, token):
    return "let RPT_URL = %s, RPT_TK = %s;" % (json.dumps(url), json.dumps(token))


def read_report_config(path):
    """返回 (url, token)；不对就抛 ValueError，消息一行说清哪个文件、缺什么。"""
    if not path.is_file():
        raise ValueError(
            "缺少 %s（照 report.example.json 复制一份，填上报地址和口令）" % path
        )
    try:
        cfg = json.loads(path.read_text())
    except ValueError:
        raise ValueError("%s 不是合法 JSON" % path) from None
    url, token = (
        cfg.get(k) if isinstance(cfg, dict) else None for k in ("url", "token")
    )
    if not (
        isinstance(url, str)
        and re.match(r"^https?://\S+$", url)
        and urlparse(url).hostname
    ):
        raise ValueError("%s 里 url 要是 http:// 或 https:// 开头的地址" % path)
    if not (isinstance(token, str) and token.strip()):
        raise ValueError("%s 里 token 是空的" % path)
    return url, token


def package(config=REPORT_CONFIG, out_dir=PKG):
    """dist/main.js 填上地址和口令 → out_dir/main.js，loader.js 一起放（APK 打包目录要它）。
    先删上次留下的包：不论哪一步出错，都不会剩一份旧包被当成新包打进 APK。"""
    targets = [out_dir / "main.js", out_dir / "loader.js"]
    for t in targets:
        try:
            t.unlink(missing_ok=True)
        except OSError:
            pass  # 删不掉的（比如被目录占着）下面写包时同样会失败，在那里报一行
    url, token = read_report_config(config)
    src = (here / "dist" / "main.js").read_text()
    if src.count(BLANK_REPORT) != 1:
        raise ValueError("dist/main.js 里要有且只有一行 " + BLANK_REPORT)
    out = src.replace(BLANK_REPORT, report_line(url, token), 1)
    out_dir.mkdir(parents=True, exist_ok=True)
    targets[0].write_text(out)
    targets[1].write_text((here / "dist" / "loader.js").read_text())
    return out


def package_main(args):
    import argparse

    ap = argparse.ArgumentParser(prog="make_dist.py --package")
    ap.add_argument("--config", type=Path, default=REPORT_CONFIG)
    ap.add_argument("--out", type=Path, default=PKG)
    a = ap.parse_args(args)
    try:
        out = package(a.config, a.out)
    except (ValueError, OSError) as e:
        print("不出包：%s" % e, file=sys.stderr)
        return 1
    v = re.search(r'\bVERSION\s*=\s*"([^"]+)"', out).group(1)
    b = re.search(r'^let BUILD = "([0-9a-f]{8})";$', out, re.M).group(1)
    print(v, b, a.out / "main.js", hashlib.sha256(out.encode()).hexdigest())
    return 0


def main():
    out = render()
    build = hashlib.sha256(out.encode()).hexdigest()[:8]
    out = out.replace(BLANK, 'let BUILD = "%s";' % build, 1)
    (here / "dist").mkdir(exist_ok=True)
    (here / "dist" / "main.js").write_text(out)
    (here / "dist" / "loader.js").write_text(
        (here / "loader.js").read_text()
    )  # APK 打包目录 = dist/，入口 loader.js
    v = re.search(r'\bVERSION\s*=\s*"([^"]+)"', out).group(1)
    print(v, build, hashlib.sha256(out.encode()).hexdigest())


if __name__ == "__main__":
    if sys.argv[1:2] == ["--package"]:
        sys.exit(package_main(sys.argv[2:]))
    main()
