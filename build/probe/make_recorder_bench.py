"""Generate isolated AutoX recorder benchmark; no UI gestures, network or permissions.
Usage: python3 build/probe/make_recorder_bench.py OUTPUT.js
Reuses the real recorder helper and batch writer; dummy calls are not WeChat sends.
"""
from pathlib import Path
import sys
from make_timing import HELPER

prefix = '''// Independent local overhead check, not a sending-speed test.
let benchRun = true;
function now() { return android.os.SystemClock.uptimeMillis(); }
'''
helper = HELPER.replace('while (true) {', 'while (benchRun) {').replace(
    '/sdcard/Download/yibudian_timing.log', '/sdcard/Download/yibudian_recorder_bench_v3.log')
body = r'''
let OUT = "/sdcard/Download/yibudian_recorder_bench_v3_result.json";
try {
  function nativeDummy() { return true; }
  function plain() { for (let i = 0; i < 8; i++) nativeDummy(); }
  let wrapped = dWrap("act", function (event) {
    for (let i = 0; i < 8; i++) dNative("dummy." + i, nativeDummy);
  }, true);
  function recorded() {
    let event = now();
    dMark("touch.entry", undefined, "event=" + event);
    dMark("touch.accept", undefined, "event=" + event);
    wrapped(event);
  }
  // Small warmup, then counterbalanced pairs; keep raw single-event durations.
  for (let i = 0; i < 5; i++) { plain(); recorded(); }
  let rows = [];
  for (let i = 0; i < 10; i++) {
    let row = {pair: i + 1, order: i % 2 ? "on-off" : "off-on"};
    let first = i % 2 ? recorded : plain, second = i % 2 ? plain : recorded;
    let t = now(); first(); row[i % 2 ? "on_ms" : "off_ms"] = now() - t;
    sleep(30);
    t = now(); second(); row[i % 2 ? "off_ms" : "on_ms"] = now() - t;
    row.added_ms = row.on_ms - row.off_ms;
    rows.push(row);
    sleep(30);
  }
  let sorted = rows.map(r => r.added_ms).sort((a,b)=>a-b);
  let p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  // Let the real writer drain before reporting; deadline prevents an endless wait.
  let deadline = now() + 2000;
  while (DN.get() && now() < deadline) sleep(50);
  files.write(OUT, JSON.stringify({status:"measured", scope:"isolated recorder, 8 dummy native calls; NOT actual sending or full path", clock_resolution_ms:1, rows:rows, added_p95_ms:p95, target_ms:1, target_met:p95<=1, lost:DD.get(), pending:DN.get()}, null, 2));
} catch (e) {
  files.write(OUT, JSON.stringify({status:"error", error:String(e)}));
} finally { benchRun = false; }
'''
Path(sys.argv[1]).write_text(prefix + helper + body)
print('LOCAL BENCH GENERATED:', sys.argv[1])
