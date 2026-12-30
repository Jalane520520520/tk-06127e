---
name: verify-yibudian
description: Drive 一步点 (the floating circle that sends a driver's saved sticker in WeChat) on a real Android test phone with real WeChat, and capture proof. Use before claiming any 一步点 change works, for PR evidence, or when a phone "sends nothing". Works from this Mac or a GitHub machine through the Remote line; ADB is a local fallback.
---

# Verify 一步点 on a real phone

一步点 is an AutoX.js script in an APK (`com.yibudian.app`). Its user surface is a floating circle over WeChat (`com.tencent.mm`): one tap sends one saved sticker. No emulator or fake phone counts as proof. WeChat does not run there, and WeChat 8.0.81 is where the client's phones break.

The harness is `verify.sh` in this folder. It drives the phone through the **Remote line**: the phone polls our log server, and `build/yb.py` queues commands there. That way an agent on a GitHub machine drives the same phone as one on this Mac. `build/yb.py` lands with PR 13. Until that merges, run from a checkout that has it.

## Launch

There is nothing to start on the Mac or CI side. On the phone side:

1. The test phone is listed in `TEST_PHONES` in `build/main.js`. The phone ID is random and saved in the storage of whichever app runs the script, so one phone can have two IDs. The 9X is `8ca8a42dc5fbg2` inside the 一步点 APK, which is `verify.sh`'s default, and `c97b0bc3a0aag2` inside AutoX.
2. 一步点 is running 0.33 or later. Every open pulls the newest script from Gitee (`build/热更新说明.md`). Reopening the app (launcher icon or `adb shell monkey -p com.yibudian.app -c android.intent.category.LAUNCHER 1`) replaces a running copy (`新版本启动，旧的退出`). Never force-stop it.
3. Both of 一步点's accessibility services are on: `com.yibudian.app/com.stardust.autojs.core.accessibility.AccessibilityService` and its helper `…/com.google.android.accessibility.selecttospeak.SelectToSpeakService` (一步点辅助). Tapping the circle while WeChat is unreadable opens accessibility settings, and a person there can switch services off. Check `info` again after anyone has touched the phone.
4. Storage is not full: at least 300 MB free (`adb shell df -h /data`). At 0 bytes, Huawei's 「Storage almost full」 pop-up takes focus over WeChat and the app can get killed. On the 9X, Baidu Netdisk downloading in the background filled 1.4 GB in minutes on 12-29.
5. The server has a state file for this ID. It records polls only after `verify.sh on` has run once, so before that, `state` shows `没问过` even while the phone polls.
6. The circle is on (`开始`), and WeChat is open on the **文件传输助手** chat.

Ready means `verify.sh doctor` prints `OK: worth driving`. A phone that is off, asleep with the app killed, or still on 0.32 never polls. Only a person holding the phone can fix that: say so and stop. Never work around it.

```bash
set -a; . ~/project/Galaxy/.env; set +a      # local: YB_ADMIN_TOKEN, YB_SERVER (never print them)
.claude/skills/verify-yibudian/verify.sh doctor
```

On GitHub, `YB_ADMIN_TOKEN` and `YB_SERVER` come from repo secrets. Only Jalane adds those.

## What still needs a person (or ADB): one-time setup only

- Install the 一步点 APK. Open it once with network on, so it loads 0.36+ from Gitee: the first version with Remote `reload`.
- 允许 (allow screen capture) once after an install. On the 9X it stayed allowed across restarts.
- Both accessibility services on, the phone powered and online, storage free (no background downloads).

After that, new versions need nobody: push to Gitee, then `python3 build/yb.py <phone> reload`. The phone downloads from the fixed Gitee URL, replies, and hands over (`新版本启动，旧的退出`). `info` then shows the new `版本`, with `来源=无loader(直接运行)`. Proven 12-29 15:23: 0.36 → 0.37 with no ADB (`evidence/verify-skill/reload1.txt`). A whole send (doctor, open WeChat, back, shots, send-test, logs) also ran with no ADB (`remote2_*`).

## Doctor

`verify.sh doctor` is read-only. It checks:

- The phone asked the server within the last 60 s (`yb.py <phone> state`).
- `info`: the version and build, WeChat's version, `圆=开/停`, `无障碍=连着`, whether WeChat is readable, and the circle's position. It saves the result to `$YB_EVIDENCE/<run>_info.txt`.
- With `YB_SERIAL` set and the phone on USB, it also reads the installed APK, the WeChat version and the log tail over ADB.

Run it first, and again whenever anything looks off.

## Drive

| Action | Command | What you see |
|---|---|---|
| One test send | `verify.sh send` | Screenshot before, `yb.py send-test`, screenshot after, last 40 log lines. Passes only if the app logged `出现 …`, meaning WeChat showed our new message. |
| Screenshot | `verify.sh shot <name>` | PNG in `$YB_EVIDENCE` (a JPG when neither `sips` nor ImageMagick is installed; the printed path is the real file), from the Remote line (half size, 540x1170), or from ADB when `YB_SERIAL` is set and attached. Works over the Remote line from 0.35. On 0.33/0.34 a Remote `shot` killed the Remote line, because the APK has no OpenCV. |
| Load a new version | `python3 build/yb.py <phone> reload` | 0.36+. Run it after every Gitee push, before driving, then check `info` for the new `版本`. |
| Open WeChat / go back | `python3 build/yb.py <phone> open-wechat`, `… back` | Remote only, from 0.35. `back` also closes 一步点's own dialogs (「还差一步」). |
| Wake the line | `verify.sh on` | The phone polls every 2 s, not every 30 s. `cleanup` turns it off again. |
| Raw commands | `python3 build/yb.py <phone> info / logs 80 / tap x y / swipe …` | Run from a scratch directory, because `shot` writes a JPG into the current directory. |

Rules from `CODING_STANDARDS.md`, client rule 1:

- Test sends go only to 文件传输助手, and only on a phone in `TEST_PHONES`. `send-test` refuses anywhere else.
- A remote `tap` or `swipe` never lands on the circle or the sticker panel. Use `tap` only to navigate WeChat, such as opening 文件传输助手 from the chat list, and read the coordinates from a fresh `shot`.
- Never send over ADB (`input tap` on the circle). Never send into a real group.

## Evidence

- Everything goes to `$YB_EVIDENCE`, default `/tmp/evidence`, the folder the agent workflows attach to the PR. Each file is prefixed with the run id: `<run>_before.png`, `<run>_after.png`, `<run>_send.txt`, `<run>_log.txt` and `<run>_info.txt`.
- A proof shows the action and the result: the before and after screenshots of the 文件传输助手 chat, plus the app's own log lines for that tap (`已注入_未验证发送`, then `出现` or `没看到出现` / `发送失败`).
- The side effect is the new sticker in the chat. The `出现` line is the app reading it back from WeChat.
- A failed send is still evidence. Report it as a failure with the files. Never call a fake-phone test, CI `make check` output or a test name a proof that it works on a phone.
- Say which phone, its WeChat version and its Android version. The 9X runs Android 10, and a pass there says nothing about Android 11+ phones.

## Cleanup

`verify.sh cleanup` switches the Remote line off, but only if this run switched it on (`verify.sh on`). It never deletes `$YB_EVIDENCE`. It never stops 一步点 or WeChat on the phone, never changes accessibility settings and never uninstalls anything.

## Isolation

There is one test phone and one WeChat. Never drive it from two runs at once. If `state` shows commands already queued, or a `send-test` answers `正在发上一张`, another run is driving it: wait or stop.

## Feature map

See `features/README.md`. A change that alters a feature's steps or log strings updates that feature file in the same PR. Where the `pstack` plugin is installed, `/pstack:maintain-verification-skill` does this pass; it is not in this repo.
