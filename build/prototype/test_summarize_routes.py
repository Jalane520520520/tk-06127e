"""行为：手机日志 → 两条路各自的结果表（发成几次、每步中位毫秒、哪一步为什么没发、跟 0.30 的 225ms 比）。"""

import summarize_routes as sr

LOG = """\
12:00:01 block blocked=true why=微信窗口节点数=1
12:00:05 trial route=image n=1 sent=1 fail=- shot=40 find_sticker_open=28 find_btn=30 tap_btn=5 panel=342 tap_sticker=4
12:00:10 trial route=image n=2 sent=1 fail=- shot=44 find_sticker_open=30 find_btn=34 tap_btn=5 panel=340 tap_sticker=6
12:00:15 trial route=image n=3 sent=0 fail=panel_800ms内截图里没认出车牌表情 shot=46 find_sticker_open=29 find_btn=32 tap_btn=5 panel=800
12:01:05 trial route=fixed n=1 sent=1 fail=- plan=0 tap_btn=5 panel=300 tap_sticker=5
"""

r = sr.summarize(LOG)
assert r["image"]["sent"] == 2 and r["image"]["tries"] == 3
assert r["image"]["median"]["shot"] == 44
assert r["image"]["median"]["tap_sticker"] == 5
# 发成的那几次，从点圆到点下表情的总时间中位（不算没发成的）
assert r["image"]["median_total"] == 454, r["image"]["median_total"]
assert r["image"]["first_fail"] == "第3次 panel_800ms内截图里没认出车牌表情"
assert r["fixed"]["first_fail"] == "-"
assert r["fixed"]["median_total"] == 310
assert sr.block_line(LOG) == "block blocked=true why=微信窗口节点数=1"

table = sr.table(r)
assert "| image | 2/3 | 454 | +229 |" in table, table
assert "| fixed | 1/1 | 310 | +85 |" in table, table
print("PASS test_summarize_routes")
