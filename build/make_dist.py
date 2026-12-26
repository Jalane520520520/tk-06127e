"""把 main.js 和 panel_geometry.js 合成一个文件 dist/main.js（热更新只推一个文件；loader 用 execScript 跑代码时 require 相对路径不可用）。
并给它盖章：BUILD = 把 `let BUILD = "";` 那行清空后整份内容的 sha256 前 8 位。盖章后启动日志、上报都带它，
手机上看一行日志就知道跑的是哪份（11-21 根问题：分不清手机上跑的是哪份脚本）。
    python3 make_dist.py   -> 打印 dist/main.js 的版本、BUILD 和 sha256
上报地址和口令（工单 #12）：仓库是公开的，main.js 里只有占位。出真包时在 Mac 上设环境变量
    YB_RPT_URL=http://…/yb/report YB_RPT_TK=… python3 make_dist.py
就把两样填进 dist/main.js（BUILD 也随之变，认得出是真包）。两个都不设 = 留占位，提交的 dist 就是这种。
填过的 dist 不能提交：不设变量时 check_release 的「dist = 现合成」会不过。
    python3 make_dist.py DIR  -> 写到 DIR 而不是 dist/（测试用）
"""

import hashlib, json, os, re, sys
from pathlib import Path

here = Path(__file__).parent
BLANK = 'let BUILD = "";'
RPT_LINE = re.compile(r'^let RPT_URL = "[^"]*", RPT_TK = "[^"]*";$', re.M)


def report_values(env):
    """(地址, 口令)；两个都没设 = None。只设一个多半是漏了，直接报错，免得出一个哪儿都报不到的包。"""
    url, tk = env.get("YB_RPT_URL", ""), env.get("YB_RPT_TK", "")
    if not url and not tk:
        return None
    if not (url and tk):
        sys.exit("YB_RPT_URL 和 YB_RPT_TK 要一起设（现在只设了一个）")
    if not url.endswith("/report"):
        # 远程线地址是把结尾的 report 换成 remote/ 得来的
        sys.exit("YB_RPT_URL 要以 /report 结尾：" + url)
    return url, tk


def stamp_report(out, env):
    vals = report_values(env)
    if vals is None:
        return out
    assert len(RPT_LINE.findall(out)) == 1, "main.js 里要有且只有一行 RPT_URL/RPT_TK"
    line = "let RPT_URL = %s, RPT_TK = %s;" % tuple(json.dumps(v) for v in vals)
    return RPT_LINE.sub(lambda _: line, out, count=1)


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


def render(env=os.environ):
    """合成诊断发布版但不盖章；check_release核对dist。"""
    out = stamp_report(render_base(), env)
    if 'let VERSION = "0.28";' in out:
        from probe.make_timing import generate

        out = generate(
            out.replace('let VERSION = "0.28";', 'let VERSION = "0.27";', 1),
            production=True,
        )
    return out


def main(out_dir):
    out = render()
    build = hashlib.sha256(out.encode()).hexdigest()[:8]
    out = out.replace(BLANK, 'let BUILD = "%s";' % build, 1)
    out_dir.mkdir(exist_ok=True)
    (out_dir / "main.js").write_text(out)
    (out_dir / "loader.js").write_text(
        (here / "loader.js").read_text()
    )  # APK 打包目录 = dist/，入口 loader.js
    v = re.search(r'\bVERSION\s*=\s*"([^"]+)"', out).group(1)
    # 口令不打出来；只说填没填
    rpt = "上报=已填" if report_values(os.environ) else "上报=占位"
    print(v, build, hashlib.sha256(out.encode()).hexdigest(), rpt)


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else here / "dist")
