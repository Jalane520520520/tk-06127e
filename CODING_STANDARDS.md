# Coding standards

The review rules for this repo: judgement calls only. Tests on the fake phone,
95% line coverage of `main.js`, lint (`build/lint.js`, ruff), formatting
(prettier, ruff format) and the release checks (`build/check_release.py`:
version, BUILD stamp, dist rebuilt) are already enforced by `make -C build check`
and CI (`.github/workflows/checks.yml`); leave those to the tools.

Apply every rule below to each hunk of the diff. Use the words in
`GLOSSARY.md` (**Circle**, **Plate sticker**, **Sticker button**,
**Sticker panel**, **Setup**, **Saved position**, **Log**, **Remote line**).

## What 一步点 is

An AutoX.js script (`build/main.js`) packed in an APK. One tap of the **Circle**
sends the driver's **Plate sticker** in the WeChat/WeCom group where an order
picture just appeared. The phone downloads the script from our server
(`build/loader.js`), so a script change reaches every client phone.

## Client rules (from the client, never change them)

1. Never send by itself. One tap of the **Circle** = one sticker, nothing more
   (「别自动抢啊，我们不让乱抢」).
2. The tap must not wait (「点一下子下不能有延迟」). The tap path may not be
   slower than 0.30's measured median on the client's phone: 225 ms when the
   **Sticker button** is known (`evidence/client_030_1212`). Any new wait on
   the tap path is a finding; say the measured or expected milliseconds.
3. Never send the wrong sticker. Tap only at **Saved positions** that **Setup**
   found; when **Setup** has not found them, the **Circle** does nothing and the
   **Log** says why.
4. Normal phone use comes first: no change may turn on touch exploration or
   any other system mode that changes how the phone responds to the finger
   (boss rejected that route on 12-22).
5. The client installs nothing but 一步点: no helper apps, no developer mode.

## WeChat

1. Never defeat WeChat's own restrictions: no faked package name, signature or
   accessibility whitelist, no patched WeChat. They break WeChat's terms and
   put the driver's account at risk (WeChat's automation crackdown, 12-03).
2. Do not depend on reading WeChat's screen (accessibility nodes): since 8.0.81
   WeChat can blank it per account from its server. Positions come from
   screenshots in **Setup**.
3. A WeChat layout guess (a search area, an offset, a match threshold) lives in
   one place and says which WeChat version and phone it was measured on.

## Script

1. Words the driver reads (the **Circle** labels, dialogs) are short, plain
   Chinese, and say what to do next.
2. Everything slow (screenshots, image matching, file writes, uploads) stays
   off the tap path; do it before the tap or after it. **Setup** runs only on a
   change (screen size or split screen, rotation, font or display size, WeChat
   update, new phone, app start) or after a post-tap check fails, never on a
   timer.
3. A comment says why, not what. Names say what the thing is.
4. State lives once; derive the rest. Saved values go through `store`.
5. Size: a file stays under 500 lines and a function under 50 lines. Existing
   code over the limit may not grow; new code meets it.

## Logs

1. Every tap, **Setup** and failure is logged with the step that ran and its
   time in ms, so a bug on a client's phone is visible without that phone.
2. Logging costs the tap path no more than 5 ms; uploads happen off it.
3. A failure **Log** names the step that failed and why (no screenshot, button
   not found with its match score, panel did not open, sticker did not post).
   A screenshot goes with it: the **Sticker panel** area first, the full screen
   only when that is not enough.
4. A phone is identified by an ID that survives reinstall. The report token
   never appears in a **Log**.

## Remote line

1. Off by default; switched on for one phone at a time from our server.
2. A fixed list of commands (info, screenshot, logs, tap, swipe, test send);
   never runs code sent over the line.
3. The **Circle** shows a mark while the **Remote line** is connected.

## Borrowed code

1. Borrow methods, not code, from GPL projects (Smart-AutoClicker is GPL-3.0);
   a comment names what was borrowed and from where.
2. Prefer what AutoX already ships (screen capture, `images.findImage`,
   gesture taps) over new code.

## Versions and release

1. Every script change bumps `VERSION` in `build/main.js`, adds its row on top
   of `build/版本.md`, and rebuilds `build/dist` with `make_dist.py`.
2. Nothing is published to the server or sent to the client from a PR. A PR
   says what was proven on the fake phone and what still needs a real phone.
3. A claim that it sends on a phone needs a real sticker send on that phone
   (文件传输助手 only), with the **Log** line or screenshot. Delivery needs that
   on all four phones: our 9X and the client's three.

## Tests and commits

1. A test is named for the behaviour and drives the script through the fake
   phone (`build/fake_phone.js`), not its internals. Image matching is tested
   with fixed screenshots in and the expected position out. Build and fix
   test-first with Matt's `tdd` skill.
2. A commit does one thing and says why.
