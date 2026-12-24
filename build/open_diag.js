// TEST ONLY. Compares two ways of opening the sticker panel. Opens and closes the panel; sends nothing.
// Measures from the call start: call returns, first movement of the emoji button, button top <= 1764 (earliest tappable frame).
let SC = android.os.SystemClock, now = () => SC.uptimeMillis();
let MM = "com.tencent.mm", OUT = "/sdcard/Download/open_diag.json";
let svc = auto.service, rows = [];
let rc = new android.graphics.Rect();
function btn() {
  let ids = storages.create("yibudian").get("ids", {});
  let r = svc.getRootInActiveWindow(); if (!r || !ids.btn) return null;
  let l = r.findAccessibilityNodeInfosByViewId(ids.btn); return l.size() ? l.get(0) : null;
}
let modes = ["acc", "press", "acc", "press", "acc", "press", "acc", "press", "acc", "press"];
for (let i = 0; i < modes.length; i++) {
  let row = { mode: modes[i] };
  try {
    let b = btn(); if (!b) throw "no button";
    if (String(b.getContentDescription()) !== "Stickers" && String(b.getContentDescription()) !== "表情") { back(); sleep(800); b = btn(); }
    sleep(400);
    b.refresh(); b.getBoundsInScreen(rc); let top0 = rc.top, cx = rc.centerX(), cy = rc.centerY();
    let t0 = now();
    if (row.mode === "press") press(cx, cy, 1); else b.performAction(16);
    row.callReturn = now() - t0;
    while (now() - t0 < 800) {
      b.refresh(); b.getBoundsInScreen(rc);
      if (row.firstMove === undefined && rc.top !== top0) row.firstMove = now() - t0;
      if (rc.top <= 1764) { row.tappable = now() - t0; break; }
      sleep(1);
    }
    sleep(500);
    b.refresh();   // only press Back when the panel is really open, otherwise Back leaves the chat
    if (/^(Keyboard|键盘)$/.test(String(b.getContentDescription()))) back(); else throw "panel did not open";
    sleep(800);
  } catch (e) { row.error = String(e); }
  rows.push(row); files.write(OUT, JSON.stringify(rows));
  if (row.error) break;
}
files.write("/sdcard/Download/open_diag_done", "done");
