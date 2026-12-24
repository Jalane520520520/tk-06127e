"""把 main.js 和 panel_geometry.js 合成一个文件 dist/main.js（热更新只推一个文件；loader 用 execScript 跑代码时 require 相对路径不可用）。
并给它盖章：BUILD = 把 `let BUILD = "";` 那行清空后整份内容的 sha256 前 8 位。盖章后启动日志、上报都带它，
手机上看一行日志就知道跑的是哪份（11-21 根问题：分不清手机上跑的是哪份脚本）。
    python3 make_dist.py   -> 打印 dist/main.js 的版本、BUILD 和 sha256
"""

import hashlib, re
from pathlib import Path

here = Path(__file__).parent
BLANK = 'let BUILD = "";'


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
    main()
