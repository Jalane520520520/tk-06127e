#!/usr/bin/env python3
"""检查 main.js：顶层 let 常量必须在第一次被调用之前赋值。
来由（11-21 9X 实测）：diagEnv() 在启动处（第 108 行）就被调用，而 HELPER_CLS 在它后面才赋值；
AutoX 的 Rhino 不报 TDZ 错，给 undefined → "/undefined" → 辅助服务永远判成「没开」。
用法：python3 test_init_order.py [main.js]    退出码 0 = 过
"""

import re, sys, os

path = (
    sys.argv[1]
    if len(sys.argv) > 1
    else os.path.join(os.path.dirname(os.path.abspath(__file__)), "main.js")
)
src = open(path, encoding="utf-8").read()
lines = src.split("\n")


def first_line(pattern):
    for i, l in enumerate(lines, 1):
        if re.search(pattern, l):
            return i
    return None


# 启动处第一次调用 diagEnv() 的行（不是 function 定义那一行）
call = first_line(r"^diagEnv\(\);")
bad = []
assert call, "找不到启动处的 diagEnv() 调用"
# diagEnv → helperOn/accList 用到的顶层 let 常量
for name in ["HELPER_CLS", "MM", "BUILD", "VERSION"]:
    decl = first_line(r"^let\s+" + name + r"\b")
    if decl is None or decl > call:
        bad.append(f"{name} 在第 {decl} 行才赋值，但第 {call} 行 diagEnv() 就要用它")
if bad:
    print("FAIL")
    print("\n".join(bad))
    sys.exit(1)
print(f"PASS  diagEnv() 在第 {call} 行调用，HELPER_CLS/MM 都已先赋值")
