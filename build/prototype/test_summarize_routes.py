"""行为：手机日志 → 两条路各自的结果表（点了几下、发成几次、每步中位毫秒、每次没发成是哪一步为什么、跟 0.30 的 225ms 比）。"""

import summarize_routes as sr

LOG = """\
12:00:01 block blocked=true why=微信窗口节点数=1
12:00:05 trial route=image n=1 sent=1 fail=- find_btn=70 tap_btn=5 panel=370 tap_sticker=4
12:00:10 trial route=image n=2 sent=1 fail=- find_btn=78 tap_btn=5 panel=370 tap_sticker=6
12:00:15 trial route=image n=3 sent=0 fail=panel_800ms内截图里没认出车牌表情 find_btn=75 tap_btn=5 panel=800
12:00:20 trial route=image n=4 sent=0 fail=find_btn_截图里没认出表情按钮 find_btn=90
12:00:25 trial route=image n=5 sent=0 fail=panel_800ms内截图里没认出车牌表情 find_btn=75 tap_btn=5 panel=800
12:01:05 trial route=fixed n=1 sent=1 fail=- plan=0 tap_btn=5 panel=300 tap_sticker=5
"""

r = sr.summarize(LOG)
assert r["image"]["sent"] == 2 and r["image"]["tries"] == 5
assert r["image"]["median"]["tap_sticker"] == 5
# 每步中位算所有记了这一步的次数（没发成的也算，看得出卡在哪一步多慢）
assert r["image"]["median"]["find_btn"] == 75
# 发成的那几次，从点圆到点下表情的总时间中位（不算没发成的）
assert r["image"]["median_total"] == 454, r["image"]["median_total"]
# 每一种没发成都列出来，带第几次；不只第一次
assert r["image"]["fails"] == {
    "panel_800ms内截图里没认出车牌表情": [3, 5],
    "find_btn_截图里没认出表情按钮": [4],
}, r["image"]["fails"]
assert r["fixed"]["fails"] == {}
assert r["fixed"]["median_total"] == 310
assert sr.block_line(LOG) == "block blocked=true why=微信窗口节点数=1"

# 电脑点了几下才是分母：点了没留下 trial 行（忙、没准备好、脚本死了）的要看得出来
table = sr.table(r, {"image": 6, "fixed": 1})
assert "| image | 2/6（1 下没记录） | 454 | +229 |" in table, table
assert "| fixed | 1/1 | 310 | +85 |" in table, table
assert "panel_800ms内截图里没认出车牌表情（第3、5次）" in table, table
assert "find_btn_截图里没认出表情按钮（第4次）" in table, table
# 一条路一行都没写（脚本一启动就死了），表里也得有它
dead = sr.table({}, {"image": 10})
assert "| image | 0/10（10 下没记录） | - | - | - |" in dead, dead
print("PASS test_summarize_routes")
