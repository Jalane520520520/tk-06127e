# Phone environment

The phone's facts that decide whether 一步点 can work there: Android and WeChat versions, accessibility, the helper service, touch exploration, and whether WeChat's screen is readable. The app writes them to its log and reports them to our log server.

## Sub-features

- `env-info`: `info` answers with 5 lines: (1) `版本 … 脚本=… 来源=…`; (2) `机型 … Android N(sdkN) 微信=…`; (3) `圆=开/停 无障碍=连着/断开 微信屏=可读/空白/没看到微信/没读过 触摸浏览=开/关 辅助=已开/没开`; (4) calibration, current window and screenshot permission; (5) screen size and circle position.
- `env-log`: at each start, `启动 v<ver> 脚本=<build>` and `环境 机型=… 系统=… 微信=… 字体倍数=… 语言=… 屏=… 辅助服务=已开/没开`. Both are sent to the log server within 3 s.
- `env-adb`: the same facts over USB, when a cable is attached.

## How to get to it (user POV)

- A driver sees the version under the circle's settings card (`v<version> …`, e.g. `v0.34`). Developers read `info` and the log.

## Driving it with verify.sh

Preconditions:

- `verify.sh doctor` passes, or `YB_SERIAL` is set with the phone on USB.

Steps:

- **Remote.** Run `verify.sh doctor`. `<run>_info.txt` names the model, the Android version with its sdk number, the WeChat version, `无障碍=连着/断开`, `触摸浏览=开/关` and `辅助=已开/…`.
- **ADB.** Run `YB_SERIAL=<serial> verify.sh doctor`. It prints the `com.yibudian.app` and `com.tencent.mm` versionName lines and the last 5 log lines.

## Gotchas

- `adb devices` being empty is not proof that the phone is unplugged from somewhere. Check `system_profiler SPUSBHostDataType`: if no device is listed at all, the cable isn't reaching this Mac.
- A charge-only cable or USB mode shows nothing to ADB. The phone needs file-transfer mode and USB debugging allowed.
