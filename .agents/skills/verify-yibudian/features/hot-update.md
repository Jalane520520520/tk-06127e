# Hot update

Each time a driver opens 一步点, it loads the newest `main.js` from Gitee, then the cached copy, then the copy built into the APK, with a 5 s timeout on the Gitee download only. The cache is `/sdcard/Android/data/com.yibudian.app/files/yibudian_cache.js`. A fix reaches phones without a new APK.

## Sub-features

- `update-remote`: open the app with network on, and it runs Gitee's version (`info` shows `来源=<time> [loader] 运行 远程 版本 <X>`: the loader's line, where `远程` means Gitee, `缓存` the cached copy and `内置` the APK copy).
- `update-reload` (0.36+, test phones): `yb.py <phone> reload` downloads Gitee's newest copy and hands over with nobody at the phone. It refuses if the download fails or has no `VERSION`.
- `update-fallback`: with no network, it runs the cached or built-in copy.

## How to get to it (user POV)

- Close 一步点 and open it again.

## Driving it with verify.sh

Preconditions:

- Know what Gitee serves now: `curl -s "https://raw.giteeusercontent.com/Jalane/yibudian-script/raw/master/main.js?t=$(date +%s)" | grep -m2 -E '^let (VERSION|BUILD)'`.

Steps:

- **Match.** After the phone reopens 一步点, run `verify.sh doctor`. The `版本` and `脚本=` values in `<run>_info.txt` equal Gitee's `VERSION` and `BUILD`.

## Gotchas

- On test phones with 0.36+, use `reload` instead of reopening the app. Before 0.36, reopening was a person's (or ADB's) step.
- Gitee's CDN takes about 40 s after a push. Pushing to Gitee changes client phones too, so only push with Jalane's yes.
