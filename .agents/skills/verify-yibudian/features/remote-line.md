# Remote line

A developer, or an agent on a GitHub machine, sees and drives a test phone without USB. The phone asks our log server for commands: every 2 s while the line is on, and every 30 s while it is off. It then runs them and posts the result back.

## Sub-features

- `line-state`: whether the line is on, how many commands are queued, and when the phone last asked.
- `line-info`: version, phone, WeChat, circle, accessibility and screen state in one call.
- `line-shot`: a screenshot (JPG, half size).
- `line-logs`: the tail of `/sdcard/Download/yibudian.log`.
- `line-tap`: a tap or swipe to navigate WeChat, never on the circle or the panel.
- `line-send-test`: one test send, only inside 文件传输助手.
- `line-open-wechat` / `line-back` (0.35+): open WeChat, or press Back, which also closes 一步点's dialogs.
- `line-reload` (0.36+): load Gitee's newest version, with nobody at the phone.

## How to get to it (user POV)

- From a terminal: `python3 build/yb.py <phone> on|off|state|info|shot|logs [n]|tap x y|swipe x1 y1 x2 y2 [ms]|send-test|open-wechat|back|reload`.

## Driving it with verify.sh

Preconditions:

- The phone is in `TEST_PHONES` and runs 0.33 or later. `YB_ADMIN_TOKEN` is set.

Steps:

- **Live.** Run `python3 build/yb.py 8ca8a42dc5fbg2 state`. It prints `手机上次来问：N 秒前` with N ≤ 60. For `没问过`, see the gotchas.
- **Info.** Run `verify.sh doctor`. `<run>_info.txt` has `版本 0.33` or later, and a `来源=` field carrying the loader line `运行 远程 版本 …`.
- **Shot.** Run `verify.sh shot check`. `<run>_check.png` shows the phone's current screen.

## Gotchas

- When the line is off, the first command can wait up to 30 s. Run `verify.sh on` first for a fast session.
- The server hands a command out only within 60 s of queueing it. `yb.py` stops waiting after 20 s (`等了 20 秒没结果`), 30 s for `send-test` and 90 s for `shot`. Only `shot` can live long enough to print `手机一分钟内没来取，命令作废`.
- `state` showing `没问过` has three causes, each seen on the 9X:
  - The phone isn't running 0.33. On 12-28 it had last reported on 12-22, on 0.32.
  - The phone runs under an ID that isn't in `TEST_PHONES`. Inside the APK the 9X had a new ID, `8ca8a42dc5fbg2`, added in Gitee 0.34 (12-29) and on PR 13 as `bbd8153`.
  - The server has no state file for the ID yet: run `verify.sh on` once.
- On 0.33/0.34 the first `shot` killed the Remote line: the APK has no OpenCV, and `images.scale` threw `UnsatisfiedLinkError` (logcat 12-29). 0.35 scales with Android's Bitmap, and Remote shots work.
- On 0.33/0.34 each start logged `远程 出错 TypeError: … "color"` and lost the first poll's commands. 0.35 doesn't poll until the circle exists.
- Only phones in `TEST_PHONES` run the line. Client phones never have it.
