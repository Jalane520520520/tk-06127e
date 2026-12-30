# 一步点 verification map

This is the maintained source for verifying what a driver sees in 一步点. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- The test phone is the 9X: `8ca8a42dc5fbg2` in the 一步点 APK (`c97b0bc3a0aag2` in AutoX). It's a HUAWEI HLK-AL00 on Android 10 with WeChat 8.0.81, as of 12-29.
- 一步点 runs 0.33 or later on that phone, both of its accessibility services are on, at least 300 MB is free, the circle is on, and WeChat shows the 文件传输助手 chat.
- `YB_ADMIN_TOKEN` and `YB_SERVER` are in the environment. `build/yb.py` exists.
- `verify.sh doctor` prints `OK: worth driving`.

## Driving conventions

- Every command is `.claude/skills/verify-yibudian/verify.sh …` or `python3 build/yb.py <phone> …`.
- Read the screen from a fresh `shot` before any `tap`. WeChat 8.0.81 hides its UI from accessibility, so coordinates come from pictures, not node trees.
- Remote taps never land on the circle or the sticker panel. Sends happen only through `send-test`.

## Proof and skip reporting

- A proof has before and after screenshots, plus the app's log lines for that action.
- If a precondition fails, the journey reports FAIL with the unmet precondition. Never verify a path through a different one.

## Features

- [Send one sticker](./send-sticker.md): one circle tap sends exactly one saved sticker.
- [Remote line](./remote-line.md): see and drive a test phone from a terminal or CI.
- [Phone environment](./phone-environment.md): version, WeChat, accessibility and touch exploration, as the phone reports them.
- [Hot update](./hot-update.md): opening 一步点 pulls the newest script from Gitee.
