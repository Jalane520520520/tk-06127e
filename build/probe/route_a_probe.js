// 办法A对照量测（测试机专用，不是业务代码）：同一聊天、面板已开在「添加的单个表情」，
// 交替跑「先读屏再点」(ask) 和「直接点」(direct)。屏上色块变紫 = 本次起点，由录屏量到气泡出现。
let X = 408, Y = 1828, PER_MODE = 5, GAP = 3000;
let LOG = "/sdcard/Download/yb_routeA.log";
function now() { return android.os.SystemClock.uptimeMillis(); }
function L(s) { files.append(LOG, now() + " " + s + "\n"); }

files.write(LOG, "");
sleep(2500);
let btn = descMatches(/^(Stickers|表情|Keyboard|键盘)$/).packageName("com.tencent.mm").findOnce();
let node = btn && (btn.unwrap ? btn.unwrap() : btn);
// 面板开着时按钮是「键盘」；不是就一下都不点。
if (!node || !/^(Keyboard|键盘)$/.test(String(node.getContentDescription()))) {
  L("ABORT panel_not_open desc=" + (node ? node.getContentDescription() : "none"));
  exit();
}

let w = floaty.rawWindow(<frame id="m" w="90px" h="90px" bg="#00ff00" />);
w.setPosition(0, 0);
w.setTouchable(false);
function color(c) { ui.run(function () { w.m.setBackgroundColor(colors.parseColor(c)); }); }
sleep(1000);

for (let i = 0; i < PER_MODE * 2; i++) {
  let mode = i % 2 === 0 ? "ask" : "direct";
  let t0 = now();
  color("#ff00ff");
  let read = 0;
  if (mode === "ask") {
    // 与现版本面板已开时一样的几次读屏
    let a = now();
    node.refresh();
    node.isVisibleToUser();
    auto.service.getRootInActiveWindow();
    node.refresh();
    read = now() - a;
  }
  let p = now();
  press(X, Y, 1);
  L("trial=" + i + " mode=" + mode + " read_ms=" + read + " press_ms=" + (now() - p) + " start=" + t0);
  sleep(1200);
  color("#00ff00");
  sleep(GAP - 1200);
}
w.close();
L("DONE");
