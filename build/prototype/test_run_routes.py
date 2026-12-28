"""行为：电脑这边按手机 ready 行里写的圆位置点圆中心，圆在 circle.js 改了这边跟着变。"""

import run_routes

LOG = """\
12:00:00 ready route=image circle={"x":40,"y":700,"size":150}
12:01:00 ready route=fixed circle={"x":60,"y":900,"size":100}
"""

assert run_routes.circle_center(LOG, "image") == (115, 775)
assert run_routes.circle_center(LOG, "fixed") == (110, 950)
print("PASS test_run_routes")
