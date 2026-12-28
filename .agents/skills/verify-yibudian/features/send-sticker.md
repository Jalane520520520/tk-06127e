# Send one sticker

A driver taps the floating circle in a WeChat chat, and exactly one of their saved stickers appears in that chat. Nothing sends on its own (client rule 1, 「别自动抢啊」), and the tap never waits on slow work (client rule 2).

## Sub-features

- `send-one`: one tap gives one sticker, shown in the chat.
- `send-refuse-outside`: a tap outside the circle sends nothing (`圆外不发`).
- `send-wechat-unreadable`: when WeChat hides its screen, the circle sends nothing and says why (`微信读不到_…`).
- `send-queue`: a second tap during a send waits its turn (`排队_上一张做完就发`).

## How to get to it (user POV)

- Open WeChat, open a chat, and tap the circle.

## Driving it with verify.sh

Preconditions:

- `verify.sh doctor` passes. `info` shows `圆=开` and `无障碍=连着`.
- WeChat shows the 文件传输助手 chat. If not, use `shot`, read where 文件传输助手 is in the chat list, `yb.py <phone> tap x y`, then `shot` again.

Steps:

- **Send.** Run `verify.sh send`. `<run>_send.txt` starts with `已注入_未验证发送` and contains `出现 起点…`. `<run>_after.png` shows one more sticker than `<run>_before.png`.
- **WeChat unreadable.** If `info` says WeChat is unreadable, `send` must FAIL with the app's reason line. That is the client's bug on 8.0.81: report it, don't retry it away.

## Gotchas

- `已注入_未验证发送` alone means our tap was injected, not that anything was sent. Only `出现` means WeChat showed the message.
- The first `shot` in each app run pops up 允许截图 on the phone. Someone must tap 允许 once, or the shot times out after 90 s.
- The 9X is Android 10. Phones on Android 11+ with WeChat 8.0.81 behave differently, so a pass here is not a pass for the client's phones.
- With touch exploration on, injected taps turn into hovers (the 9X measured 0 out of 3 on 12-22). `info` shows `触摸浏览=开/关`.
