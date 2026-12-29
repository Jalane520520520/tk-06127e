# Send one sticker

A driver taps the floating circle in a WeChat chat, and exactly one of their saved stickers appears in that chat. Nothing sends on its own (client rule 1, 「别自动抢啊」), and the tap never waits on slow work (client rule 2).

## Sub-features

- `send-one`: one tap gives one sticker, shown in the chat.
- `send-refuse-outside`: a tap outside the circle sends nothing (`圆外不发`).
- `send-wechat-unreadable`: when WeChat's screen has been unreadable for about 1.5 s, a tap sends nothing, logs `微信读不到_点圆去无障碍设置` and opens accessibility settings (or the 「还差一步」 dialog when the helper is already on).
- `send-acc-off`: with accessibility off, a tap logs `权限被关_提示 无障碍没开，0张发出`.
- `send-queue`: a second tap during a send waits its turn (`排队_上一张做完就发`). If it waits more than 1 s, it is dropped (`等太久没发`).
- `send-after`: after `出现`, the app may log `发送失败 … 出现红色重发`, `还在转圈` or `转完`. With nothing seen within 5 s, it logs `没看到出现`.

## How to get to it (user POV)

- Open WeChat, open a chat, and tap the circle.

## Driving it with verify.sh

Preconditions:

- `verify.sh doctor` passes. `info` shows `圆=开` and `无障碍=连着`.
- WeChat shows the 文件传输助手 chat. If not, use `shot`, read where 文件传输助手 is in the chat list, `yb.py <phone> tap x y`, then `shot` again.

Steps:

- **Send.** Run `verify.sh send`. `<run>_send.txt` starts with `已注入_未验证发送` and contains `出现 起点…`. `<run>_after.png` shows one more sticker than `<run>_before.png`.
- **WeChat unreadable.** If `info` says WeChat is unreadable, `send` must FAIL. `send-test` then refuses with `现在不在文件传输助手的聊天里，不发` (its check for 文件传输助手 reads the screen); `send-test` also refuses with `圆是停着的…` and `正在发上一张…`. That is the client's bug on 8.0.81: report it, don't retry it away.

## Gotchas

- 12-29 on the 9X (0.34, WeChat 8.0.81, Android 10, both services on, WeChat restarted): `微信读不到_提示 窗口节点数=1 辅助服务=已开`. `send-test` answered `现在不在文件传输助手的聊天里，不发`, and the screen shows 「还差一步」. That is the client's bug, so expect FAIL here until it's fixed.
- `send-test` decides "inside 文件传输助手" by reading WeChat's screen. When WeChat is unreadable, it refuses even while the chat is visibly open.
- `已注入_未验证发送` alone means our tap was injected, not that anything was sent. Only `出现` means WeChat showed the message.
- The first `shot` in each app run pops up 允许截图 on the phone. Someone must tap 允许 once, or the shot times out after 90 s.
- The 9X is Android 10. Phones on Android 11+ with WeChat 8.0.81 behave differently, so a pass here is not a pass for the client's phones.
- With touch exploration on, injected taps turn into hovers (the 9X measured 0 out of 3 on 12-22). `info` shows `触摸浏览=开/关`.
