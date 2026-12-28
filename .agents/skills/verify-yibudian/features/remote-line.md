# Remote line

A developer, or an agent on a GitHub machine, sees and drives a test phone without USB. The phone asks our log server for commands: every 2 s while the line is on, and every 30 s while it is off. It then runs them and posts the result back.

## Sub-features

- `line-state`: whether the line is on, how many commands are queued, and when the phone last asked.
- `line-info`: version, phone, WeChat, circle, accessibility and screen state in one call.
- `line-shot`: a screenshot (JPG, half size).
- `line-logs`: the tail of `/sdcard/Download/yibudian.log`.
- `line-tap`: a tap or swipe to navigate WeChat, never on the circle or the panel.
- `line-send-test`: one test send, only inside 文件传输助手.

## How to get to it (user POV)

- From a terminal: `python3 build/yb.py <phone> on|off|state|info|shot|logs [n]|tap x y|swipe x1 y1 x2 y2 [ms]|send-test`.

## Driving it with verify.sh

Preconditions:

- The phone is in `TEST_PHONES` and runs 0.33 or later. `YB_ADMIN_TOKEN` is set.

Steps:

- **Live.** Run `python3 build/yb.py c97b0bc3a0aag2 state`. It prints `手机上次来问：N 秒前` with N ≤ 60. `没问过` means the phone never ran 0.33.
- **Info.** Run `verify.sh doctor`. `<run>_info.txt` has `版本 0.33` or later and `来源=远程`.
- **Shot.** Run `verify.sh shot check`. `<run>_check.png` shows the phone's current screen.

## Gotchas

- When the line is off, the first command can wait up to 30 s. Run `verify.sh on` first for a fast session.
- A command the phone doesn't fetch within a minute is dropped (`手机一分钟内没来取，命令作废`).
- `state` showing `没问过` with commands queued means the phone isn't running 0.33. On 12-28 the 9X had last reported on 12-22, on 0.32.
- Only phones in `TEST_PHONES` run the line. Client phones never have it.
