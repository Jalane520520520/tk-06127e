// 一步点：司机点一下悬浮按钮 = 代他点「表情按钮 → 收藏表情第一个」。
// 只有人点才动；不读群消息、不自动点（客户 10-30：别自动抢，我们不让乱抢）。
// 按下（手指刚碰到）就触发，不等抬手。
// v0.9 提速（11-15 实测）：
//  ① 修正 v0.9：查页后重新读位置；不可把屏幕外坐标夹到边缘。tap 返回不代表已发送。
//  ② 按钮节点握在手里，每次只 refresh（1ms），失效才按 id 重找（~10ms），再不行按名字找。
//  ③ 启动时预热（找一遍、跑一遍），工作线程常驻，第一次点不再慢。
let VERSION = "0.27-diag-report";   // 0.27 = 0.25 + 每个窗口各存一份校准（不含 0.26 的自动开面板，客户 11-22 不要）
// 脚本身份：make_dist.py 打包时把整份内容的哈希前 8 位填进下面这行（直接跑源码时是空的，日志显示「源码」）。启动日志和上报都带它。必须在 diagEnv() 之前。
let BUILD = "d5478ffd";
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
let RPT_URL = "http://203.0.113.10:8791/yb/report", RPT_TK = "LOCAL-DISABLED";
let logBuf = [], logN = 0, sentN = 0, rptWant = "", rptWantAt = 0, rptOkAt = 0, rptNext = 0, rptSeq = 0;
function stamp() { let d = new Date(); return d.toTimeString().slice(0, 8) + "." + ("00" + d.getMilliseconds()).slice(-3); }
function L(s) {
  let line = stamp() + " " + s + "\n";
  try { files.append(LOG, line); } catch (e) {}
  try {
    logBuf.push(line); logN++; if (logBuf.length > 400) logBuf.shift();
    let k = /^(启动 v|诊 |已注入|无障碍已连上)/.exec(s);   // 这几种发生后 3 秒内送一次（连点合并）
    if (k) { rptWant = k[1] === "启动 v" ? "start" : k[1] === "诊 " ? "diag" : k[1] === "已注入" ? "ok" : "acc"; rptWantAt = Date.now(); }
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
function rptBody(lines, kind, lost) {
  let b = { dev: devIdGet(), ver: VERSION, build: BUILD, kind: kind, seq: ++rptSeq, lost: lost, log: lines.join("") };
  try { b.model = android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL; b.os = "Android " + android.os.Build.VERSION.RELEASE + "(sdk" + android.os.Build.VERSION.SDK_INT + ") " + android.os.Build.DISPLAY; } catch (e) {}
  try { b.wx = String(context.getPackageManager().getPackageInfo("com.tencent.mm", 0).versionName); } catch (e) { b.wx = "读不到"; }
  try { let c = context.getResources().getConfiguration(); b.font = c.fontScale; b.lang = String(c.locale); b.scr = device.width + "x" + device.height; } catch (e) {}
  try { b.win = curWin; } catch (e) {}   // 当时微信窗口上下沿（成功/失败各一份，用来对比）
  b.src = SRC;
  return b;
}
// 本机诊断版：自动回传线程关闭。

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
  let out = [], r = dNative("root.active", () => svc.getRootInActiveWindow());
  if (r && String(r.getPackageName()) == MM) return [r];
  try { let ws = svc.getWindows(); for (let i = 0; i < ws.size(); i++) { let x = ws.get(i).getRoot(); if (x && String(x.getPackageName()) == MM) out.push(x); } } catch (e) {}
  return out;
}
function byId(key, re) {
  if (!ids[key]) return null;
  let rs = roots();
  for (let i = 0; i < rs.length; i++) {
    let l = dNative("node.byId", () => rs[i].findAccessibilityNodeInfosByViewId(ids[key]));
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
function rectOf(n) { let r = new Rect(); dNative("node.bounds", () => n.getBoundsInScreen(r)); return r; }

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
  try { let ar = dNative("root.active", () => svc.getRootInActiveWindow()); front = ar ? String(ar.getPackageName()) : "无"; } catch (e) {}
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
  if (held && dNative("held.refresh", () => held.refresh()) && RE_BTN_ANY.test(desc(held)) && dNative("held.visible", () => held.isVisibleToUser())) { r.btn = "握"; return held; }
  let n = byId("btn", RE_BTN_ANY); r.btn = "id";
  if (!n && !(cheap && ids.btn)) { n = byDesc("btn", RE_BTN_ANY); r.btn = "名"; }   // 后台巡查只用快的 id 找
  held = n;
  return n;
}

// 校准：面板停稳时，收藏第一个表情 = 「管理」格子右边一格。记下它相对按钮上沿的位置。
let caches = store.get("cache3", {});    // v0.27：{"窗口上沿,下沿": 那个窗口的校准}，最多 8 个
let cache = store.get("cache2", null);   // 当前窗口那份 {x, dy, cTop, cBot, win}
if (cache && cache.win && !caches[cache.win]) caches[cache.win] = cache;   // 从 0.25 升级：旧的那份不丢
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

function act(t0, dry) {
  let r = { t0: t0 };
  try {
    if (!svcOk()) return fin(r, "无障碍断开，没点");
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
        if (dNative("button.refresh", () => b.refresh()) && rectOf(b).top === t && (!cache || !heldManage)) calibrate(t);
      }
      return fin(r, cache ? "预热_已有校准" : "预热_需打开收藏面板准备");
    }
    let x, y;
    if (RE_STICKER_BTN.test(desc(b))) {
      // 面板没开：点开它，然后盯着按钮往上走；表情一露出来就点
      // 开面板方式：按「面板真开始动」诊断后选定（store openMode），默认无障碍点击
      if (OPEN_MODE === "press") press(br.centerX(), br.centerY(), 1);
      else if (!dNative("button.action", () => b.performAction(16))) return fin(r, "开面板失败");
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
        if (!dNative("button.refresh", () => b.refresh())) return fin(r, "按钮失效，没点");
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
    dNative("sticker.press", () => press(x, y, 1));
    r.t5 = now();
    r.xy = x + "," + y + " " + r.how;
    return fin(r, "已注入_未验证发送");
  } catch (e) { return fin(r, "出错 " + e); }
}
function fin(r, res) {
  dMark("act.result", undefined, "event=" + r.t0 + " reason=" + (String(res).indexOf("出错") === 0 ? "出错" : String(res)));
  let d = (k) => (r[k] ? r[k] - r.t0 : "-");
  L(res + " 起点" + r.t0 + " 总" + ((r.t5 || now()) - r.t0) + "ms 找按钮" + d("t1") + "(" + r.btn + ") 点按钮" + d("t2") + " 开始动" + d("tm") + " 查页" + d("tc") + " 点表情前" + d("t3") + " 校准" + d("t4") + " 点表情" + d("t5") + " 点在" + r.xy + (r.note ? " " + r.note : "") + (r.tr ? " 轨迹 " + r.tr : ""));
  busy = false;
  return res;
}

// Disk-backed diagnostic batches. One writer and one uploader; no sending logic.
// io uses basenames inside one dedicated directory, never arbitrary paths.
function createDiagnosticSpool(io, meta, limits) {
  limits = limits || {};
  var maxBytes = limits.maxBytes || 2000000, maxBatch = limits.maxBatchBytes || 120000;
  var seq = 0, writing = null;
  if (!/^[a-zA-Z0-9_-]+$/.test(meta.session)) throw Error('session');
  function valid(b) {
    return b && typeof b.log === 'string' && typeof b.session === 'string' &&
      /^[a-z0-9]{8,32}$/.test(b.dev) && typeof b.build === 'string' &&
      typeof b.ver === 'string' && b.seq > 0;
  }
  function pending() { return io.list().filter(function(n){return /\.json$/.test(n);}).sort(); }
  // A complete temporary file left before rename is recoverable. Incomplete files stay visible.
  io.list().filter(function(n){return /\.tmp$/.test(n);}).forEach(function(n){
    try {
      var b = JSON.parse(io.read(n)), dest = n.slice(0,-4) + '.json';
      if (valid(b) && io.list().indexOf(dest) < 0) io.rename(n,dest);
    } catch(ignored) {}
  });
  io.list().forEach(function(n){
    try { var b=JSON.parse(io.read(n)); if(b.session===meta.session)seq=Math.max(seq,Number(b.seq)||0); }catch(ignored){}
  });
  function add(log, lost) {
    var b = {};
    Object.keys(meta).forEach(function(k){b[k]=meta[k];});
    b.seq=writing ? writing.seq : seq+1; b.kind='diagnostic'; b.lost=lost; b.log=log;
    var text=JSON.stringify(b);
    // Conservative UTF-8 bound (each UTF-16 code unit needs at most 3 bytes).
    if(text.length*3>maxBatch)throw Error('batch oversized');
    var base=meta.session+'_'+('0000000000'+b.seq).slice(-10);
    var names=io.list(), existing=names.indexOf(base+'.tmp')>=0;
    if(names.indexOf(base+'.json')>=0 || (existing && !writing))throw Error('batch collision');
    var used=0;names.forEach(function(n){used+=io.size(n);});
    if(used-(existing?io.size(base+'.tmp'):0)+text.length*3>maxBytes)throw Error('spool full');
    // A retained writer batch retries the same slot, never fills disk with copies.
    if(!writing)writing={seq:b.seq};
    io.write(base+'.tmp',text);
    if(!io.rename(base+'.tmp',base+'.json'))throw Error('rename failed');
    seq=b.seq;writing=null;
    return {session:b.session,seq:b.seq};
  }
  function sendOne(post) {
    var names=pending(); if(!names.length)return {status:'empty'};
    var name=names[0], b;
    try {b=JSON.parse(io.read(name));if(!valid(b))throw Error('invalid');}
    catch(e){var moved=io.rename(name,name+'.bad');return {status:'corrupt',file:name,quarantined:!!moved};}
    try {
      var r=post(b);
      if(!r || r.statusCode!==200 || !r.body || r.body.ok!==true)return {status:'retry',session:b.session,seq:b.seq};
      if(!io.remove(name))return {status:'ack_remove_failed',session:b.session,seq:b.seq};
      return {status:'acked',session:b.session,seq:b.seq};
    } catch(e) {return {status:'retry',session:b.session,seq:b.seq};}
  }
  return {add:add,pending:pending,sendOne:sendOne};
}
if(typeof module!=='undefined')module.exports=createDiagnosticSpool;

// AutoX 6.6.8 adapter. Call only from recorder writer/uploader threads.
// Config is an explicit local file; no credentials embedded in this module.
function diagnosticTransport(config, meta) {
  var dir=config.dir;
  if(!dir || !config.url || !config.token)throw Error('diagnostic config incomplete');
  files.ensureDir(dir+'/batch');
  var io={
    list:function(){return files.listDir(dir);},
    read:function(n){return String(files.read(dir+'/'+n));},
    write:function(n,s){files.write(dir+'/'+n,s);},
    rename:function(a,b){return files.rename(dir+'/'+a,b);},
    remove:function(n){return files.remove(dir+'/'+n);},
    size:function(n){return Number(new java.io.File(dir+'/'+n).length());}
  };
  var spool=createDiagnosticSpool(io,meta,{maxBytes:2000000,maxBatchBytes:120000});
  function upload() {
    return spool.sendOne(function(body){
      var response=http.postJson(config.url,body,{headers:{'X-Token':config.token}});
      if(!response)return null;
      var parsed;
      try{parsed=response.body.json();}catch(ignored){parsed=null;}
      return {statusCode:Number(response.statusCode),body:parsed};
    });
  }
  function drain() {
    var outcomes=[], deadline=Date.now()+2000;
    for(var i=0;i<16 && Date.now()<deadline;i++) {
      var outcome=upload();
      if(outcome.status==='empty')break;
      outcomes.push(outcome);
      if(outcome.status!=='acked' && !(outcome.status==='corrupt' && outcome.quarantined))break;
    }
    return outcomes;
  }
  // Deadline limits work between requests, not an already-blocked HTTP request.
  return {save:function(text,lost){return spool.add(text,lost);},upload:upload,drain:drain,pending:spool.pending};
}

let DSession = String(Date.now()) + "-" + Math.floor(Math.random() * 1000000000);
let DConfig = JSON.parse(String(files.read("/sdcard/Download/yibudian_diag_config.json")));
let DTransport = diagnosticTransport(DConfig, {dev:devIdGet(), ver:VERSION, build:BUILD, session:DSession, model:android.os.Build.MODEL});
threads.start(function () {
  while (true) {
    sleep(3000);
    try {
      let outcomes = DTransport.drain();
      if (outcomes.length) files.append("/sdcard/Download/yibudian_diag_upload.log", JSON.stringify(outcomes) + "\n");
    } catch(ignored) {}
  }
});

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
        DTransport.save(pending.join("\n") + "\n" + now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\n", lost);
        for (let i = 0; i < pending.length; i++) DN.decrementAndGet();
        pending.length = 0;
        lastLost = lost;
        writeErrors = 0;
      } catch (ignored) { writeErrors++; }
    }
  }
});
dMark("anchor", undefined, "wall=" + Date.now());

roots = dWrap("roots", roots, false);
byId = dWrap("byId", byId, false);
byDesc = dWrap("byDesc", byDesc, false);
getBtn = dWrap("getBtn", getBtn, false);
rectOf = dWrap("rectOf", rectOf, false);
desc = dWrap("desc", desc, false);
checkWin = dWrap("checkWin", checkWin, false);
customShown = dWrap("customShown", customShown, false);
calibrate = dWrap("calibrate", calibrate, false);
countNodes = dWrap("countNodes", countNodes, false);
diagWhy = dWrap("diagWhy", diagWhy, false);
act = dWrap("act", act, true);
// ---- 常驻工作线程：按下就把时间丢进队列，不用每次新开线程 ----
let Q = new java.util.concurrent.LinkedBlockingQueue();
threads.start(function () {
  while (true) { let t0 = Q.take(); act(t0, false); }
});
// 预热：把找按钮、读位置这些路径先跑一遍（不点任何东西）
threads.start(function () { sleep(300); for (let i = 0; i < 3; i++) { act(now(), true); sleep(50); } });
// 后台每秒看一眼：握住的按钮失效（换了聊天）就提前找好，点的时候不用找
let prepTop = null;
let offTicks = 0;
setInterval(dWrap("background", () => {   // 无障碍连续 1 秒以上没连上才亮提示（华为切 App 会短暂断开，不算）；连回来就撤
  try {
    if (on && !svcOk()) { if (++offTicks >= 2 && !accOff) { accOff = true; paint(); L("权限被关_提示 无障碍断开超过1秒"); } }
    else { offTicks = 0; if (accOff) { accOff = false; paint(); L("权限已连上_提示撤掉"); } }
    if (diagShown && now() >= diagUntil) { diagShown = false; paint(); }
    // v0.24：开着时，微信窗口连续 1.5 秒只有 1 个节点 = 微信没把界面交出来 → 亮「开辅助」，第一次还弹一个说明
    if (on && svcOk()) {
      let rs = roots();
      if (rs.length) {
        let nn = countNodes(rs[0], 3);
        if (nn <= 1) {
          if (++blindTicks >= 3 && !noRead) { noRead = true; paint(); L("微信读不到_提示 窗口节点数=" + nn + " 辅助服务=" + (helperOn() ? "已开" : "没开")); askHelper(); }
        } else { blindTicks = 0; if (noRead) { noRead = false; paint(); L("微信已可读_提示撤掉 窗口节点数>=" + nn); } }
      }
    }
  } catch (e) {}
  if (busy || !on) return;
  try {
    let r = {}, b = getBtn(r, true);
    if (!b || RE_STICKER_BTN.test(desc(b))) { prepTop = null; return; }
    let t = rectOf(b).top;
    checkWin(b, null);
    if (prepTop === t && (!cache || !heldManage)) {
      calibrate(t); L(cache ? "准备完成_下次无需校准" : "准备未找到收藏表情");
    }
    prepTop = t;
  } catch (e) {}
}, true), 500);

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
    if (lit) box(w.b, fa(look.color, 0.55), fa(INK.charcoal, 0.25), 1, "oval");
    else box(w.b, fa(INK.paper, 0.55), fa(INK.charcoal, 0.25), 1, "oval");
    w.b.setTextColor(col(lit ? fa(onText(look.color), 0.75) : fa(INK.charcoal, 0.45)));
    let dg = !accOff && on && !preview && now() < diagUntil;   // v0.21：点了找不到表情键 → 圆上红字 6 秒
    let nr = !accOff && noRead && on && !preview;   // v0.24
    let warn = (accOff && on && !preview) || dg || nr;
    if (warn) box(w.b, fa("#B3261E", 0.8), fa(INK.charcoal, 0.25), 1, "oval");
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
    dMark("touch.entry", undefined, "event=" + e.getEventTime());
    if (!inCircle(v, e)) { dMark("touch.drop.outside", undefined, "event=" + e.getEventTime()); L("圆外不发"); return false; }
    if (on && !svcOk()) { dMark("touch.drop.accessibility", undefined, "event=" + e.getEventTime());   // 无障碍被关：不发；第一下亮提示，提示亮着再点就去设置
      if (accOff) openAccSettings(); else { accOff = true; paint(); L("权限被关_提示 无障碍没开，0张发出"); }
      return true;
    }
    if (on && noRead) { dMark("touch.drop.unreadable", undefined, "event=" + e.getEventTime()); L("微信读不到_点圆去无障碍设置"); openAccSettings(); return true; }   // v0.24
    downX = e.getRawX(); downY = e.getRawY(); wx = w.getX(); wy = w.getY(); dragged = false;
    if (on && !busy) { busy = true; dMark("touch.accept", undefined, "event=" + e.getEventTime()); Q.offer(e.getEventTime()); }
    else { dMark(on ? "touch.drop.busy" : "touch.drop.stopped", undefined, "event=" + e.getEventTime()); }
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
