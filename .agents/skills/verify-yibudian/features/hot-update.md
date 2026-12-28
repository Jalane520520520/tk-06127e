# Hot update

Each time a driver opens 一步点, it loads the newest `main.js` from Gitee, then the cached copy, then the copy built into the APK, with a 5 s timeout. A fix reaches phones without a new APK.

## Sub-features

- `update-remote`: open the app with network on, and it runs Gitee's version (`来源=远程`).
- `update-fallback`: with no network, it runs the cached or built-in copy.

## How to get to it (user POV)

- Close 一步点 and open it again.

## Driving it with verify.sh

Preconditions:

- Know what Gitee serves now: `curl -s "https://raw.giteeusercontent.com/Jalane/yibudian-script/raw/master/main.js?t=$(date +%s)" | grep -m2 -E '^let (VERSION|BUILD)'`.

Steps:

- **Match.** After the phone reopens 一步点, run `verify.sh doctor`. The `版本` and `脚本=` values in `<run>_info.txt` equal Gitee's `VERSION` and `BUILD`.

## Gotchas

- Reopening the app on the phone is a person's step. The Remote line can't restart the app it runs in.
- Gitee's CDN takes about 40 s after a push. Pushing to Gitee changes client phones too, so only push with Jalane's yes.
