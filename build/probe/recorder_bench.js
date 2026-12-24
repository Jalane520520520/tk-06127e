// Independent local overhead check, not a sending-speed test.
let benchRun = true;
function now() { return android.os.SystemClock.uptimeMillis(); }

// 本地计时：只存时间/阶段/线程，不存节点、聊天内容或账号。
let DQ = new java.util.concurrent.ConcurrentLinkedQueue();
let DN = new java.util.concurrent.atomic.AtomicInteger(0);
let DD = new java.util.concurrent.atomic.AtomicInteger(0);
let DT = new java.lang.ThreadLocal();
let DThread = java.lang.Thread;
function dState() {
  let state = DT.get();
  if (state === null) {
    state = {tid: String(DThread.currentThread().getId()), context: "idle", serial: 0};
    DT.set(state);
  }
  return state;
}
function dMark(name, start, info) {
  let reserved = false;
  try {
    if (DN.incrementAndGet() > 12000) { DN.decrementAndGet(); DD.incrementAndGet(); return; }
    reserved = true;
    let state = dState(), tid = state.tid;
    let timestamp = now(), stage = state.context;
    // Capture values now; defer text formatting until the background writer reads it.
    DQ.offer({toString: function () {
      return timestamp + " tid=" + tid + " ctx=" + stage + " " + name +
        (start === undefined ? "" : " start=" + start + " dt=" + (timestamp - start)) +
        (info === undefined ? "" : " " + info);
    }});
  } catch (ignored) { if (reserved) DN.decrementAndGet(); DD.incrementAndGet(); }
}
function dWrap(name, fn, context) {
  return function () {
    let t = now(), state = dState(), old = state.context;
    let id = ++state.serial;
    if (context) state.context = name + (name === "act" ? ":" + arguments[0] : "");
    dMark(name + ".enter", undefined, "call=" + id);
    try { return fn.apply(this, arguments); }
    catch (e) { dMark(name + ".throw", t, "call=" + id); throw e; }
    finally {
      dMark(name, t, "call=" + id);
      if (context) state.context = old;
    }
  };
}
function dNative(name, fn) {
  let t = now(), id = ++dState().serial;
  dMark(name + ".enter", undefined, "call=" + id);
  try {
    let value = fn();
    // Do not stringify accessibility nodes or other app objects.
    let result = typeof value === "boolean" ? " result=" + value : "";
    dMark(name + ".exit", t, "call=" + id + result);
    return value;
  } catch (e) { dMark(name + ".throw", t, "call=" + id); throw e; }
}
threads.start(function () {
  let pending = [], writeErrors = 0;
  while (benchRun) {
    sleep(250);
    let line;
    // Retained failed batches count toward the same bound; do not block producers.
    if (!pending.length) {
      while (pending.length < 512 && (line = DQ.poll()) !== null) pending.push(String(line));
    }
    let lost = DD.get();
    if (pending.length || lost || writeErrors) {
      try {
        files.append("/sdcard/Download/yibudian_recorder_bench_v3.log", pending.join("\n") + "\n" +
          now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\n");
        for (let i = 0; i < pending.length; i++) DN.decrementAndGet();
        pending.length = 0;
        writeErrors = 0;
      } catch (ignored) { writeErrors++; }
    }
  }
});
dMark("anchor", undefined, "wall=" + Date.now());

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
