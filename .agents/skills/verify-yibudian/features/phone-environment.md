# Phone environment

The phone's facts that decide whether 一步点 can work there: Android and WeChat versions, accessibility, the helper service, touch exploration, and whether WeChat's screen is readable. The app writes them to its log and reports them to our log server.

## Sub-features

- `env-info`: one line each for version, model and Android, WeChat, and circle, accessibility, WeChat-readable, touch exploration and helper state.
- `env-log`: the `启动 v…` and `环境 机型=…` lines at each start.
- `env-adb`: the same facts over USB, when a cable is attached.

## How to get to it (user POV)

- A driver sees the version under the circle's settings card (`v0.33 …`). Developers read `info` and the log.

## Driving it with verify.sh

Preconditions:

- `verify.sh doctor` passes, or `YB_SERIAL` is set with the phone on USB.

Steps:

- **Remote.** Run `verify.sh doctor`. `<run>_info.txt` names the model, the Android version with its sdk number, the WeChat version, `无障碍=连着/断开`, `触摸浏览=开/关` and `辅助=已开/…`.
- **ADB.** Run `YB_SERIAL=<serial> verify.sh doctor`. It prints the `com.yibudian.app` and `com.tencent.mm` versionName lines and the last 5 log lines.

## Gotchas

- `adb devices` being empty is not proof that the phone is unplugged from somewhere. Check `system_profiler SPUSBHostDataType`: if no device is listed at all, the cable isn't reaching this Mac.
- A charge-only cable or USB mode shows nothing to ADB. The phone needs file-transfer mode and USB debugging allowed.
