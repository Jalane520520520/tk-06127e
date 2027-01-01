// 一步点：司机点一下悬浮按钮 = 代他点「表情按钮 → 收藏表情第一个」。
// 只有人点才动；不读群消息、不自动点（客户 10-30：别自动抢，我们不让乱抢）。
// 按下（手指刚碰到）就触发，不等抬手。
// v0.9 提速（11-15 实测）：
//  ① 修正 v0.9：查页后重新读位置；不可把屏幕外坐标夹到边缘。tap 返回不代表已发送。
//  ② 按钮节点握在手里，每次只 refresh（1ms），失效才按 id 重找（~10ms），再不行按名字找。
//  ③ 启动时预热（找一遍、跑一遍），工作线程常驻，第一次点不再慢。
let VERSION = "0.33";   // 0.31 + 测试环境（工单 #6、#12）：名单里的手机多记点击细节、失败马上传、有远程线；别的手机同 0.31（0.32 撤掉）
// 0.30: 日志修复：记表情出现时间/发送失败；没传成的行下次补传；时间带日期；失败行快传
// 脚本身份：make_dist.py 打包时把整份内容的哈希前 8 位填进下面这行（直接跑源码时是空的，日志显示「源码」）。启动日志和上报都带它。必须在 diagEnv() 之前。
let BUILD = "74a5faf9";
let Geometry = (function () { let module = { exports: {} };
// Pure geometry, shared by the phone script and Node regression tests.
// top: emoji/keyboard button's current top; previousTop: its top one poll earlier.
// cache: sticker cell offsets relative to the button top when the panel is open.
// bottom: bottom edge of WeChat's window (above any navigation bar).
// margin: optional; px kept free at the window bottom (default 24; main.js passes 120 when the window ends at a split divider).
function target(top, previousTop, cache, bottom, margin) {
  if (!cache || !isFinite(top) || !isFinite(bottom)) return null;
  // The panel may move up by about one frame's distance before the tap lands.
  var delta = Math.max(0, Math.min((previousTop || top) - top, 140));
  var upper = top + cache.cTop;          // sticker cell top edge now
  var lower = top + cache.cBot;          // sticker cell bottom edge now
  var safeBottom = bottom - (margin || 24);   // never tap the last 24 px of the window (more where the window ends at a split divider)
  // The tap point must be inside the cell both now and after one more frame of movement,
  // and inside the visible window. Never move an off-screen point onto the screen edge:
  // if the cell's exposed part is too small, wait for the next frame.
  var lo = upper + 20;
  var hi = Math.min(lower - delta - 20, safeBottom);
  if (lo > hi) return null;
  var y = top + cache.dy - Math.round(delta / 2);
  if (y > hi) y = hi;
  if (y < lo) y = lo;
  return { x: cache.x, y: y };
}
module.exports = { target: target };

return module.exports; })();
let LOG = "/sdcard/Download/yibudian.log";
let MM = "com.tencent.mm";
let SC = android.os.SystemClock;
let now = () => SC.uptimeMillis();
let store = storages.create("yibudian");
let HELPER_CLS = "com.google.android.accessibility.selecttospeak.SelectToSpeakService";   // 必须在 diagEnv() 第一次调用之前赋值（见 test_init_order.py）
let noRead = false, blindTicks = 0, askedHelper = false;   // v0.24：微信窗口读不到（节点只有 1 个）→ 圆上写「开辅助」，点圆去无障碍设置（微信 ≥8.0.52 只对读屏类服务交出界面）
let accOff = false;   // v0.20：开着但无障碍被关 → 圆上写「权限被关，点我去开」，点圆跳无障碍设置（客户 11-19「点击抢没反应」的一种原因）
let on = store.get("on", false);   // v0.15：全新安装默认停（灰「停」），客户点「开始」才会发；之后记住上次状态
let busy = false;
let uiReady = false;   // 圆画好（look 有了）以后才让远程线去问：先问的话 paint() 读 look.color 出错，那一轮拿到的命令就丢了（9X 12-29）
let remoteSending = null;   // 0.33 远程测试发送那一张 {id, t0, until, lines}：L() 把带它起点的行收进 lines（必须在第一次 L() 之前）
let ME = android.view.MotionEvent;
let H = new android.os.Handler(android.os.Looper.getMainLooper());
let Rect = android.graphics.Rect;

// 微信里的名字：英文界面 / 中文界面
let RE_STICKER_BTN = /^(Stickers|表情)$/;
let RE_BTN_ANY = /^(Stickers|表情|Keyboard|键盘)$/;
let RE_MANAGE = /^(Manage Custom Stickers|管理我添加的单个表情)$/;
let RE_CUSTOM_TAB = /^(Custom Stickers|添加的单个表情|自定义表情|收藏的表情)$/;

try { console.setGlobalLogConfig({ file: "/sdcard/Download/yibudian_console.log" }); } catch (e) {}
events.on("exit", () => L("脚本退出"));
// ---- v0.22 版本上报 + 日志回传（计划 v1.8；老板 11-21：设备自己把版本和日志送回来，不再要客户复制粘贴）----
// 日志同时放内存（文件写失败时也不丢）；独立线程发，超时/失败只记一行，绝不碰点击线程。只传日志行和机型版本，不传截图、聊天、联系人。
// 口令在公开脚本里，只防乱扫；服务端只收固定字段、限大小、只存日志。
let RPT_URL = "http://203.0.113.10:8791/yb/report", RPT_TK = "REPLACE_WITH_REPORT_TOKEN";
let rptWant = "", rptWantAt = 0, rptOkAt = 0, rptNext = 0, rptSeq = 0;
function stamp() {   // 时:分:秒.毫秒/月-日（时间放前面：服务器检查脚本按行首认）
  let d = new Date(), two = (n) => ("0" + n).slice(-2);
  return d.toTimeString().slice(0, 8) + "." + ("00" + d.getMilliseconds()).slice(-3) + "/" + two(d.getMonth() + 1) + "-" + two(d.getDate());
}
function L(s) {
  let line = stamp() + " " + s + "\n";
  if (remoteSending && s.indexOf("起点" + remoteSending.t0 + " ") >= 0) remoteSending.lines.push(s);
  try { files.append(LOG, line); } catch (e) {}
  try {
    let k = /^(启动 v|诊 |已注入|无障碍已连上|不在聊天页|开面板失败|按钮失效|面板没出来|面板未停稳|没找到表情|坐标不安全|无障碍断开|出错|等太久没发|没看到出现|发送失败|还在转圈)/.exec(s);   // 这几种发生后 3 秒内送一次（连点合并）
    if (k) {
      let w = k[1] === "启动 v" ? "start" : k[1] === "诊 " ? "diag" : k[1] === "已注入" ? "ok" : k[1] === "无障碍已连上" ? "acc" : "fail";
      if (!(w === "ok" && rptWant && rptWant !== "ok")) rptWant = w;
      rptWantAt = Date.now();
    }
  } catch (e) {}
}
// 这份脚本是 loader 启动的吗、跑的是远程/缓存/内置？只认「启动前 30 秒内」的 loader 行（直接跑 dist 时日志里留着旧 loader 行，不能算）
let SRC = "无loader(直接运行)";
try {
  let ls = String(files.read(LOG)).split("\n").slice(-8);
  for (let i = ls.length - 1; i >= 0; i--) if (ls[i].indexOf("[loader] 运行") >= 0) {
    let m = /^(\d\d):(\d\d):(\d\d)/.exec(ls[i]), n = new Date();
    if (m && Math.abs((n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) - (m[1] * 3600 + m[2] * 60 + m[3] * 1)) < 30) SRC = ls[i].slice(0, 80);
    break;
  }
} catch (e) { SRC = "读不到日志文件"; }
function devIdGet() {
  let id = null; try { id = store.get("devId", null); } catch (e) {}
  if (!id) { id = ""; for (let i = 0; i < 12; i++) id += "0123456789abcdef".charAt(Math.floor(Math.random() * 16)); try { store.put("devId", id); } catch (e) {} }
  return id;
}
// 服务器每台只收 5MB，0.28 记录器把客户的老文件夹占满后一直拒收；加 "g2" 另开一个（老的不删）
function phoneId() { return devIdGet() + "g2"; }
// 0.33 测试环境（工单 #6）：只有这里列的手机（服务器上的编号）多记点击细节、失败马上传、有远程线。别的手机和 0.31 一样。
// 名单只在这里；加一台 = 加一行，要老板点头。9X（HUAWEI HLK-AL00，安卓10）12-05 起上报编号是 c97b0bc3a0aag2。
// 编号存在跑脚本那个 App 自己的存储里：同一台 9X 装成「一步点」APK 跑时是另一个编号 8ca8a42dc5fbg2（12-29 实测，老板点头）。
let TEST_PHONES = { "c97b0bc3a0aag2": "荣耀9X", "8ca8a42dc5fbg2": "荣耀9X(APK)" };
let testPhone = !!TEST_PHONES[phoneId()];
function rptBody(lines, kind, lost) {
  let b = { dev: phoneId(), ver: VERSION, build: BUILD, kind: kind, seq: ++rptSeq, lost: lost, log: lines.join("") };
  try { b.model = android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL; b.os = "Android " + android.os.Build.VERSION.RELEASE + "(sdk" + android.os.Build.VERSION.SDK_INT + ") " + android.os.Build.DISPLAY; } catch (e) {}
  try { b.wx = String(context.getPackageManager().getPackageInfo("com.tencent.mm", 0).versionName); } catch (e) { b.wx = "读不到"; }
  try { let c = context.getResources().getConfiguration(); b.font = c.fontScale; b.lang = String(c.locale); b.scr = device.width + "x" + device.height; } catch (e) {}
  try { b.win = curWin; } catch (e) {}   // 当时微信窗口上下沿（成功/失败各一份，用来对比）
  b.src = SRC;
  return b;
}
// ---- 回传（0.30）：以手机里的日志文件为准，记住传到第几个字。没传成的、重启前没传的，下次接着传 ----
let RPT_CHUNK = 40000, RPT_BACKLOG = 400000, rptLastTry = 0, rptLastOk = 0, rptMore = false;
function rptPending() {
  let all = String(files.read(LOG)), pos = store.get("rptPos", -1), lost = 0;
  if (pos > all.length) pos = 0;                                   // 日志文件被清掉重建过
  if (pos < 0) pos = Math.max(0, all.length - RPT_BACKLOG);        // 第一次：补最近这些
  if (all.length - pos > RPT_BACKLOG) { lost = all.length - RPT_BACKLOG - pos; pos += lost; }
  let part = all.slice(pos, pos + RPT_CHUNK), cut = part.lastIndexOf("\n") + 1;
  if (cut > 0) part = part.slice(0, cut); else if (part.length < RPT_CHUNK) part = "";   // 最后半行下次再传
  let lines = part.split("\n").filter((l) => l && l.indexOf(" 回传成功 ") < 0).map((l) => l + "\n");   // 「回传成功」不回传，免得变成心跳
  return { lines: lines, to: pos + part.length, more: part.length > 0 && pos + part.length < all.length, lost: lost };
}
function rptStep() {
  let t = Date.now();
  if (t < rptNext) return;
  // 「已注入」每 5 分钟最多快送一次，失败每 60 秒最多一次；启动/诊断 3 秒内送
  // 0.33 测试机：我们在 Mac 上边试边看服务器，失败行晚 3 秒到就对不上刚做的那一步；3 秒合并、60 秒一次只为客户手机
  let failNow = testPhone && rptWant === "fail";
  let due = rptWant && (failNow || t - rptWantAt >= 3000) && !(rptWant === "ok" && t - rptLastOk < 300000) && !(rptWant === "fail" && !testPhone && t - rptLastTry < 60000);
  if (!(due || t - rptLastTry >= 600000 || (rptMore && t - rptLastTry >= 3000))) return;
  let kind = rptWant || "periodic", p = rptPending(), lines = p.lines; rptLastTry = t;
  if (!lines.length) { store.put("rptPos", p.to); rptMore = p.more; rptWant = ""; return; }
  try {
    let r = http.postJson(RPT_URL, rptBody(lines, kind, p.lost), { headers: { "X-Token": RPT_TK } });
    if (r && r.statusCode === 200) {
      store.put("rptPos", p.to); rptMore = p.more; rptOkAt = Date.now(); if (kind === "ok") rptLastOk = t; rptNext = 0; if (rptWantAt <= t) rptWant = "";
      try { files.append(LOG, stamp() + " 回传成功 " + kind + " " + lines.length + "行\n"); } catch (e2) {}
    } else { rptNext = Date.now() + 300000; L("回传失败 状态=" + (r && r.statusCode)); }
  } catch (e) { rptNext = Date.now() + 300000; L("回传出错 " + String(e).slice(0, 80)); }
}
threads.start(function () {
  while (true) { sleep(1000); try { rptStep(); } catch (e) {} }
});
function rptLabel() { return rptOkAt ? " · 回传 " + new Date(rptOkAt).toTimeString().slice(0, 5) : " · 回传未成功"; }

// 重启时关掉旧的一份，免得两个按钮叠在一起各发一次
// 旧的那份关掉后要等它的悬浮窗服务完全退出，否则新按钮刚建好就被一起关掉（11-15 实测：AutoX 整个崩溃）
// 热更新后新旧版本源码不同，所以除了比源码，还用广播让旧的一份自己退出（只有本单脚本听这个广播）。
let killed = 0;
let ownSource = String(engines.myEngine().getSource());
let myId = String(engines.myEngine().id) + "-" + Date.now();
engines.all().forEach((e) => {
  // 只替换本单同一脚本，不终止探针、测试器或别的项目。
  if (e.id !== engines.myEngine().id && String(e.getSource()) === ownSource) { e.forceStop(); killed++; }
});
events.broadcast.emit("yibudian_quit", myId);
events.broadcast.on("yibudian_quit", (from) => { if (from !== myId) { L("新版本启动，旧的退出"); exit(); } });
sleep(killed ? 1500 : 1000);
L("等无障碍连上");
auto.waitFor();
L("无障碍已连上");
let svc = auto.service;
L("启动 v" + VERSION + " 脚本=" + (BUILD || "源码"));
diagEnv();

// ---- 找节点（原生 AccessibilityNodeInfo，比 UiObject 快）----
let ids = store.get("ids", {});          // 学到的微信 id（版本不同 id 不同，所以第一次按名字找，然后记下来）
// 华为系统（CAWARENESS 乘车码）每次切 App 都把无障碍列表重写一遍，AutoX 服务会断开一下再连上。
// 断开时绝不调用 AutoX 自己的查找/点击（它会弹出无障碍设置页盖住微信），只用原生接口，等它连上。
function svcOk() { let cur = auto.service; if (cur) svc = cur; return !!cur; }
function roots() {
  if (!svcOk()) return [];
  let out = [], r = svc.getRootInActiveWindow();
  if (r && String(r.getPackageName()) == MM) return [r];
  try { let ws = svc.getWindows(); for (let i = 0; i < ws.size(); i++) { let x = ws.get(i).getRoot(); if (x && String(x.getPackageName()) == MM) out.push(x); } } catch (e) {}
  return out;
}
function byId(key, re) {
  if (!ids[key]) return null;
  let rs = roots();
  for (let i = 0; i < rs.length; i++) {
    let l = rs[i].findAccessibilityNodeInfosByViewId(ids[key]);
    for (let j = 0; j < l.size(); j++) { let n = l.get(j); if (re.test(String(n.getContentDescription() || ""))) return n; }
  }
  return null;
}
function byDesc(key, re) {
  if (roots().length == 0) return null;          // 不在微信，或无障碍断开：不搜
  let u = descMatches(re).packageName(MM).findOnce();
  if (!u) return null;
  let n = u.unwrap ? u.unwrap() : u;                 // AutoX UiObject → 原生节点
  let vid = String(n.getViewIdResourceName() || "");
  if (vid && ids[key] !== vid) { ids[key] = vid; store.put("ids", ids); }
  return n;
}
function desc(n) { return String(n.getContentDescription() || ""); }
function rectOf(n) { let r = new Rect(); n.getBoundsInScreen(r); return r; }

// ---- v0.21 诊断（计划 v1.7）：找不到表情键时，记下脚本在这台手机上看到了什么。只读，不改任何点击逻辑。----
// 起因：客户 11-20 日志 344 行「不在聊天页」全写成「找按钮(名)」，分不出「没看到微信窗口」还是「看到了微信但名字对不上」。
let RE_DIAG = /表情|Emoji|emoji|Sticker|键盘|Keyboard/;
let lastDiag = 0, diagMsg = "", diagUntil = 0, diagShown = false;   // diagMsg/diagUntil：圆上的提示和到期时间
function shortCls(n) { let c = String(n.getClassName() || ""); return c.substring(c.lastIndexOf(".") + 1); }
// v0.23：已启用的无障碍服务（只记包名，不记别的）和本服务的标志位——客户 11-21 日志里微信窗口节点数=1，要分清是整机屏蔽还是只有微信
function accList() {
  try {
    let v = String(android.provider.Settings.Secure.getString(context.getContentResolver(), "enabled_accessibility_services") || ""), seen = {}, out = [];
    v.split(":").forEach(x => { let p = x.split("/")[0]; if (p && !seen[p]) { seen[p] = 1; out.push(p); } });
    return "已启用无障碍=" + out.length + "个[" + out.join(",") + "]";
  } catch (e) { return "已启用无障碍=读不到 " + e; }
}
// v0.24：微信 8.0.52 起只对「类名是系统读屏类服务」的无障碍服务交出界面树。做法照 Assists 开源库（掘金 2025-03-26）和 jev-chat-jarvis：APK 里多注册一个类名为下面这个的服务（一步点辅助）。
// （HELPER_CLS 的赋值在文件顶部：diagEnv() 在启动处就调用，放在这里会读到 undefined，11-21 9X 实测）
function helperOn() {
  try { return String(android.provider.Settings.Secure.getString(context.getContentResolver(), "enabled_accessibility_services") || "").indexOf("/" + HELPER_CLS) >= 0; } catch (e) { return false; }
}
function svcFlags() {
  try { let i = svc.getServiceInfo(); return "服务标志=0x" + i.flags.toString(16) + " 能力=" + i.getCapabilities(); } catch (e) { return "服务标志=读不到 " + e; }
}
// 数一个窗口根下有多少节点（最多 cap 个），不看内容
function countNodes(root, cap) {
  let st = [root], c = 0;
  while (st.length && c < cap) { let n = st.pop(); c++; try { for (let i = 0; i < n.getChildCount(); i++) { let k = n.getChild(i); if (k) st.push(k); } } catch (e) {} }
  return c;
}
function diagEnv() {
  try {
    let pm = context.getPackageManager(), cf = context.getResources().getConfiguration(), wv;
    try { wv = String(pm.getPackageInfo(MM, 0).versionName); } catch (e) { wv = "读不到"; }
    L("环境 机型=" + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + " 系统=Android " + android.os.Build.VERSION.RELEASE + "(sdk" + android.os.Build.VERSION.SDK_INT + ") 版本串=" + android.os.Build.DISPLAY +
      " 微信=" + wv + " 字体倍数=" + cf.fontScale + " 语言=" + cf.locale + " 屏=" + device.width + "x" + device.height + " 辅助服务=" + (helperOn() ? "已开" : "没开") + " " + accList());
  } catch (e) { L("环境 读取失败 " + e); }
}
// 走一遍微信窗口的节点树：名字含 表情/键盘 等的节点 → hits；窗口最下面 20% 里能点的节点 → bar（只记名字，不记聊天内容；输入框跳过）
function walkDiag(root, hits, bar) {
  let wr = rectOf(root), low = wr.bottom - Math.round(wr.height() * 0.2), st = [root], cnt = 0, t0 = now();
  while (st.length && cnt < 4000 && now() - t0 < 200) {
    let n = st.pop(); cnt++;
    try {
      let d = desc(n), r = rectOf(n), cls = shortCls(n), tx0 = String(n.getText() || "");
      let hitD = d && RE_DIAG.test(d), hitT = tx0.length > 0 && tx0.length <= 6 && RE_DIAG.test(tx0);   // 名字可能写在 content-desc，也可能写在文字里（文字只收 ≤6 字，不记聊天内容）
      if ((hitD || hitT) && hits.length < 8) hits.push(cls + "[" + r.left + "," + r.top + "," + r.right + "," + r.bottom + "]" + (hitD ? "名=" + d.substring(0, 20) : "") + (hitT ? "字=" + tx0 : "") + (n.isClickable() ? " 可点" : "") + (n.isVisibleToUser() ? "" : " 不可见"));
      if (n.isClickable() && r.top >= low && bar.length < 12 && cls.indexOf("EditText") < 0) {
        let tx = String(n.getText() || "");
        bar.push(cls + "@" + r.left + "," + r.top + "名=" + (d ? d.substring(0, 12) : (tx.length <= 8 ? tx : "")));
      }
      for (let i = 0; i < n.getChildCount(); i++) { let c = n.getChild(i); if (c) st.push(c); }
    } catch (e) {}
  }
  return cnt;
}
function diagWhy(r) {
  let rs = []; try { rs = roots(); } catch (e) {}
  r.note = (r.note || "") + (rs.length ? " 有微信窗口_没找到表情键" : " 没看到微信窗口");
  let t = now(), front = "?";
  try { let ar = svc.getRootInActiveWindow(); front = ar ? String(ar.getPackageName()) : "无"; } catch (e) {}
  if (t - lastDiag >= 5000) {   // 完整一行最多 5 秒一条，免得点得快时刷屏
    lastDiag = t;
    let s = "诊 前台窗口=" + front, wsum = [];
    try {
      let ws = svc.getWindows(), parts = [];
      if (!ws) s += " getWindows=空";
      else for (let i = 0; i < ws.size(); i++) {
        let w = ws.get(i), b = new Rect(); w.getBoundsInScreen(b);
        let wr = w.getRoot();
        parts.push((wr ? String(wr.getPackageName()) : "无根") + "(类型" + w.getType() + (w.isActive() ? " 激活" : "") + (w.isFocused() ? " 焦点" : "") + ")" + b.top + "-" + b.bottom);
        wsum.push(wr ? String(wr.getPackageName()) + ":" + shortCls(wr) + ":子" + wr.getChildCount() + ":点" + countNodes(wr, 400) : "无根:-:子0:点0");
      }
      s += " 窗口=[" + parts.join(", ") + "]";
    } catch (e) { s += " 取窗口出错 " + e; }
    let hits = [], bar = [], cnt = 0, td = now();
    for (let i = 0; i < rs.length; i++) cnt += walkDiag(rs[i], hits, bar);
    s += " 微信根=" + rs.length + " 节点数=" + cnt + " 含表情/键盘等名字的节点=[" + hits.join(" | ") + "] 窗口底部可点节点=[" + bar.join(" | ") + "] 诊断耗时" + (now() - td) + "ms";
    // v0.23：新字段。微信根为空（节点数≤1）时，刷新一下等 300ms 再数一次：变多 = 微信晚交树；仍空 = 对照「各窗口节点」看是整机屏蔽还是只有微信
    try {
      s += " " + svcFlags() + " 各窗口节点=[" + wsum.join(" | ") + "]";
      s += " 微信根类=" + (rs.length ? shortCls(rs[0]) : "无") + " 微信根子数=" + (rs.length ? rs[0].getChildCount() : -1);
      if (cnt <= 1) {
        let rf = rs.length ? rs[0].refresh() : "无微信根"; sleep(300);
        let rs2 = roots(), c2 = 0; for (let i = 0; i < rs2.length; i++) c2 += countNodes(rs2[i], 400);
        s += " 刷新后节点数=" + c2 + "(刷新" + rf + ")";
      }
    } catch (e) { s += " 新字段出错 " + e; }
    L(s);
  }
  // 圆上写一句（6 秒后自动撤，和「权限被关」同一做法；华为上后台 App 的 toast 看不到，11-20 实测）
  diagMsg = rs.length ? "表情\n不见" : "微信\n不见";
  diagUntil = t + 6000;
  paint();
  diagShown = true;   // 到期由下面每秒的检查撤掉（setTimeout 在点击线程里不触发，9X 11-20 实测红字留了 36 秒）
}

// ---- 表情出现时间（0.30）：点之前登记一下，另一个线程看聊天里什么时候多出自己的一条。只读屏，不点任何东西 ----
let APPEAR_MS = 5000, STATE_MS = 15000, BASE_LATE_MS = 80;
let SENT = new java.util.concurrent.ConcurrentLinkedQueue();
let awaiting = [], sending = [];   // 等出现的 / 出现了、还在看发没发出去的
let chatList = null, chatBase = null;   // chatBase = 按之前的总条数和最后一行
function expectAppear(t0) { SENT.add({ t0: t0, tp: now() }); }
function findList(node, depth) {   // 聊天消息列表：节点树里第一个看得见的列表
  if (!node || depth > 25) return null;
  if (/RecyclerView|ListView/.test(String(node.getClassName())) && node.isVisibleToUser()) {
    let r = new Rect(); node.getBoundsInScreen(r); if (r.height() > 100) return node;
  }
  for (let i = 0; i < node.getChildCount(); i++) { let f = findList(node.getChild(i), depth + 1); if (f) return f; }
  return null;
}
function rowInfo(row, mid) {   // 自己的（头像在右半边）？在转圈？有红色「重发」？
  let s = { own: false, spin: false, fail: false }, st = [row], n = 0, r = new Rect();
  while (st.length && n++ < 80) {
    let x = st.pop(); if (!x) continue;
    let d = String(x.getContentDescription() || "");
    if (d === "重发") s.fail = true;
    else if (/头像$/.test(d)) { x.getBoundsInScreen(r); if (r.centerX() > mid) s.own = true; }
    if (/ProgressBar/.test(String(x.getClassName()))) s.spin = true;
    for (let i = 0; i < x.getChildCount(); i++) st.push(x.getChild(i));
  }
  return s;
}
function appearTick() {
  let w; while ((w = SENT.poll()) !== null) awaiting.push(w);
  let list = null, n = -1, last = null, readAt = now();
  try {
    if (chatList && chatList.refresh() && chatList.isVisibleToUser()) list = chatList;
    else {
      let rs = roots(); for (let i = 0; i < rs.length && !list; i++) list = findList(rs[i], 0);
      if (!list || !chatList || !list.equals(chatList)) chatBase = null;   // 换了聊天：旧条数不能比
      chatList = list;
    }
    if (list) { let ci = list.getCollectionInfo(), k = list.getChildCount(); n = ci ? ci.getRowCount() : -1; last = k ? list.getChild(k - 1) : null; }
  } catch (e) { list = null; n = -1; last = null; }
  // v0.31：0.30 回传里换群后第一下 96% 记成「读不到聊天列表」——换了聊天、又有人在等，就永远没有基线。
  // 表情最快也要点后约 100ms 才出现，所以点后 BASE_LATE_MS 内读到的新聊天当基线（标「晚基线」）。
  if (!chatBase && list && n >= 0 && last && awaiting.length && awaiting.every((m) => readAt - m.tp < BASE_LATE_MS)) {
    chatBase = { n: n, last: last };
    awaiting.forEach((m) => { m.late = true; });
  }
  if (!awaiting.length) {
    if (SENT.isEmpty()) chatBase = n >= 0 && last ? { n: n, last: last } : null;   // 读完时还没人按：一定是按之前的数
  } else if (chatBase && n > chatBase.n && last) {
    // 新行：从最后往上数到按之前的最后一行为止。条数加了但新行还没挂上屏时，最后一行仍是旧的，数不到东西
    let rows = [], r = new Rect(); list.getBoundsInScreen(r);
    for (let i = list.getChildCount() - 1; i >= 0 && rows.length < n - chatBase.n; i--) {
      let row = list.getChild(i); if (!row) continue; if (row.equals(chatBase.last)) break; rows.push(row);
    }
    let found = 0;
    for (let i = rows.length - 1; i >= 0 && awaiting.length; i--) {
      let s = rowInfo(rows[i], r.centerX()); if (!s.own) continue;
      let m = awaiting.shift(), t = now(); found++;
      L("出现 起点" + m.t0 + " 按后" + (t - m.t0) + "ms 点后" + (t - m.tp) + "ms" + (s.spin ? " 转圈中" : "") + (m.late ? " 晚基线" : ""));
      sending.push({ t0: m.t0, tp: m.tp, row: rows[i], spin: s.spin, at: t });
    }
    if (found) chatBase = { n: n, last: last };
  }
  while (awaiting.length && now() - awaiting[0].tp > APPEAR_MS) {
    let m = awaiting.shift();
    L("没看到出现 起点" + m.t0 + " " + APPEAR_MS + "ms内" + (n < 0 || !chatBase ? "读不到聊天列表" : "聊天里没多出自己的一条") + (m.late ? " 晚基线" : ""));
  }
  for (let i = sending.length - 1; i >= 0; i--) {   // 出现以后：有没有红色「重发」、转圈多久
    let m = sending[i], t = now(), age = t - m.tp, s = null;
    if (t - m.at < 200) continue;
    m.at = t;
    try { if (m.row.refresh()) s = rowInfo(m.row, 0); } catch (e) {}
    let done = !s || age > STATE_MS;
    if (s && s.fail) { L("发送失败 起点" + m.t0 + " 点后" + age + "ms 出现红色重发"); done = true; }
    else if (s && s.spin) { m.spin = true; if (done) L("还在转圈 起点" + m.t0 + " 点后" + age + "ms"); }
    else if (s && m.spin) { L("转完 起点" + m.t0 + " 点后" + age + "ms"); done = true; }
    if (done) sending.splice(i, 1);
  }
}
threads.start(function () {
  while (true) {
    try { if (on || awaiting.length || sending.length) appearTick(); } catch (e) {}
    // 有在等的：50ms 看一次；闲着：约 400ms 记一次条数，一有人按马上醒
    if (awaiting.length || sending.length) sleep(50); else for (let i = 0; i < 20 && SENT.isEmpty(); i++) sleep(20);
  }
});
// ---- 表情出现时间完 ----
let maxY = store.get("maxY", 0);   // 微信窗口最底下（点的位置不能比这更低）；读不到当前窗口时才用
// bug 9（11-17 客户分屏：上面对讲机、下面微信，抢不发）：分屏时微信窗口变矮，表情面板也变矮，
// 全屏时记下的表情位置不对了，点到表情下面空处（或另一半屏的 App）。所以位置要跟「当时微信窗口的上下沿」绑在一起，窗口变了就重新校准。
let curWin = null;
function winRect(n) {
  try { let w = n.getWindow(); if (w) { let r = new Rect(); w.getBoundsInScreen(r); if (r.height() > 0) return r; } } catch (e) {}
  let rs = roots(); return rs.length ? rectOf(rs[0]) : null;
}
function checkWin(n, r) {
  let wr = winRect(n);
  if (!wr) return null;
  curWin = wr.top + "," + wr.bottom;
  // v0.27（客户 11-24「打开群第一下卡，一阵一阵的」）：客户全屏和分屏来回切，只存一份校准时每切一次下一张就要重新校准（慢 300–600ms）。
  // 现在每个窗口各存一份：切回见过的窗口直接用那份，只有没见过的窗口才重新校准。
  if (!cache || cache.win !== curWin) {
    let had = cache;
    cache = caches[curWin] || null;
    if (cache !== had) heldManage = null;
    if (had && r) r.note = (r.note || "") + " 窗口" + curWin + (cache ? "_用该窗口校准" : "_重新校准");
  }
  return wr;
}
let held = null;   // 握住的「表情/键盘」按钮
function getBtn(r, cheap) {
  if (held && held.refresh() && RE_BTN_ANY.test(desc(held)) && held.isVisibleToUser()) { r.btn = "握"; return held; }
  let n = byId("btn", RE_BTN_ANY); r.btn = "id";
  if (!n && !(cheap && ids.btn)) { n = byDesc("btn", RE_BTN_ANY); r.btn = "名"; }   // 后台巡查只用快的 id 找
  held = n;
  return n;
}

// 校准：面板停稳时，收藏第一个表情 = 「管理」格子右边一格。记下它相对按钮上沿的位置。
let caches = store.get("cache3", {});    // v0.27：{"窗口上沿,下沿": 那个窗口的校准}，最多 8 个
let cache = store.get("cache2", null);   // 当前窗口那份 {x, dy, cTop, cBot, win}
if (cache && cache.win && !caches[cache.win]) caches[cache.win] = cache;   // 从 0.25 升级：旧的那份不丢
// 远程线（只在 TEST_PHONES 的手机上）回报系统触摸浏览开没开：开着时注入的点按只变悬停（9X 12-22 实测 3/3 没点到）。
// 只读来看，不改点法：0.32 那套改用无障碍点击的做法已撤掉（工单 #12，客户手机还是 0.31）。
let a11yMgr = null;
function touchExplore() {
  try { if (!a11yMgr) a11yMgr = context.getSystemService("accessibility"); return !!(a11yMgr && a11yMgr.isTouchExplorationEnabled()); } catch (e) { return false; }
}
let OPEN_MODE = store.get("openMode", "acc");   // "acc" = 无障碍点击, "press" = 手势点按
let heldManage = null;
function calibrate(btop) {
  let m = byId("manage", RE_MANAGE) || byDesc("manage", RE_MANAGE);
  if (!m) return null;
  heldManage = m;
  let b = rectOf(m), p = m.getParent(), c = p ? rectOf(p) : b;
  let pitch = (c.width() > b.width() && c.width() < b.width() * 1.6) ? c.width() : Math.round(b.width() * 1.2);
  cache = { x: b.centerX() + pitch, dy: b.centerY() - btop, cTop: c.top - btop, cBot: c.bottom - btop, win: curWin };
  if (curWin) {
    delete caches[curWin]; caches[curWin] = cache;   // 放到最后 = 最近用过
    let ks = Object.keys(caches); while (ks.length > 8) delete caches[ks.shift()];   // 分隔条拖来拖去会出很多种窗口
    store.put("cache3", caches);
  }
  store.put("cache2", cache);
  return cache;
}
// 面板里显示的是不是「添加的表情」这一页（不是就不点，免得发错表情）
function customShown() {
  if (heldManage && heldManage.refresh() && RE_MANAGE.test(desc(heldManage))) return true;
  heldManage = byId("manage", RE_MANAGE);
  return !!heldManage;
}

// v0.29 办法A「先点后查」（老板 12-05「OK. Agree A」「just build it」）：面板刚核对过是开着的，就按记下的位置先点，点完再读屏核对。
// 起因：读屏要等微信界面线程回话，客户机回传见过一次 0.3 秒。风险：核对后 READY_MS 内面板被关/换了页，这一下会点到别处（只记录，不补点）。
let READY_MS = 1000;
let ready = null;   // {x, y, btop, win, at}
function markReady(b, wr) {
  ready = null;
  if (!cache || !wr || cache.win !== curWin || RE_STICKER_BTN.test(desc(b)) || !customShown()) return false;
  let btop = rectOf(b).top, y = btop + cache.dy;
  if (y < wr.top || y > wr.bottom - 24) return false;
  ready = { x: cache.x, y: y, btop: btop, win: curWin, at: now(), btn: b };   // btn：换了群这个节点就失效
  return true;
}
// 点完核对：返回空串 = 和点之前记的一样
function stillReady(was) {
  if (!held || !held.refresh() || RE_STICKER_BTN.test(desc(held)) || !held.isVisibleToUser()) return "面板不在";
  if (rectOf(held).top !== was.btop) return "面板挪了";
  checkWin(held, null);
  if (curWin !== was.win) return "窗口变了";
  return customShown() ? "" : "不是添加表情页";
}

// 老板 12-05：面板没开时连点两下只出一张（第二下以前直接丢掉）。现在排队，上一张做完就发。
let QUEUE_MS = 1000;        // 等超过这么久的不发：聊天卡住后不能突然往群里连发一串
let SETTLE_AFTER_MS = 600;  // 刚开面板发过一张：面板可能还在滑，下一张先等按钮停住
let panelOpenedAt = -1e9;
function takeTap(t0) {
  if (!on) { busy = false; return; }
  if (now() - t0 > QUEUE_MS) { L("等太久没发 起点" + t0 + " 等了" + (now() - t0) + "ms"); busy = false; return; }
  busy = true;
  act(t0, false);
}
function waitStill(b) {   // 按钮上沿 70ms 不动算停住，最多等 500ms
  let top = rectOf(b).top, since = now(), a = since;
  while (now() - a < 500) {
    sleep(20);
    if (!b.refresh()) return false;
    let t = rectOf(b).top;
    if (t !== top) { top = t; since = now(); } else if (now() - since >= 70) break;
  }
  return true;
}

function act(t0, dry) {
  let r = { t0: t0 };
  try {
    if (!svcOk()) return fin(r, "无障碍断开，没点");
    // v0.31：0.30 客户机 6 次换群后 500ms 内点，照旧群位置点到没开面板的新群，没发。
    // 后台每 100ms 发现换群就作废 ready；这里只比是不是同一个按钮对象（不读屏，先点照样是第一件事）
    if (!dry && ready && now() - ready.at < READY_MS && ready.btn === held) {
      let was = ready;
      expectAppear(t0);
      let ok = press(was.x, was.y, 1);
      r.t5 = now();
      r.btn = "先点"; r.xy = was.x + "," + was.y + " 先点后查";
      let why;
      try { why = stillReady(was); } catch (e) { why = "核对出错 " + e; }
      if (why) ready = null; else was.at = now();
      r.note = (why ? "点后核对不对:" + why : "点后核对对") + " 核对" + (now() - r.t5) + "ms" + (ok === false ? " press返回false" : "");
      return fin(r, "已注入_未验证发送");
    }
    if (!dry) ready = null;
    let b = getBtn(r);
    r.t1 = now();
    if (!b) { if (!dry) diagWhy(r); return fin(r, dry ? "预热_不在聊天页" : "不在聊天页"); }
    let br = rectOf(b), top0 = br.top;
    if (!maxY) { let rs = roots(); maxY = (rs.length ? rectOf(rs[0]).bottom : device.height) - 20; store.put("maxY", maxY); }
    let wr = checkWin(b, r);
    let winTop = wr ? wr.top : 0, winBot = wr ? wr.bottom : maxY + 20;
    if (dry) {
      // 首次安装时，用户打开收藏面板即可提前准备；不发送、不自动开面板。
      if (!RE_STICKER_BTN.test(desc(b))) {
        let t = rectOf(b).top; sleep(80);
        if (b.refresh() && rectOf(b).top === t && (!cache || !heldManage)) calibrate(t);
      }
      return fin(r, cache ? "预热_已有校准" : "预热_需打开收藏面板准备");
    }
    let x, y;
    if (RE_STICKER_BTN.test(desc(b))) {
      // 面板没开：点开它，然后盯着按钮往上走；表情一露出来就点
      // 开面板方式：按「面板真开始动」诊断后选定（store openMode），默认无障碍点击
      if (OPEN_MODE === "press") press(br.centerX(), br.centerY(), 1);
      else if (!b.performAction(16)) return fin(r, "开面板失败");
      r.t2 = now();
      let last = null, moved = false, checked = null, settledAt = now();
      let bottom = winBot;
      while (now() - r.t2 < 800) {
        // 查页放在面板动起来之前的空档里做（约 70ms 空闲）；动起来后不再阻塞
        if (checked === null && cache) {
          checked = customShown(); r.tc = now();
          if (!checked) r.note = "不是添加表情页";
          last = null;              // 查页期间面板可能动了：丢掉旧位置，下面重读
        }
        if (!b.refresh()) return fin(r, "按钮失效，没点");
        let t = rectOf(b).top;
        if (last !== null && t !== last) { if (!moved) r.tm = now(); settledAt = now(); }
        if (t < top0 - 50) { if (!moved && !r.tm) r.tm = now(); moved = true; }
        if (moved && cache && checked && last !== null) {
          let p = Geometry.target(t, last, cache, bottom, winBot < device.height - 200 ? 120 : 24);   // 窗口底下是分屏分隔条（上半屏）：点位离底边 120，贴着 24 会点在格子边上落空
          if (p) { x = p.x; y = p.y; r.how = "新位置@" + t; break; }
        }
        last = t;
        // 单个节点短时没更新不能当作面板停了。至少观察300ms且位置稳定70ms。
        if (moved && now() - r.t2 >= 300 && now() - settledAt >= 70) break;
        sleep(2);
      }
      r.t3 = now();
      if (!moved) return fin(r, "面板没出来");
      if (y === undefined && now() - settledAt < 70) return fin(r, "面板未停稳，没点");
    }
    if (y === undefined) {
      // 面板早就开着，或者还没校准，或者滑动中没对上：停稳后再定位
      if (now() - panelOpenedAt < SETTLE_AFTER_MS && !waitStill(b)) return fin(r, "按钮失效，没点");
      let btop = rectOf(b).top;
      if (!cache || !customShown()) {
        if (!calibrate(btop)) {   // 不在「添加的表情」页：点那个标签再找一次
          let tab = byId("tab", RE_CUSTOM_TAB) || byDesc("tab", RE_CUSTOM_TAB);
          if (!tab) return fin(r, "没找到表情");
          let tr = rectOf(tab); press(tr.centerX(), tr.centerY(), 1); sleep(250); r.note = (r.note || "") + " 切到添加表情页";
          if (!calibrate(rectOf(b).top)) return fin(r, "没找到表情");
          btop = rectOf(b).top;
        }
        r.t4 = now();
      }
      x = cache.x; y = btop + cache.dy; r.how = (r.how || "") + "停稳后点";
    }
    if (y < winTop || y > winBot - 24) return fin(r, "坐标不安全，没点");
    expectAppear(t0);
    let ok = press(x, y, 1);
    r.t5 = now();
    if (r.t2) panelOpenedAt = r.t5;
    if (ok === false) r.note = (r.note || "") + " press返回false";
    r.xy = x + "," + y + " " + r.how;
    return fin(r, "已注入_未验证发送");
  } catch (e) { return fin(r, "出错 " + e); }
}
function fin(r, res) {
  let d = (k) => (r[k] ? r[k] - r.t0 : "-");
  L(res + " 起点" + r.t0 + " 总" + ((r.t5 || now()) - r.t0) + "ms 找按钮" + d("t1") + "(" + r.btn + ") 点按钮" + d("t2") + " 开始动" + d("tm") + " 查页" + d("tc") + " 点表情前" + d("t3") + " 校准" + d("t4") + " 点表情" + d("t5") + " 点在" + r.xy + (r.note ? " " + r.note : "") + (r.tr ? " 轨迹 " + r.tr : "") + (testPhone ? " " + wxScreen() : ""));
  busy = false;
  return res;
}

// ---- 常驻工作线程：按下就把时间丢进队列，不用每次新开线程 ----
let Q = new java.util.concurrent.LinkedBlockingQueue();
threads.start(function () {
  while (true) { takeTap(Q.take()); }
});
// 预热：把找按钮、读位置这些路径先跑一遍（不点任何东西）
threads.start(function () { sleep(300); for (let i = 0; i < 3; i++) { act(now(), true); sleep(50); } });
// v0.31（客户 0.30 回传 1617 下：换群后第一下按 id 重找 129–137ms，握住的只要 12ms）：
// 每 100ms 看一眼握住的按钮还在不在（refresh 约 1ms）；不在了马上重找，不等下面 500ms 那次。
// 找不到（不在聊天页）就退回 500ms 一次，免得一直读微信的树拖慢微信。
let REFIND_MS = 100, FAST_WINDOW_MS = 1500, MISS_BACKOFF_MS = 500, lostAt = -1, refindMissAt = -1e9;
function refindTick() {
  if (!on || busy) return;
  if (held && held.refresh() && held.isVisibleToUser()) { lostAt = -1; return; }
  ready = null;   // 握住的按钮没了 = 换了群：旧群记的「先点」位置作废
  if (lostAt < 0) lostAt = now();
  // 刚丢的 1.5 秒里（新群界面还在出来）每 100ms 找一次；之后（多半不在聊天页）退回 500ms
  if (now() - lostAt > FAST_WINDOW_MS && now() - refindMissAt < MISS_BACKOFF_MS) return;
  if (getBtn({}, true)) lostAt = -1; else refindMissAt = now();
}
threads.start(function () {
  while (true) {
    try { refindTick(); } catch (e) {}
    sleep(REFIND_MS);
  }
});
// ---- 0.33 远程线（工单 #6，只在 TEST_PHONES 里的手机上开线程）----
// 服务器上按手机开关（默认关）。关着时 30 秒问一次开没开，开着时 2 秒问一次有没有命令。
// 只认下面 runRemote 里写死的几种命令；从线上来的只有命令名和数字，绝不当代码跑。
// 口令放请求头里，不进日志；结果只回我们的服务器。
let REMOTE_URL = RPT_URL.replace(/report$/, "remote/");   // 同一台日志服务器
let REMOTE_ON_MS = 2000, REMOTE_OFF_MS = 30000, REMOTE_RING = "#1E6BD6";
let remoteOn = false, remoteNext = 0, remoteErr = "", shotOk = null;   // shotOk：null 还没要过截图权限
// 微信屏读不读得到：上面每 500ms 那次检查顺手数的节点（n=-1 没看到微信窗口），点的时候不再读屏
let wxSeen = null;
function wxScreen() {
  if (!wxSeen) return "微信屏=没读过";
  return "微信屏=" + (wxSeen.n < 0 ? "没看到微信" : (wxSeen.n <= 1 ? "空白" : "可读")) + "(" + (now() - wxSeen.at) + "ms前)";
}
function remoteFail(why) {   // 同一个错连着出只记一行（开着时每 2 秒问一次，断网会刷屏）
  if (why !== remoteErr) L("远程 " + why);
  remoteErr = why;
}
function remotePost(path, body) {
  body.dev = phoneId();
  return http.postJson(REMOTE_URL + path, body, { headers: { "X-Token": RPT_TK } });
}
function remoteTick() {
  if (!uiReady) return;
  if (remoteSending) remoteSendCheck();
  if (now() < remoteNext) return;
  remoteNext = now() + (remoteOn ? REMOTE_ON_MS : REMOTE_OFF_MS);
  let r = remotePost("poll", { ver: VERSION });
  if (!r || r.statusCode !== 200) return remoteFail("查询失败 状态=" + (r && r.statusCode));
  remoteErr = "";
  let d = r.body.json();
  if (!!d.on !== remoteOn) {
    remoteOn = !!d.on;
    remoteNext = now() + (remoteOn ? REMOTE_ON_MS : REMOTE_OFF_MS);
    paint();
    L(remoteOn ? "远程 开" : "远程 关");
  }
  if (remoteOn) (d.cmds || []).forEach(runRemote);
}
function remoteReply(cmd, id, res) {
  L("远程 回 " + cmd + (res.ok ? " 成功" : " 失败 " + String(res.out).slice(0, 80)));
  let r = remotePost("result", { id: id, ok: res.ok, out: res.out, img: res.img || "" });
  if (!r || r.statusCode !== 200) remoteFail("回结果失败 状态=" + (r && r.statusCode));
}
function runRemote(c) {
  let id = String(c.id || ""), cmd = String(c.cmd || "").slice(0, 20), res;
  L("远程 收到 " + cmd);
  try { res = remoteCmd(cmd, c.args || [], id); } catch (e) { res = { ok: false, out: "出错 " + e }; }
  if (res) remoteReply(cmd, id, res);   // 测试发送要等表情出现，结果之后由 remoteSendCheck 回
}
function remoteNums(a, min, max) {   // 只收数字；个数不对或有别的东西 = null
  if (!Array.isArray(a) || a.length < min || a.length > max) return null;
  for (let i = 0; i < a.length; i++) if (typeof a[i] !== "number" || !isFinite(a[i])) return null;
  return a.map(Math.round);
}
// 表情面板开着时（按钮显示「键盘」），面板占按钮下沿到窗口底：远程点到那里会往当前聊天发表情（客户规则 1）
function stickerPanelSpan() {
  let b = byId("btn", RE_BTN_ANY) || byDesc("btn", RE_BTN_ANY);
  if (!b || RE_STICKER_BTN.test(desc(b)) || !b.isVisibleToUser()) return null;
  let wr = winRect(b);
  return wr ? { top: rectOf(b).bottom, bottom: wr.bottom } : null;
}
function remoteSpot(x, y) {   // 远程点的位置能不能点：屏幕外、在我们的圆和开关上、在微信表情面板上（都会发表情/开关）都不点
  if (x < 0 || y < 0 || x >= device.width || y >= device.height) return "在屏幕外";
  let tx = w.getX(), ty = w.getY();
  if (x >= tx && y >= ty && x < tx + w.tile.getWidth() && y < ty + w.tile.getHeight()) return "在一步点的圆上，不点（会发表情）";
  let p = stickerPanelSpan();
  if (p && y >= p.top && y <= p.bottom) return "在微信表情面板上，不点（会发表情）";
  return "";
}
let REMOTE_BAD = Object.freeze({ ok: false, out: "参数不对" });   // 每个坏参数的命令都回这一份，冻住免得哪次回结果改了它
function remoteCmd(cmd, a, id) {
  let n, why;
  if (cmd === "info") return { ok: true, out: remoteInfo() };
  if (cmd === "logs") {
    if (!(n = remoteNums(a, 0, 1))) return REMOTE_BAD;
    let ls = String(files.read(LOG)).split("\n").filter((x) => x);
    return { ok: true, out: ls.slice(-Math.max(1, Math.min(400, n.length ? n[0] : 80))).join("\n") + "\n" };
  }
  if (cmd === "tap") {
    if (!(n = remoteNums(a, 2, 2))) return REMOTE_BAD;
    if ((why = remoteSpot(n[0], n[1]))) return { ok: false, out: why };
    let ok = press(n[0], n[1], 1);
    return { ok: ok !== false, out: "点了 " + n.join(",") + (touchExplore() ? "（触摸浏览开着：注入的点按只变悬停）" : "") };
  }
  if (cmd === "swipe") {
    if (!(n = remoteNums(a, 4, 5))) return REMOTE_BAD;
    if ((why = remoteSpot(n[0], n[1]) || remoteSpot(n[2], n[3]))) return { ok: false, out: why };
    let ms = Math.max(50, Math.min(3000, n.length > 4 ? n[4] : 300));
    let ok = swipe(n[0], n[1], n[2], n[3], ms);
    return { ok: ok !== false, out: "划了 " + n.slice(0, 4).join(",") + " " + ms + "ms" };
  }
  if (cmd === "shot") return remoteShot();
  // 没人在手机旁时也能开到微信、退回上一页（12-29：这两步以前只能靠 USB）。不收参数
  if (cmd === "open-wechat") {
    if (!remoteNums(a, 0, 0)) return REMOTE_BAD;
    let ok = app.launchPackage(MM);
    return { ok: !!ok, out: ok ? "打开了微信" : "打不开微信" };
  }
  if (cmd === "reload") {
    if (!remoteNums(a, 0, 0)) return REMOTE_BAD;
    return remoteReload(id);
  }
  if (cmd === "back") {
    if (!remoteNums(a, 0, 0)) return REMOTE_BAD;
    let ok = back();
    return { ok: ok !== false, out: "按了返回" };
  }
  if (cmd === "send-test") return remoteSendTest(id);
  return { ok: false, out: "不认识的命令 " + cmd + "（只认 info shot logs tap swipe send-test open-wechat back reload）" };
}
// reload（12-29）：没人在手机旁也能换到 Gitee 上的新版本。只从下面这个固定网址下（和 loader 同一个），
// 远程线只给命令名、不给代码。先回结果，再启动新的一份；新的一份启动时广播 yibudian_quit，这一份自己退出
let RAW_URL = "https://raw.giteeusercontent.com/Jalane/yibudian-script/raw/master/main.js";
function remoteReload(id) {
  let r;
  try { r = http.get(RAW_URL + "?t=" + Date.now(), { headers: { "Cache-Control": "no-cache" } }); }
  catch (e) { return { ok: false, out: "下载失败 " + String(e).slice(0, 80) }; }
  if (!r || r.statusCode !== 200) return { ok: false, out: "下载失败 状态=" + (r && r.statusCode) };
  let code = String(r.body.string()), m = /\bVERSION\s*=\s*"([^"]+)"/.exec(code);
  if (!m) return { ok: false, out: "下下来的不是脚本（没有 VERSION），不换" };
  remoteReply("reload", id, { ok: true, out: "重新载入 v" + m[1] + "（现在 v" + VERSION + "）" });
  L("远程 重新载入 v" + m[1]);
  engines.execScript("yibudian", code);
  return null;
}
function remoteShot() {
  if (!shotOk) {
    L("远程 截图 等司机点允许");
    shotOk = !!images.requestScreenCapture();   // 安卓弹「允许截图」框，这条线程等司机点；点过一次这次运行里都不再问
    L("远程 截图 允许=" + shotOk);
    if (!shotOk) return { ok: false, out: "司机没允许截图（下次 shot 再问一次）" };
  }
  let img = images.captureScreen();
  if (!img) return { ok: false, out: "截图失败：captureScreen 返回空" };
  // 缩一半、jpg 60：一张约 100KB，服务器收得下。只用安卓自己的 Bitmap：APK 里没有 OpenCV，
  // images.scale 一调就 UnsatisfiedLinkError，把整条远程线程弄死（9X 12-29 logcat）。截到的图是 AutoX 缓存的，不回收
  let w = img.getWidth(), h = img.getHeight(), out = new java.io.ByteArrayOutputStream();
  let small = android.graphics.Bitmap.createScaledBitmap(img.getBitmap(), Math.round(w / 2), Math.round(h / 2), true);
  try { small.compress(android.graphics.Bitmap.CompressFormat.JPEG, 60, out); }
  finally { small.recycle(); }
  return { ok: true, out: "截图 " + w + "x" + h + " 缩一半", img: String(android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)) };
}
// 微信版面猜测（只此一处）：聊天页顶上（窗口上面 15%）的标题文字。按微信 8.0.80 的聊天页写，还没在真机上量过（9X 证明时核）。
let RE_FILE_HELPER = /^(文件传输助手|File Transfer)$/, TITLE_BAND = 0.15;
function inFileHelper() {
  let rs = roots();
  for (let i = 0; i < rs.length; i++) {
    let wr = rectOf(rs[i]), band = wr.top + wr.height() * TITLE_BAND, st = [rs[i]], k = 0;
    while (st.length && k++ < 400) {
      let n = st.pop();
      if (RE_FILE_HELPER.test(String(n.getText() || "")) && rectOf(n).top < band) return true;
      for (let j = 0; j < n.getChildCount(); j++) { let c = n.getChild(j); if (c) st.push(c); }
    }
  }
  return false;
}
// 测试发送：只在文件传输助手里、圆开着时，照司机点圆一样排进同一个队列（不另写一套点法），等它出现再回结果
let REMOTE_SEND_MS = 8000;
function remoteSendTest(id) {
  if (!on) return { ok: false, out: "圆是停着的，先点「开始」" };
  if (busy || remoteSending) return { ok: false, out: "正在发上一张，等一下再试" };
  if (!inFileHelper()) return { ok: false, out: "现在不在文件传输助手的聊天里，不发（先 tap 进文件传输助手）" };
  let t0 = now();
  remoteSending = { id: id, t0: t0, until: t0 + REMOTE_SEND_MS, lines: [] };
  L("远程 测试发送 起点" + t0);
  busy = true; Q.offer(t0);
  return null;
}
function remoteSendCheck() {
  let m = remoteSending, ls = m.lines;
  let tapped = ls.length > 0 && /^已注入/.test(ls[0]);
  let seen = ls.some((x) => /^出现 /.test(x)), failed = ls.some((x) => /^(没看到出现|发送失败) /.test(x));
  let res = null;
  if (ls.length && !tapped) res = { ok: false, out: ls.join("\n") };   // 没点成：第一行就是原因
  else if (failed || seen) res = { ok: seen && !failed, out: ls.join("\n") };
  else if (now() > m.until) res = { ok: false, out: (ls.join("\n") || "没有点击记录") + "\n" + REMOTE_SEND_MS + "ms 内没看到结果" };
  if (!res) return;
  remoteSending = null;
  remoteReply("send-test", m.id, res);
}
function remoteInfo() {
  let wv;
  try { wv = String(context.getPackageManager().getPackageInfo(MM, 0).versionName); } catch (e) { wv = "读不到 " + e; }
  return [
    "版本 " + VERSION + " 脚本=" + (BUILD || "源码") + " 来源=" + SRC,
    "机型 " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + " Android " + android.os.Build.VERSION.RELEASE + "(sdk" + android.os.Build.VERSION.SDK_INT + ") 微信=" + wv,
    "圆=" + (on ? "开" : "停") + " 无障碍=" + (svcOk() ? "连着" : "断开") + " " + wxScreen() + " 触摸浏览=" + (touchExplore() ? "开" : "关") + " 辅助=" + (helperOn() ? "已开" : "没开"),
    "校准=" + (cache ? "有(窗口" + cache.win + ")" : "没有") + " 当前窗口=" + curWin + " 截图权限=" + (shotOk === null ? "还没要" : (shotOk ? "有" : "司机没允许")),
    "屏=" + device.width + "x" + device.height + " 圆在=" + w.getX() + "," + w.getY() + rptLabel(),
  ].join("\n");
}
if (testPhone) threads.start(function () {
  while (true) {
    try { remoteTick(); } catch (e) { remoteFail("出错 " + String(e).slice(0, 120)); }
    sleep(500);
  }
});
// 后台每 500ms 看一眼：握住的按钮失效（换了聊天）就提前找好，点的时候不用找
let prepTop = null;
let offTicks = 0;
setInterval(() => {   // 无障碍连续 1 秒以上没连上才亮提示（华为切 App 会短暂断开，不算）；连回来就撤
  try {
    if (on && !svcOk()) { if (++offTicks >= 2 && !accOff) { accOff = true; paint(); L("权限被关_提示 无障碍断开超过1秒"); } }
    else { offTicks = 0; if (accOff) { accOff = false; paint(); L("权限已连上_提示撤掉"); } }
    if (diagShown && now() >= diagUntil) { diagShown = false; paint(); }
    // v0.24：开着时，微信窗口连续 1.5 秒只有 1 个节点 = 微信没把界面交出来 → 亮「开辅助」，第一次还弹一个说明
    if (on && svcOk()) {
      let rs = roots();
      wxSeen = { n: rs.length ? countNodes(rs[0], 3) : -1, at: now() };
      if (rs.length) {
        let nn = wxSeen.n;
        if (nn <= 1) {
          if (++blindTicks >= 3 && !noRead) { noRead = true; paint(); L("微信读不到_提示 窗口节点数=" + nn + " 辅助服务=" + (helperOn() ? "已开" : "没开")); askHelper(); }
        } else { blindTicks = 0; if (noRead) { noRead = false; paint(); L("微信已可读_提示撤掉 窗口节点数>=" + nn); } }
      }
    }
  } catch (e) {}
  if (busy || !on) return;
  try {
    let r = {}, b = getBtn(r, true);
    if (!b || RE_STICKER_BTN.test(desc(b))) { prepTop = null; ready = null; return; }
    let t = rectOf(b).top;
    let wr = checkWin(b, null);
    if (prepTop === t && (!cache || !heldManage)) {
      calibrate(t); L(cache ? "准备完成_下次无需校准" : "准备未找到收藏表情");
    }
    if (prepTop === t) markReady(b, wr); else ready = null;   // 面板连续两次在同一位置才算停稳
    prepTop = t;
  } catch (e) {}
}, 500);

// ---- 悬浮按钮（v0.18 计划 v1.4：圆形、淡色、自己拉大小；客户 11-17「最好是圆形的」「颜色淡一点」「可以自己拉大小」）----
// 上面一个圆 = 发表情（开着时手指碰到圆里就发，圆外不发）；下面一条圆角胶囊 = 开始/停止开关（单独的控件，碰它不会发）；
// 停着时再多一行淡淡的「设置」。底是透明的，只看得到圆和胶囊。版本号只在设置卡顶条（老板 11-17：「Just leave it at the setting」）。
// 11-16 实测：原来「长按大圆切换」会先发一张表情、而且没切成功，所以开关必须是单独的控件。
let INK = { paper: "#E3DCC8", charcoal: "#1C1B17", bone: "#EEE7D5" };   // DESIGN.md（Concept Poster）
let w = null;
let pos = store.get("pos", { x: device.width - 240, y: Math.round(device.height * 0.55) });
for (let i = 0; i < 3; i++) {
  w = floaty.rawWindow(
    <vertical id="tile" padding="2" gravity="center_horizontal">
      <text id="b" w="72" h="72" gravity="center" textSize="22sp" textStyle="bold" text="停"/>
      <text id="s" w="72" h="28" marginTop="4" gravity="center" textSize="13sp" textStyle="bold" text="▶ 开始"/>
      <text id="v" w="72" h="24" marginTop="2" gravity="center" textSize="12sp" textStyle="bold" text="设置"/>
    </vertical>
  );
  sleep(600);
  let ok = false;
  ui.run(() => { try { ok = w.b.isAttachedToWindow() && w.s.isAttachedToWindow(); } catch (e) {} });
  sleep(50);
  if (ok) break;
  L("按钮没挂上，重建 " + (i + 1));
  try { w.close(); } catch (e) {}
  sleep(800);
}
ui.run(() => { try { if (w.b.isAttachedToWindow()) w.setPosition(pos.x, pos.y); } catch (e) {} });
w.setTouchable(true);

// 客户自调大小、颜色（客户 11-16：「那个按键可以调大小 颜色不」「我能自己改吗」；11-17：「可以自己拉大小」）。
// 选的颜色 = 整个主题色：圆开着时的颜色、设置卡顶条、拉条、完成按钮一起变（老板 11-17）。
// 大小 v0.18 起是连续的直径 look.d（dp），设置卡里拉条调（老板 11-17 挑 A「Slider in card」）。
let COLORS = [["橙", "#C96B4E"], ["黑", "#1C1B17"], ["青", "#5B8286"], ["黄", "#D9AC5C"], ["浅橙", "#DFA388"]];
let DARK_TEXT = { "#D9AC5C": 1, "#DFA388": 1 };   // 黄、浅橙底上用黑字，其他用浅字
let TV = android.util.TypedValue, GONE = android.view.View.GONE, VISIBLE = android.view.View.VISIBLE;
let GD = android.graphics.drawable.GradientDrawable;
function dp(x) { return Math.round(x * context.getResources().getDisplayMetrics().density); }
let MIN_D = 32, MAX_D = Math.max(96, Math.min(200, Math.floor(device.width / context.getResources().getDisplayMetrics().density) - 32));
let PILL_W = 64;   // 开关胶囊最窄 64dp，圆再小「▶ 开始」也放得下
let look = store.get("look", { d: 72, color: "#C96B4E", a: 55 });
if (typeof look.d !== "number") look.d = ({ "小": 56, "中": 72, "大": 96 })[look.size] || 72;   // v0.16/0.17 的小/中/大 → 56/72/96
look.d = Math.max(MIN_D, Math.min(MAX_D, Math.round(look.d)));
delete look.size;
if (typeof look.a !== "number") look.a = 55;   // v0.20 透明度 0–100%，默认 55 = v0.19 的样子（第 12 条）
look.a = Math.max(0, Math.min(100, Math.round(look.a)));
if (!COLORS.some(c => c[1] === look.color)) look.color = "#C96B4E";   // v0.16 的绿/蓝/紫/粉已去掉 → 橙
function col(c) { return android.graphics.Color.parseColor(c); }
function fade(c, a) { return "#" + ("0" + Math.round(a * 255).toString(16)).slice(-2) + c.slice(1); }   // "#RRGGBB" + 透明度 0..1 → "#AARRGGBB"
function fa(c, base) { return fade(c, Math.min(1, base * Math.max(look.a, 8) / 55)); }   // 透明度档：55% = 原来的浓淡；0% 仍留 8%（几乎看不见，但手指找得到）
function onText(c) { return DARK_TEXT[c] ? INK.charcoal : INK.bone; }
function box(v, fill, stroke, sw, shape, radius) {   // 填色 + 可选描边；shape: 0 直角 / "oval" 圆 / "pill" 胶囊
  let g = new GD();
  g.setColor(col(fill));
  if (stroke) g.setStroke(dp(sw || 2), col(stroke));
  if (shape === "oval") g.setShape(GD.OVAL);
  if (shape === "pill") g.setCornerRadius(dp(radius || 14));
  v.setBackground(g);
}
function sizeView(v, wd, ht, sp) {
  let lp = v.getLayoutParams(); lp.width = dp(wd); lp.height = dp(ht); v.setLayoutParams(lp);
  if (sp) v.setTextSize(TV.COMPLEX_UNIT_SP, sp);
}
function alive(win) {   // 窗口已被关掉(新版本 forceStop 旧的)就别再 setPosition：Floaty 里会空指针、整个进程崩（11-20 15:39 实测）
  try { return !!win && (win.b || win.card).isAttachedToWindow(); } catch (e) { return false; }
}
function clampTile() {   // 变大后别跑出屏幕：按方块量出来的真宽高
  try {
    if (!alive(w)) return;
    let tw = w.tile.getWidth(), th = w.tile.getHeight();
    let x = Math.max(0, Math.min(w.getX(), device.width - tw)), y = Math.max(0, Math.min(w.getY(), device.height - th));
    if (x !== w.getX() || y !== w.getY()) { w.setPosition(x, y); store.put("pos", { x: x, y: y }); }
  } catch (e) {}
}
function applySize(clamp) {
  let d = look.d, k = d / 72, pw = Math.max(d, PILL_W);
  ui.run(() => {
    sizeView(w.b, d, d, Math.max(10, Math.round(22 * k)));
    sizeView(w.s, pw, 28, Math.max(12, Math.round(13 * Math.min(k, 1.15))));
    sizeView(w.v, pw, 24, 12);
  });
  if (clamp !== false) setTimeout(() => ui.run(clampTile), 300);
}
function paint() {
  ui.run(() => {
    let preview = !!panel;   // 设置卡开着时，圆预览「开着的样子」
    let lit = on || preview;
    // 停：更淡的灰「停」；开：选的颜色半透明「抢」，字也半透明（客户 11-17「颜色淡一点」）
    w.b.setTextColor(col(lit ? fa(onText(look.color), 0.75) : fa(INK.charcoal, 0.45)));
    let dg = !accOff && on && !preview && now() < diagUntil;   // v0.21：点了找不到表情键 → 圆上红字 6 秒
    let nr = !accOff && noRead && on && !preview;   // v0.24
    let warn = (accOff && on && !preview) || dg || nr;
    // 0.33：远程线开着时圆外加一道粗蓝圈，司机看得出我们在看（只在测试手机上会开）
    let fill = warn ? fa("#B3261E", 0.8) : (lit ? fa(look.color, 0.55) : fa(INK.paper, 0.55));
    box(w.b, fill, remoteOn ? REMOTE_RING : fa(INK.charcoal, 0.25), remoteOn ? 4 : 1, "oval");
    w.b.setTextSize(TV.COMPLEX_UNIT_SP, Math.max(10, Math.round(22 * look.d / 72)));
    if (warn) w.b.setTextColor(col(INK.bone));
    w.b.setText(dg ? diagMsg : (nr ? "开\n辅助" : (warn ? "权限\n被关" : (lit ? "抢" : "停"))));
    let blackTheme = look.color === "#1C1B17";
    box(w.s, fa(blackTheme ? INK.paper : INK.charcoal, 0.5), null, 0, "pill", 14);   // 选黑时开关换纸色，免得和圆连成一片
    w.s.setTextColor(col(fa(blackTheme ? INK.charcoal : INK.bone, 0.85)));
    w.s.setText(on ? ((accOff || nr) ? "点圆去开" : "■ 停止") : "▶ 开始");
    box(w.v, fa(INK.bone, 0.45), null, 0, "pill", 12);
    w.v.setTextColor(col(fa(INK.charcoal, 0.6)));
    w.v.setVisibility(on || preview ? GONE : VISIBLE);           // 「设置」只在停着时有（开着时不会误碰）
  });
}
let panel = null, panelSb = null, panelSa = null;   // panelSb：设置卡里的大小拉条（rawWindow 对象上挂不了自定义属性，11-17 实测）
applySize();
paint();
uiReady = true;

function openAccSettings() {
  try {
    let it = new android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS);
    it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
    context.startActivity(it);
    L("去无障碍设置");
  } catch (e) { L("打不开无障碍设置 " + e); }
}
// v0.24：第一次读不到时弹一次说明（每次启动最多一次）。不拦截点击，只告诉他还差哪一个开关。
function askHelper() {
  if (askedHelper) return;
  askedHelper = true;
  threads.start(function () {
    try {
      let go = dialogs.confirm("还差一步", "微信不肯把聊天界面交给「一步点」。\n请在无障碍里再打开「一步点辅助」，打开后回到微信再点「抢」。\n（要「一步点」和「一步点辅助」两个开关都开着）");
      L("提示弹窗 去开=" + go);
      if (go) openAccSettings();
    } catch (e) { L("提示弹窗失败 " + e); }
  });
}
// 上面的圆：开着时手指碰到圆里就发；停着时不发，可以拖动换位置。只认看得见的圆，圆外（方框四个角）不算。
let downX = 0, downY = 0, wx = 0, wy = 0, dragged = false;
function inCircle(v, e) {
  let r = v.getWidth() / 2, dx = e.getX() - r, dy = e.getY() - v.getHeight() / 2;
  return dx * dx + dy * dy <= r * r;
}
w.b.setOnTouchListener(function (v, e) {
  let a = e.getActionMasked();
  if (a == ME.ACTION_DOWN) {
    if (!inCircle(v, e)) { L("圆外不发"); return false; }
    if (on && !svcOk()) {   // 无障碍被关：不发；第一下亮提示，提示亮着再点就去设置
      if (accOff) openAccSettings(); else { accOff = true; paint(); L("权限被关_提示 无障碍没开，0张发出"); }
      return true;
    }
    if (on && noRead) {   // v0.24
      L("微信读不到_点圆去无障碍设置"); openAccSettings();
      return true;
    }
    downX = e.getRawX(); downY = e.getRawY(); wx = w.getX(); wy = w.getY(); dragged = false;
    if (on) {
      if (busy) L("排队_上一张做完就发 起点" + e.getEventTime());
      busy = true; Q.offer(e.getEventTime());
    }
    return true;
  }
  if (a == ME.ACTION_MOVE) {
    let dx = e.getRawX() - downX, dy = e.getRawY() - downY;
    if (!on && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) { dragged = true; w.setPosition(wx + dx, wy + dy); }
    return true;
  }
  if (a == ME.ACTION_UP || a == ME.ACTION_CANCEL) {
    if (dragged) store.put("pos", { x: w.getX(), y: w.getY() });
    return true;
  }
  return false;
});
// 开关条：抬手时切换（手指滑出去不算），只切状态，绝不发表情。
w.s.setOnTouchListener(function (v, e) {
  let a = e.getActionMasked();
  if (a == ME.ACTION_UP) {
    let x = e.getX(), y = e.getY();
    if (x >= 0 && y >= 0 && x <= v.getWidth() && y <= v.getHeight()) {
      on = !on; store.put("on", on); if (on) closePanel(); paint(); L(on ? "开" : "停");
    }
  }
  return true;
});

// 设置卡：只在「停」时点「设置」打开。
function closePanel() { if (panel) { let p = panel; panel = null; panelSb = null; panelSa = null; ui.run(() => { try { p.close(); } catch (e) {} }); paint(); L("设置关闭 " + look.d + " " + look.color + " 透明度" + look.a); } }
function paintPanel() {
  if (!panel) return;
  ui.run(() => {
    try {
      let t = look.color, tt = onText(t);
      box(panel.band, fade(t, 0.8), INK.charcoal);
      panel.title.setTextColor(col(tt)); panel.ver.setTextColor(col(tt));
      let tint = android.content.res.ColorStateList.valueOf(col(t));
      if (panelSb) { panelSb.setProgressTintList(tint); panelSb.setThumbTintList(tint); }
      if (panelSa) { panelSa.setProgressTintList(tint); panelSa.setThumbTintList(tint); }
      COLORS.forEach((c, i) => {
        let sel = look.color === c[1];   // 选中的颜色：粗黑圈
        box(panel["c" + i], fade(c[1], 0.55), sel ? INK.charcoal : fade(INK.charcoal, 0.25), sel ? 3 : 1, "oval");
      });
      box(panel.ok, fade(t, 0.8), INK.charcoal); panel.ok.setTextColor(col(tt));
    } catch (e) { L("设置刷新失败 " + e); }
  });
}
function pick(color) {
  look.color = color;
  store.put("look", look);
  paint(); paintPanel();
}
function openPanel() {
  if (panel || on) return;
  panel = floaty.rawWindow(
    <vertical id="card">
      <horizontal id="band" padding="14 10" gravity="center_vertical">
        <text id="title" layout_weight="1" text="按钮" textSize="20sp" textStyle="bold"/>
        <text id="ver" text="v" textSize="11sp"/>
      </horizontal>
      <text text="大小" margin="14 10 14 6" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
      <horizontal id="szrow" w="*" margin="14 0" gravity="center_vertical">
        <text text="小" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
        <text text="大" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
      </horizontal>
      <text w="*" h="1" marginTop="10" bg="#1C1B17"/>
      <text id="altitle" text="透明度" margin="14 10 14 6" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
      <horizontal id="alrow" w="*" margin="14 0" gravity="center_vertical">
        <text text="淡" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
        <text text="浓" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
      </horizontal>
      <text w="*" h="1" marginTop="10" bg="#1C1B17"/>
      <text text="颜色" margin="14 10 14 6" textSize="13sp" textStyle="bold" textColor="#1C1B17"/>
      <horizontal gravity="center" w="*">
        <vertical id="cf0" padding="3" margin="4 0" gravity="center_horizontal"><text id="c0" w="36" h="36"/><text text="橙" marginTop="4" gravity="center" textSize="11sp" textColor="#1C1B17"/></vertical>
        <vertical id="cf1" padding="3" margin="4 0" gravity="center_horizontal"><text id="c1" w="36" h="36"/><text text="黑" marginTop="4" gravity="center" textSize="11sp" textColor="#1C1B17"/></vertical>
        <vertical id="cf2" padding="3" margin="4 0" gravity="center_horizontal"><text id="c2" w="36" h="36"/><text text="青" marginTop="4" gravity="center" textSize="11sp" textColor="#1C1B17"/></vertical>
        <vertical id="cf3" padding="3" margin="4 0" gravity="center_horizontal"><text id="c3" w="36" h="36"/><text text="黄" marginTop="4" gravity="center" textSize="11sp" textColor="#1C1B17"/></vertical>
        <vertical id="cf4" padding="3" margin="4 0" gravity="center_horizontal"><text id="c4" w="36" h="36"/><text text="浅橙" marginTop="4" gravity="center" textSize="11sp" textColor="#1C1B17"/></vertical>
      </horizontal>
      <text w="*" h="1" marginTop="10" bg="#1C1B17"/>
      <text id="ok" h="44" margin="14 12" gravity="center" textSize="16sp" textStyle="bold" text="完成"/>
    </vertical>
  );
  panel.setTouchable(true);
  ui.run(() => {
    try {
      box(panel.card, INK.bone, INK.charcoal);
      panel.ver.setText("v" + VERSION + rptLabel());
      panel.ver.setTypeface(android.graphics.Typeface.MONOSPACE);
      // 大小拉条：拉的时候圆跟着连续变大变小，松手记住（开着时打不开设置卡，所以开着调不了大小）
      let sb = new android.widget.SeekBar(context);
      sb.setMax(MAX_D - MIN_D); sb.setProgress(look.d - MIN_D);
      sb.setOnSeekBarChangeListener(new android.widget.SeekBar.OnSeekBarChangeListener({
        onProgressChanged: function (bar, p, fromUser) { if (!fromUser || on) return; look.d = MIN_D + p; applySize(false); },
        onStartTrackingTouch: function (bar) {},
        onStopTrackingTouch: function (bar) { store.put("look", look); setTimeout(() => ui.run(clampTile), 200); L("大小 " + look.d); }
      }));
      panel.szrow.addView(sb, 1, new android.widget.LinearLayout.LayoutParams(0, dp(44), 1));
      panelSb = sb;
      // 透明度拉条：0–100%，拉的时候圆跟着变，松手记住（和大小一样，开着时打不开设置卡）
      let sa = new android.widget.SeekBar(context);
      sa.setMax(100); sa.setProgress(look.a);
      panel.altitle.setText("透明度  " + look.a + "%");
      sa.setOnSeekBarChangeListener(new android.widget.SeekBar.OnSeekBarChangeListener({
        onProgressChanged: function (bar, p, fromUser) { if (!fromUser || on) return; look.a = p; panel.altitle.setText("透明度  " + p + "%"); paint(); },
        onStartTrackingTouch: function (bar) {},
        onStopTrackingTouch: function (bar) { store.put("look", look); L("透明度 " + look.a); }
      }));
      panel.alrow.addView(sa, 1, new android.widget.LinearLayout.LayoutParams(0, dp(44), 1));
      panelSa = sa;
      COLORS.forEach((c, i) => panel["cf" + i].on("click", () => pick(c[1])));
      panel.ok.on("click", () => closePanel());
      panel.setSize(device.width - 2 * dp(16), -2);  // rawWindow 默认占满宽，往右挪 16dp 会被切掉（11-17 实测）
      panel.setPosition(dp(16), dp(70));
    } catch (e) { L("设置打开失败 " + e); }
  });
  // 量出卡片真高以后再摆：尽量不挡方块（放方块下面或上面），而且整张卡一定在屏幕里（11-17 实测：按估算摆，完成键贴到屏幕底边）。
  setTimeout(() => ui.run(() => {
    try {
      if (!panel || !alive(panel)) return;
      let h = panel.card.getHeight(), gap = dp(12), bottom = device.height - dp(48);
      let tTop = w.getY(), tBot = tTop + w.tile.getHeight();
      let top = tBot + gap + h <= bottom ? tBot + gap : (tTop - gap - h >= dp(40) ? tTop - gap - h : bottom - h);
      panel.setPosition(dp(16), Math.max(dp(24), top));
      L("设置卡位置 " + top + " 高 " + h);
    } catch (e) { L("设置卡摆放失败 " + e); }
  }), 150);
  paint(); paintPanel();
  L("设置打开");
}
w.v.setOnTouchListener(function (v, e) {
  if (e.getActionMasked() == ME.ACTION_UP) {
    let x = e.getX(), y = e.getY();
    if (!on && x >= 0 && y >= 0 && x <= v.getWidth() && y <= v.getHeight()) openPanel();
  }
  return true;
});
setInterval(() => {}, 1000);
