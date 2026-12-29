# Coding standards

The review rules for this repo: judgement calls only. Tests on the fake phone,
95% line coverage of `main.js`, lint (`build/lint.js`, ruff), formatting
(prettier, ruff format) and the release checks (`build/check_release.py`:
version, BUILD stamp, dist rebuilt) are already enforced by `make -C build check`
and CI (`.github/workflows/checks.yml`), and a PR's `## Evidence` having a
picture or a ``` output block by `.github/workflows/pr-evidence.yml`; leave
those to the tools.

Apply every rule below to each hunk of the diff.

## What 一步点 is

An AutoX.js script (`build/main.js`) packed in an APK. A floating circle; one
tap sends the driver's saved sticker (his car plate) in the WeChat/WeCom group
where an order picture just appeared. The phone downloads the script from our
server (`build/loader.js`), so a script change reaches every client phone.

## Client rules (from the client, never change them)

1. Never send by itself. One tap of the circle = one sticker, nothing more
   (「别自动抢啊，我们不让乱抢」).
   One exception (Jalane, 12-28): our own test sends from the terminal
   (`yb.py … send-test`) are allowed, only on a phone in `TEST_PHONES`, only
   into 文件传输助手. Remote `tap`/`swipe` must never land on the circle or
   the sticker panel. When WeChat is unreadable and the panel can't be found,
   remote taps stay allowed (Jalane, 12-28): only test phones have the
   Remote line, and the person at the terminal keeps off the panel.
2. The tap must not wait: no extra delay between the driver's tap and the
   sticker (「点一下子下不能有延迟」). Any new wait on the tap path is a
   finding; say the measured or expected milliseconds in the PR.
3. Never send the wrong sticker. If the panel shows something other than the
   driver's saved stickers, do not tap.
4. Normal phone use comes first: no change may turn on touch exploration or
   any other system mode that changes how the phone responds to the finger
   (boss rejected that route on 12-22).

## Script

1. Words the driver reads (the circle labels, dialogs) are short, plain
   Chinese, and say what to do next.
2. A WeChat layout guess (a position, an offset, a node id) lives in one place
   and says which WeChat version it was measured on.
3. Everything slow (reading WeChat's screen, file writes, uploads) stays off
   the tap path; do it before the tap or after it.
4. A comment says why, not what. Names say what the thing is.
5. State lives once; derive the rest. Saved values go through `store`.
6. Keep the report token and device ids out of logs that leave the phone.

## Versions and release

1. Every script change bumps `VERSION` in `build/main.js`, adds its row on top
   of `build/版本.md`, and rebuilds `build/dist` with `make_dist.py`.
2. Nothing is published to the server or sent to the client from a PR. A PR
   says what was proven on the fake phone and what still needs the real 9X.
3. A claim that it sends on a phone needs a real sticker send on that phone
   (文件传输助手 only), with the log line or screenshot.

## Tests and commits

1. A test is named for the behaviour and drives the script through the fake
   phone (`build/fake_phone.js`), not its internals. Build and fix test-first
   with Matt's `tdd` skill.
2. A commit does one thing and says why.
3. A PR's evidence proves this PR's own change: a screenshot of the real app,
   or the output of a test that fails without the change and passes with it.
   Test names in prose, a bare "all passed", or output that would look the
   same without the change are no evidence; say what is missing (Jalane,
   12-28).
