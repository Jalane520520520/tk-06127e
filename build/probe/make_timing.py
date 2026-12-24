"""本机0.27计时探针。读已发布dist，输出独立文件，不覆盖dist、不发布。
用法：python3 build/probe/make_timing.py <输出.js> [--reporting]
默认仅本地日志；--reporting启用独立待传目录，配置从手机本地文件读取；移除正式令牌。
"""
import hashlib
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parents[1]
HELPER = r'''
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
  let pending = [], writeErrors = 0, lastLost = 0;
  while (true) {
    sleep(250);
    let line;
    // Retained failed batches count toward the same bound; do not block producers.
    if (!pending.length) {
      while (pending.length < 64 && (line = DQ.poll()) !== null) pending.push(String(line));
    }
    let lost = DD.get();
    if (pending.length || lost !== lastLost || writeErrors) {
      try {
        files.append("/sdcard/Download/yibudian_timing.log", pending.join("\n") + "\n" +
          now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\n");
        for (let i = 0; i < pending.length; i++) DN.decrementAndGet();
        pending.length = 0;
        lastLost = lost;
        writeErrors = 0;
      } catch (ignored) { writeErrors++; }
    }
  }
});
dMark("anchor", undefined, "wall=" + Date.now());
'''


def generate(src, reporting=False, production=False):
    if 'let VERSION = "0.28";' in src:
        # Avoid instrumenting an already instrumented dist; use the same unwrapped source.
        import importlib.util
        spec = importlib.util.spec_from_file_location('ybd_builder', HERE / 'make_dist.py')
        builder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(builder)
        src = builder.render_base().replace('let VERSION = "0.28";', 'let VERSION = "0.27";', 1)
    assert 'let VERSION = "0.27";' in src, '仅支持已核对的0.27'
    original = src
    src = src.replace('let VERSION = "0.27";', 'let VERSION = "0.27-diag-local";', 1)
    # 不发送任何探针版数据；移除网络线程和源码中的回传令牌。
    start = src.index('threads.start(function () {\n  let lastTry = 0, lastOk = 0;')
    end = src.index('\nfunction rptLabel()', start)
    src = src[:start] + '// 本机诊断版：自动回传线程关闭。\n' + src[end:]
    src, n = re.subn(r'RPT_TK\s*=\s*"[^"]*"', 'RPT_TK = "LOCAL-DISABLED"', src)
    assert n == 1
    assert 'http.postJson(' not in src
    anchor = '// ---- 常驻工作线程：'
    assert src.count(anchor) == 1
    wraps = '\n'.join(f'{name} = dWrap("{name}", {name}, false);' for name in
        ['roots', 'byId', 'byDesc', 'getBtn', 'rectOf', 'desc', 'checkWin', 'customShown', 'calibrate', 'countNodes', 'diagWhy'])
    helper = HELPER
    if reporting or production:
        support = (HERE / 'probe/diagnostic_spool.js').read_text() + '\n' + (HERE / 'probe/diagnostic_transport.js').read_text()
        init = '''
let DSession = String(Date.now()) + "-" + Math.floor(Math.random() * 1000000000);
let DConfig = JSON.parse(String(files.read("/sdcard/Download/yibudian_diag_config.json")));
let DTransport = diagnosticTransport(DConfig, {dev:devIdGet(), ver:VERSION, build:BUILD, session:DSession, model:android.os.Build.MODEL});
threads.start(function () {
  while (true) {
    sleep(3000);
    try {
      let outcomes = DTransport.drain();
      if (outcomes.length) files.append("/sdcard/Download/yibudian_diag_upload.log", JSON.stringify(outcomes) + "\\n");
    } catch(ignored) {}
  }
});
'''
        if production:
            init = '''
let DSession = String(Date.now()) + "-" + Math.floor(Math.random() * 1000000000);
let DConfig = {dir:String(context.getExternalFilesDir(null)) + "/yibudian_diagnostic", url:RPT_URL, token:RPT_TK};
let DMeta = {dev:devIdGet(), ver:VERSION, build:BUILD, session:DSession, model:android.os.Build.MODEL};
let DTransport = null;
threads.start(function () {
  while (true) {
    sleep(3000);
    try { if (DTransport) DTransport.drain(); } catch(ignored) {}
  }
});
'''
            helper = helper.replace('      try {\n        files.append(', '      try {\n        if (!DTransport) DTransport = diagnosticTransport(DConfig, DMeta);\n        files.append(', 1)
        helper = support + init + helper
        old_write = 'files.append("/sdcard/Download/yibudian_timing.log", pending.join("\\n") + "\\n" +\n          now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\\n");'
        assert old_write in helper
        helper = helper.replace(old_write, 'DTransport.save(pending.join("\\n") + "\\n" + now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\\n", lost);')
        src = src.replace('"0.27-diag-local"', '"0.27-diag-report"', 1)
    src = src.replace(anchor, helper + '\n' + wraps + '\nact = dWrap("act", act, true);\n' + anchor, 1)
    fin_anchor = 'function fin(r, res) {\n'
    assert src.count(fin_anchor) == 1
    src = src.replace(fin_anchor, fin_anchor + '  dMark("act.result", undefined, "event=" + r.t0 + " reason=" + (String(res).indexOf("出错") === 0 ? "出错" : String(res)));\n', 1)
    gate = 'if (on && !busy) { busy = true; Q.offer(e.getEventTime()); }'
    assert src.count(gate) == 1
    src = src.replace(gate,
        'if (on && !busy) { busy = true; dMark("touch.accept", undefined, "event=" + e.getEventTime()); Q.offer(e.getEventTime()); }\n'
        '    else { dMark(on ? "touch.drop.busy" : "touch.drop.stopped", undefined, "event=" + e.getEventTime()); }', 1)
    for old, new in [
        ('if (!inCircle(v, e)) { L("圆外不发");', 'if (!inCircle(v, e)) { dMark("touch.drop.outside", undefined, "event=" + e.getEventTime()); L("圆外不发");'),
        ('if (on && !svcOk()) {   //', 'if (on && !svcOk()) { dMark("touch.drop.accessibility", undefined, "event=" + e.getEventTime());   //'),
        ('if (on && noRead) { L(', 'if (on && noRead) { dMark("touch.drop.unreadable", undefined, "event=" + e.getEventTime()); L('),
    ]:
        assert src.count(old) == 1, old
        src = src.replace(old, new, 1)
    src = src.replace('  if (a == ME.ACTION_DOWN) {\n    if (!inCircle',
        '  if (a == ME.ACTION_DOWN) {\n    dMark("touch.entry", undefined, "event=" + e.getEventTime());\n    if (!inCircle', 1)
    # 保留后台巡查顺序与busy判断，记录整次后台耗时。
    bg = 'setInterval(() => {   // 无障碍连续'
    assert src.count(bg) == 1
    src = src.replace(bg, 'setInterval(dWrap("background", () => {   // 无障碍连续', 1)
    tail = '}, 500);\n\n// ---- 悬浮按钮'
    assert src.count(tail) == 1
    src = src.replace(tail, '}, true), 500);\n\n// ---- 悬浮按钮', 1)
    for old, new in [
        ('held.refresh()', 'dNative("held.refresh", () => held.refresh())'),
        ('held.isVisibleToUser()', 'dNative("held.visible", () => held.isVisibleToUser())'),
        ('b.performAction(16)', 'dNative("button.action", () => b.performAction(16))'),
        ('b.refresh()', 'dNative("button.refresh", () => b.refresh())'),
        ('n.getBoundsInScreen(r);', 'dNative("node.bounds", () => n.getBoundsInScreen(r));'),
        ('svc.getRootInActiveWindow()', 'dNative("root.active", () => svc.getRootInActiveWindow())'),
        ('rs[i].findAccessibilityNodeInfosByViewId(ids[key])', 'dNative("node.byId", () => rs[i].findAccessibilityNodeInfosByViewId(ids[key]))'),
        ('press(x, y, 1);', 'dNative("sticker.press", () => press(x, y, 1));'),
    ]:
        assert old in src, old
        src = src.replace(old, new)
    if production:
        # Restore the existing ordinary uploader/config verbatim; only diagnostics are added.
        old_start = original.index('threads.start(function () {\n  let lastTry = 0, lastOk = 0;')
        old_end = original.index('\nfunction rptLabel()', old_start)
        src = src.replace('// 本机诊断版：自动回传线程关闭。\n', original[old_start:old_end], 1)
        credential_line = next(line for line in original.splitlines() if 'RPT_TK =' in line)
        src = re.sub(r'^.*RPT_TK = "LOCAL-DISABLED".*$', lambda _: credential_line, src, flags=re.M)
        src = src.replace('let VERSION = "0.27-diag-report";', 'let VERSION = "0.28";', 1)
    # 盖新BUILD，和发布版不会混淆。
    src = re.sub(r'let BUILD = "[^"]*";', 'let BUILD = "";', src, count=1)
    build = hashlib.sha256(src.encode()).hexdigest()[:8]
    if not production:
        src = src.replace('let BUILD = "";', f'let BUILD = "{build}";', 1)
    assert 'if (on && !busy) { busy = true; dMark("touch.accept"' in src
    assert src.count('Q.offer(e.getEventTime());') == original.count('Q.offer(e.getEventTime());') == 1
    assert 'if (!b) { if (!dry) diagWhy(r); return fin(r, dry ? "预热_不在聊天页" : "不在聊天页"); }' in src
    assert original.count('press(x, y, 1);') == src.count('press(x, y, 1));') == 1
    return src


if __name__ == '__main__':
    out = Path(sys.argv[1])
    text = generate((HERE / 'dist/main.js').read_text(), reporting='--reporting' in sys.argv[2:])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text)
    print('DIAG REPORT:' if '--reporting' in sys.argv[2:] else 'LOCAL ONLY:', out, 'sha256=', hashlib.sha256(text.encode()).hexdigest())
