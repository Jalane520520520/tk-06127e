# 0001: The client's rules

Status: accepted (set by the client; never change them)

These were the "Client rules" in `CODING_STANDARDS.md` until the standards were
narrowed to how code is written. They are what the code must do, so they live
here, where a spec can cite them, instead of being dropped. Wording as it stood
in `CODING_STANDARDS.md` before that change, except that "the circle" is now
the glossary's **Circle**.

1. Never send by itself. One tap of the **Circle** = one sticker, nothing more
   (「别自动抢啊，我们不让乱抢」).
2. The tap must not wait: no extra delay between the driver's tap and the
   sticker (「点一下子下不能有延迟」). Any new wait on the tap path is a
   finding; say the measured or expected milliseconds in the PR.
3. Never send the wrong sticker. If the panel shows something other than the
   driver's saved stickers, do not tap.
4. Normal phone use comes first: no change may turn on touch exploration or
   any other system mode that changes how the phone responds to the finger
   (boss rejected that route on 12-22).
