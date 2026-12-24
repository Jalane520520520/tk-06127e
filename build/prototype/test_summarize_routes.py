"""行为：手机日志 → 两条路各自的结果表（发成几次、每步中位毫秒、哪一步为什么没发、跟 0.30 的 225ms 比）。"""

import summarize_routes as sr

LOG = """\
12:00:01 block blocked=true why=微信窗口节点数=1
trial route=image n=1 sent=1 fail=- shot=40 find_btn=30 tap_btn=5 panel=300 shot2=42 find_sticker=28 tap_sticker=4
trial route=image n=2 sent=1 fail=- shot=44 find_btn=34 tap_btn=5 panel=300 shot2=40 find_sticker=30 tap_sticker=6
trial route=image n=3 sent=0 fail=find_sticker_没找到 shot=46 find_btn=32 tap_btn=5 panel=300 shot2=41 find_sticker=29
trial route=fixed n=1 sent=1 fail=- tap_btn=5 panel=300 tap_sticker=5
"""

r = sr.summarize(LOG)
assert r["image"]["sent"] == 2 and r["image"]["tries"] == 3
assert r["image"]["median"]["shot"] == 44
assert r["image"]["median"]["tap_sticker"] == 5
# 发成的那几次，从点圆到点下表情的总时间中位（不算没发成的）
assert r["image"]["median_total"] == 454, r["image"]["median_total"]
assert r["image"]["first_fail"] == "第3次 find_sticker_没找到"
assert r["fixed"]["first_fail"] == "-"
assert r["fixed"]["median_total"] == 310
assert sr.block_line(LOG) == "block blocked=true why=微信窗口节点数=1"

table = sr.table(r)
assert "| image | 2/3 | 454 | +229 |" in table, table
assert "| fixed | 1/1 | 310 | +85 |" in table, table
print("PASS test_summarize_routes")
