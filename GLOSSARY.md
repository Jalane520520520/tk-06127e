# 一步点

一步点 lets a taxi driver grab an order in a WeChat dispatch group with one tap: it sends his **Plate sticker** into the group faster than he could by hand.

## On the phone

**Circle**:
The floating button the driver taps to send his **Plate sticker**.
_Avoid_: 悬浮窗, button, 方块

**Plate sticker**:
The driver's saved car-plate picture, kept as a WeChat custom sticker; posting it in the group claims the order.
_Avoid_: 车牌图, emoji, 表情 (alone)

**Sticker button**:
WeChat's 表情 button in the chat input bar, which opens the **Sticker panel**.
_Avoid_: 表情按钮 (in English text), emoji button

**Sticker panel**:
The panel WeChat shows after the **Sticker button**, holding the driver's saved stickers including the **Plate sticker**.
_Avoid_: 表情面板 (in English text), emoji keyboard

**Setup**:
The app finding the **Sticker button** and the **Plate sticker** on screen by itself and keeping their **Saved positions**; the driver does nothing beyond allowing screen capture once.
_Avoid_: calibration, 标位置, marking

**Saved position**:
Where on the screen the **Sticker button** or the **Plate sticker** was last found by **Setup**; a tap of the **Circle** uses only these.
_Avoid_: cache, cache2, cache3

## Finding and fixing problems

**Log**:
What a phone running 一步点 sends back to our server about each tap, start and failure, tied to one physical phone.
_Avoid_: report, failure report

**Test environment**:
A phone we can drive and watch end to end with real WeChat: our own phones, or a client's phone reached remotely.
_Avoid_: remote session, test phone, device lab

**Remote line**:
The channel built into our own app through which we look at and drive a client's phone, so the client installs nothing extra.
_Avoid_: remote shell, remote session, remote control app
