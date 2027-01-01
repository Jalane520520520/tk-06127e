// 假手机：把整份 main.js 原样跑起来（不切片），给集成测试和功能测试用。
// 假的部分：Android/AutoX 接口、微信界面（聊天、表情面板、分屏）、悬浮窗、服务器、时钟。真的部分：main.js、panel_geometry.js 的每一行。
// 限制：线程是轮流跑的，不是同时跑；读屏不耗时。真机上的时序要靠手机上的端到端验证。
'use strict';
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');

const MAIN = process.env.YB_MAIN || path.join(__dirname, 'main.js');
const MM = 'com.tencent.mm';
const LOG = '/sdcard/Download/yibudian.log';
const EPOCH = Date.UTC(2026, 11, 5, 2, 0, 0);
const DENSITY = 3;
const STOP = Symbol('停一轮');

// 界面 XML 换成同样长度的编号，行号和字符位置不变，覆盖率才对得上原文件
function load() {
  const raw = fs.readFileSync(MAIN, 'utf8');
  const layouts = [];
  const code = raw.replace(/(rawWindow\(\n)([\s\S]*?<\/vertical>)(?=\n\s*\);)/g, (_, head, xml) => {
    layouts.push([...xml.matchAll(/id="(\w+)"/g)].map((m) => m[1]));
    return head + String(layouts.length - 1) + xml.slice(1).replace(/[^\n]/g, ' ');
  });
  return { script: new vm.Script(code, { filename: pathToFileURL(MAIN).href }), layouts };
}
const LOADED = load();

class Rect {
  constructor(l, t, r, b) {
    this.set(l || 0, t || 0, r || 0, b || 0);
  }
  set(l, t, r, b) {
    Object.assign(this, { left: l, top: t, right: r, bottom: b });
  }
  width() {
    return this.right - this.left;
  }
  height() {
    return this.bottom - this.top;
  }
  centerX() {
    return Math.round((this.left + this.right) / 2);
  }
  centerY() {
    return Math.round((this.top + this.bottom) / 2);
  }
}
const inside = (r, x, y) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
const list = (a) => ({ size: () => a.length, get: (i) => a[i] });

function createPhone(opts = {}) {
  // disk 跨「重启」保留：日志文件和 storages
  const disk = opts.disk || { files: {}, kv: {} };
  const s = {
    clock: 100000,
    front: MM,
    page: 'chat',
    win: [0, 2340],
    zh: true,
    labels: null,
    panel: false,
    openedAt: 0,
    onPanel: null, // 面板刚开始开 / 关时做点别的（比如司机按了停止）
    tab: 'custom',
    stickers: ['车牌', '别的图'],
    sent: [],
    presses: [],
    posts: [],
    status: 200,
    a11y: true,
    blind: false,
    dialogs: [],
    dialogBodies: [],
    a11yList: 'pkg/x', // 系统里开着的无障碍服务（Settings.Secure enabled_accessibility_services）
    sdk: 31,
    te: false, // 系统触摸浏览开着：注入的点按只变成悬停，点不到（9X 12-22 实测 3/3）
    accClicks: [],
    chatReadyAt: 0,
    appearMs: 0, // 点到表情后多久聊天里才多出这一条（真微信 ≥100ms）
    drop: false, // 点到了表情但聊天里没多出来
    dialogAnswer: false,
    intents: [],
    exited: false,
    windows: [],
    title: '群聊', // 聊天页顶上的标题（远程「测试发送」只在文件传输助手里发）
    remote: { on: false, queue: [], results: [], polls: [], tokens: [] }, // 我们服务器上的远程线
    shotAllow: true, // 司机在安卓「允许截图」框里点允许
    shotAsks: 0,
    launched: [], // app.launchPackage 打开过的包
    gitee: { statusCode: 200, body: 'let VERSION = "0.99";\n' }, // Gitee 上的 main.js（remote reload 下载）
    gets: [], // http.get 的网址
    execs: [], // engines.execScript 启动过的脚本
    backs: 0, // back() 按了几次
    swipes: [],
  };
  const name = (zh, en) => (s.zh ? zh : en);
  const shown = () => s.front === MM;

  // ---- 微信界面 ----
  const H = () => s.win[1] - s.win[0];
  const panelH = () => Math.min(800, Math.round(H() * 0.42));
  const progress = () => (s.panel ? Math.max(0, Math.min(1, (s.clock - s.openedAt - 60) / 200)) : 0);
  const btnTop = () => Math.round(s.win[1] - 150 - progress() * panelH());
  const cell = (i) => [40 + i * 250, btnTop() + 150, 290 + i * 250, btnTop() + 370]; // 0 = 管理格，1.. = 表情
  const node = (o) => {
    const n = {
      kids: () => [],
      desc: () => '',
      text: () => '',
      rect: () => [0, s.win[0], 1080, s.win[1]],
      cls: 'android.view.View',
      id: '',
      alive: () => shown(),
      click: false,
      ...o,
    };
    Object.assign(n, {
      getContentDescription: () => n.desc() || null,
      getText: () => n.text() || null,
      getClassName: () => n.cls,
      getPackageName: () => n.pkg || MM,
      getViewIdResourceName: () => n.id,
      getChildCount: () => n.kids().length,
      getChild: (i) => n.kids()[i],
      getParent: () => n.parent || null,
      getBoundsInScreen: (r) => r.set(...n.rect()),
      getWindow: () => ({ getBoundsInScreen: (r) => r.set(0, s.win[0], 1080, s.win[1]) }),
      getCollectionInfo: () => (n.rows ? { getRowCount: () => n.rows.length } : null),
      isVisibleToUser: () => n.alive(),
      isClickable: () => n.click,
      refresh: () => n.alive(),
      equals: (x) => x === n,
      performAction: (a) => (a === 16 && n.onClick ? (n.onClick(), true) : false),
      findAccessibilityNodeInfosByViewId: (id) => list(walk(n).filter((x) => x.id === id)),
    });
    return n;
  };
  const walk = (n) => [n, ...n.kids().flatMap(walk)];
  const togglePanel = () => {
    s.panel = !s.panel;
    s.openedAt = s.clock;
    if (s.onPanel) s.onPanel();
  };
  const chatPage = () => shown() && s.page === 'chat';
  // 换群（0.31）：旧群的按钮、聊天列表失效，新群的是新节点；新群界面 s.chatReadyAt 之后才出来
  let gen = 0;
  const live = (g) => () => chatPage() && g === gen && s.clock >= s.chatReadyAt;
  const makeButton = (g) =>
    node({
      cls: 'android.widget.ImageButton',
      id: MM + ':id/btn',
      desc: () => (s.labels ? s.labels.button : s.panel ? name('键盘', 'Keyboard') : name('表情', 'Stickers')),
      rect: () => [900, btnTop(), 1000, btnTop() + 100],
      alive: live(g),
      click: true,
      onClick: togglePanel,
    });
  let button = makeButton(0);
  const manageCell = node({ rect: () => cell(0), alive: () => chatPage() && s.panel && s.tab === 'custom' });
  const manage = node({
    id: MM + ':id/manage',
    desc: () => name('管理我添加的单个表情', 'Manage Custom Stickers'),
    rect: () => {
      const c = cell(0);
      return [c[0] + 25, c[1] + 10, c[2] - 25, c[3] - 10];
    },
    alive: manageCell.alive,
    parent: manageCell,
  });
  manageCell.kids = () => [manage];
  const tabRect = () => [300, s.win[1] - 100, 420, s.win[1] - 30];
  const tab = node({
    id: MM + ':id/tab',
    desc: () => name('添加的单个表情', 'Custom Stickers'),
    rect: tabRect,
    alive: () => chatPage() && s.panel,
    click: true,
    onClick: () => {
      s.accClicks.push('tab');
      s.tab = 'custom';
    },
  });
  // 表情格（无障碍点击也能发，和真微信一样：9X 12-22 21:55 实测发出 1 张）
  const sendSticker = (i) => {
    if (s.drop) return;
    s.sent.push(s.stickers[i - 1]);
    const r = row('我');
    r.at = s.clock + s.appearMs;
    rows.push(r);
  };
  const stickerCells = [1, 2, 3].map((i) =>
    node({
      rect: () => cell(i),
      alive: () => chatPage() && s.panel && s.tab === 'custom' && i <= s.stickers.length,
      click: true,
      onClick: () => {
        s.accClicks.push('sticker' + i);
        sendSticker(i);
      },
    }),
  );
  let rows = [];
  const row = (who) => {
    const avatar = node({ desc: () => who + '头像', rect: () => (who === '我' ? [950, 500, 1050, 600] : [30, 500, 130, 600]) });
    const mark = [];
    const r = node({ kids: () => [avatar, node({}), ...mark] });
    r.mark = mark;
    return r;
  };
  rows.push(row('他'));
  const shownRows = (rs) => rs.filter((r) => !(r.at > s.clock));
  const makeList = (g, rs) =>
    node({
      cls: 'androidx.recyclerview.widget.RecyclerView',
      rect: () => [0, s.win[0] + 100, 1080, btnTop() - 20],
      kids: () => shownRows(rs).slice(-5),
      alive: live(g),
      rows: {
        get length() {
          return shownRows(rs).length;
        },
      },
    });
  let chatList = makeList(0, rows);
  const openChat = (n, ms) => {
    gen++;
    s.panel = false;
    s.chatReadyAt = s.clock + (ms || 0);
    rows = [];
    for (let i = 0; i < (n || 3); i++) rows.push(row('他'));
    button = makeButton(gen);
    chatList = makeList(gen, rows);
  };
  const titleNode = node({ cls: 'android.widget.TextView', text: () => s.title, rect: () => [200, s.win[0] + 60, 800, s.win[0] + 160] });
  const root = node({
    cls: 'android.widget.FrameLayout',
    kids: () => {
      if (s.blind) return [];
      if (s.page !== 'chat') return [node({ desc: () => '通讯录' })];
      if (s.clock < s.chatReadyAt) return [];
      return [
        titleNode,
        chatList,
        node({ cls: 'android.widget.EditText' }),
        button,
        ...(s.panel ? [tab] : []),
        ...(manage.alive() ? [manageCell] : []),
        ...stickerCells.filter((c) => c.alive()),
      ];
    },
  });
  const otherRoot = node({ pkg: 'com.huawei.calculator', alive: () => true });
  const roots = () => (shown() ? root : otherRoot);
  const service = {
    getRootInActiveWindow: () => roots(),
    getWindows: () =>
      list([
        {
          getRoot: () => roots(),
          getBoundsInScreen: (r) => r.set(0, s.win[0], 1080, s.win[1]),
          getType: () => 1,
          isActive: () => true,
          isFocused: () => true,
        },
      ]),
    getServiceInfo: () => ({ flags: 0x42, getCapabilities: () => 33 }),
  };

  // 手指点在屏幕上
  function press(x, y) {
    s.presses.push({ x, y, t: s.clock, front: s.front, win: [...s.win] });
    if (s.te) return true; // 触摸浏览开着：注入的点按变成悬停，什么都没点到
    if (!chatPage() || y < s.win[0] || y > s.win[1]) return true;
    if (inside(button.rect(), x, y)) togglePanel();
    else if (s.panel && inside(tabRect(), x, y)) s.tab = 'custom';
    else if (s.panel && s.tab === 'custom') for (let i = 1; i <= Math.min(3, s.stickers.length); i++) if (inside(cell(i), x, y)) sendSticker(i);
    return true;
  }

  // ---- 悬浮窗 ----
  function view() {
    const v = {
      text: '',
      width: 0,
      height: 0,
      visibility: 0,
      children: [],
      handlers: {},
      setText: (t) => (v.text = String(t)),
      setTextColor: (c) => (v.color = c),
      setTextSize() {},
      setTypeface() {},
      setBackground: (b) => (v.background = b),
      setVisibility: (x) => (v.visibility = x),
      setOnTouchListener: (f) => (v.touch = f),
      getLayoutParams: () => ({ width: v.width, height: v.height }),
      setLayoutParams: (lp) => Object.assign(v, { width: lp.width, height: lp.height }),
      getWidth: () => v.width || 216,
      getHeight: () => v.height || 216,
      isAttachedToWindow: () => true,
      addView: (child) => v.children.push(child),
      on: (e, f) => (v.handlers[e] = f),
    };
    return v;
  }
  function rawWindow(index) {
    const win = { x: 0, y: 0, closed: false, kind: index === 0 ? 'tile' : 'panel' };
    for (const id of LOADED.layouts[index]) win[id] = view();
    if (win.card) win.card.height = 900;
    Object.assign(win, {
      setPosition: (x, y) => Object.assign(win, { x, y }),
      getX: () => win.x,
      getY: () => win.y,
      setSize() {},
      setTouchable() {},
      close: () => (win.closed = true),
    });
    if (win.tile) Object.defineProperty(win, 'tile', { value: Object.assign(view(), { getWidth: () => 240, getHeight: () => 420 }) });
    s.windows.push(win);
    return win;
  }

  // ---- 线程、定时器、时钟 ----
  const threads = [];
  const intervals = [];
  const timeouts = [];
  let allowed = Infinity;
  let spins = 0; // 一轮里只查队列、从不 sleep = 线程在空转
  const sleep = (ms) => {
    if (allowed-- <= 0) throw STOP;
    s.clock += ms;
  };
  const turn = (fn, sleeps) => {
    allowed = sleeps;
    spins = 0;
    try {
      fn();
    } catch (e) {
      if (e !== STOP) throw e;
    } finally {
      allowed = Infinity;
    }
  };
  class Queue {
    constructor() {
      this.a = [];
    }
    add(x) {
      this.a.push(x);
    }
    offer(x) {
      this.a.push(x);
      return true;
    }
    poll() {
      return this.a.length ? this.a.shift() : null;
    }
    take() {
      if (!this.a.length) throw STOP;
      return this.a.shift();
    }
    isEmpty() {
      if (++spins > 10000) throw new Error('线程空转：循环里一次都不 sleep');
      return !this.a.length;
    }
  }
  class FakeDate extends Date {
    constructor(...a) {
      super(...(a.length ? a : [EPOCH + s.clock]));
    }
    static now() {
      return EPOCH + s.clock;
    }
  }
  class Paintable {
    setColor(c) {
      this.color = c;
    }
    setStroke(width, color) {
      this.stroke = color;
    }
    setShape() {}
    setCornerRadius() {}
  }
  Paintable.OVAL = 1;
  class SeekBar {
    setMax(m) {
      this.max = m;
    }
    setProgress(p) {
      this.progress = p;
    }
    setProgressTintList() {}
    setThumbTintList() {}
    setOnSeekBarChangeListener(l) {
      this.listener = l;
    }
  }
  SeekBar.OnSeekBarChangeListener = function (o) {
    return o;
  };
  const events = {};
  const ctx = {
    console: { setGlobalLogConfig() {}, log: console.log },
    require: createRequire(MAIN),
    Date: FakeDate,
    sleep,
    press,
    swipe: (...a) => (s.swipes.push(a), true),
    back: () => (s.backs++, true),
    app: { launchPackage: (pkg) => (s.launched.push(pkg), true) },
    images: {
      requestScreenCapture: () => (s.shotAsks++, s.shotAllow),
      captureScreen: () => ({ getWidth: () => 1080, getHeight: () => 2340, getBitmap: () => ({ w: 1080, h: 2340 }) }),
      // 一步点 APK 里没有打包 OpenCV：images.scale / findImage 等一调用就 UnsatisfiedLinkError（9X 12-29 logcat），远程线程跟着死
      scale: () => {
        throw new Error('java.lang.UnsatisfiedLinkError: No implementation found for long org.opencv.core.Mat.n_Mat()');
      },
    },
    exit: () => (s.exited = true),
    setInterval: (fn, ms) => intervals.push({ fn, ms, next: s.clock + ms }),
    setTimeout: (fn, ms) => timeouts.push({ fn, at: s.clock + ms }),
    threads: { start: (fn) => threads.push(fn) },
    java: {
      util: { concurrent: { ConcurrentLinkedQueue: Queue, LinkedBlockingQueue: Queue } },
      io: {
        ByteArrayOutputStream: class {
          toByteArray() {
            return this.data;
          }
        },
      },
    },
    storages: {
      create: () => ({
        get: (k, d) => (k in disk.kv ? JSON.parse(disk.kv[k]) : d),
        put: (k, v) => (disk.kv[k] = JSON.stringify(v)),
      }),
    },
    files: {
      read: (p) => disk.files[p] || '',
      append: (p, text) => (disk.files[p] = (disk.files[p] || '') + text),
    },
    events: { on: (e, f) => (events[e] = f), broadcast: { emit() {}, on: (e, f) => (events[e] = f) } },
    engines: {
      myEngine: () => ({ id: 1, getSource: () => 'main' }),
      all: () => opts.otherEngines || [],
      execScript: (name, code) => s.execs.push({ name, code }),
    },
    auto: {
      waitFor() {},
      get service() {
        return s.a11y ? service : null;
      },
    },
    descMatches: (re) => ({
      packageName: () => ({ findOnce: () => (shown() ? walk(root).find((n) => re.test(n.desc())) || null : null) }),
    }),
    device: { width: 1080, height: 2340 },
    context: {
      getPackageManager: () => ({ getPackageInfo: () => ({ versionName: '8.0.60' }) }),
      getResources: () => ({
        getConfiguration: () => ({ fontScale: 1, locale: 'zh_CN' }),
        getDisplayMetrics: () => ({ density: DENSITY }),
      }),
      getContentResolver: () => ({}),
      getSystemService: (name) => (name === 'accessibility' ? { isTouchExplorationEnabled: () => s.te } : null),
      startActivity: (i) => s.intents.push(i.action),
    },
    android: {
      os: {
        SystemClock: { uptimeMillis: () => s.clock },
        Handler: class {},
        Looper: { getMainLooper: () => null },
        Build: {
          MANUFACTURER: 'HUAWEI',
          MODEL: 'FAKE',
          DISPLAY: 'fake',
          VERSION: {
            get RELEASE() {
              return s.sdk >= 31 ? '12' : '10';
            },
            get SDK_INT() {
              return s.sdk;
            },
          },
        },
      },
      view: { MotionEvent: { ACTION_DOWN: 0, ACTION_UP: 1, ACTION_MOVE: 2, ACTION_CANCEL: 3 }, View: { GONE: 8, VISIBLE: 0 } },
      graphics: {
        Rect,
        Color: { parseColor: (c) => c },
        Typeface: { MONOSPACE: 1 },
        drawable: { GradientDrawable: Paintable },
        // 截图缩小、压 jpg 用安卓自己的 Bitmap（不经 OpenCV）
        Bitmap: {
          CompressFormat: { JPEG: 'jpg' },
          createScaledBitmap: (bm, w, h) => ({
            w,
            h,
            compress(fmt, q, out) {
              out.data = `${fmt}:${q}:${w}x${h}`;
              return true;
            },
            recycle() {},
          }),
        },
      },
      util: { TypedValue: { COMPLEX_UNIT_SP: 2 }, Base64: { NO_WRAP: 2, encodeToString: (bytes) => bytes } },
      widget: { SeekBar, LinearLayout: { LayoutParams: class {} } },
      content: {
        res: { ColorStateList: { valueOf: (c) => c } },
        Intent: Object.assign(
          class {
            constructor(action) {
              this.action = action;
            }
            addFlags() {}
          },
          { FLAG_ACTIVITY_NEW_TASK: 1 },
        ),
      },
      provider: { Settings: { Secure: { getString: () => s.a11yList }, ACTION_ACCESSIBILITY_SETTINGS: 'a11y-settings' } },
    },
    floaty: { rawWindow },
    ui: { run: (f) => f() },
    dialogs: {
      confirm: (title, body) => {
        s.dialogs.push(title);
        s.dialogBodies.push(body);
        return s.dialogAnswer;
      },
    },
    http: {
      get: (url) => {
        s.gets.push(url);
        if (s.status === 'offline') throw new Error('network down');
        return { statusCode: s.gitee.statusCode, body: { string: () => s.gitee.body } };
      },
      postJson: (url, body, o) => {
        if (s.status === 'offline') throw new Error('network down');
        if (url.includes('/yb/remote/')) return remoteServer(url, body, o);
        s.posts.push({ url, body, status: s.status });
        return { statusCode: s.status };
      },
    },
  };
  // 我们的服务器上远程线那一头：开关、命令队列、收结果
  function remoteServer(url, body, o) {
    const R = s.remote;
    const reply = (code, obj) => ({ statusCode: code, body: { json: () => obj, string: () => JSON.stringify(obj) } });
    R.tokens.push((o && o.headers && o.headers['X-Token']) || '');
    if (url.endsWith('/poll')) {
      R.polls.push({ t: s.clock, dev: body.dev, url });
      return reply(200, { on: R.on, cmds: R.on ? R.queue.splice(0) : [] });
    }
    if (url.endsWith('/result')) {
      R.results.push(body);
      return reply(200, { ok: true });
    }
    return reply(404, { ok: false });
  }
  vm.createContext(ctx);
  LOADED.script.runInContext(ctx);
  // main.js 里线程的登记顺序：回传、出现时间、点击工作线程、预热，之后才是弹窗
  // refind = 0.31 换群后重找按钮；remoteLine = 0.33 远程线（只有名单里的手机才有）
  const [report, appear, worker, warmup, refind, remoteLine] = threads;
  let done = threads.length;
  turn(warmup, Infinity);

  let ticks = 0;
  function run(ms) {
    const end = s.clock + ms;
    while (s.clock < end) {
      s.clock += 20;
      ticks++;
      turn(worker, Infinity);
      turn(appear, 0);
      if (refind && ticks % 5 === 0) turn(refind, 0);
      if (remoteLine) turn(remoteLine, 0);
      if (ticks % 25 === 0) turn(report, 1);
      for (const i of intervals) if (s.clock >= i.next) ((i.next = s.clock + i.ms), i.fn());
      for (const t of timeouts.splice(0)) s.clock >= t.at ? t.fn() : timeouts.push(t);
      while (threads.length > done) turn(threads[done++], Infinity);
    }
  }

  // ---- 司机的手 ----
  const tile = () => s.windows.find((w) => w.kind === 'tile' && !w.closed);
  const panel = () => s.windows.filter((w) => w.kind === 'panel' && !w.closed).at(-1) || null;
  const touch = (v, action, x, y, raw) =>
    v.touch(v, {
      getActionMasked: () => action,
      getX: () => x,
      getY: () => y,
      getRawX: () => (raw ? raw[0] : x),
      getRawY: () => (raw ? raw[1] : y),
      getEventTime: () => s.clock,
    });
  const click = (v) => {
    touch(v, 0, v.getWidth() / 2, v.getHeight() / 2);
    touch(v, 1, v.getWidth() / 2, v.getHeight() / 2);
  };
  const user = {
    tapCircle: () => click(tile().b),
    tapCorner: () => touch(tile().b, 0, 2, 2),
    tapSwitch: () => click(tile().s),
    tapSettings: () => click(tile().v),
    drag(dx, dy) {
      const b = tile().b;
      const c = b.getWidth() / 2;
      touch(b, 0, c, c, [500, 500]);
      touch(b, 2, c, c, [500 + dx, 500 + dy]);
      touch(b, 1, c, c, [500 + dx, 500 + dy]);
    },
    // 点进另一个群：n = 新群已有几条消息，ms = 新群界面多久后出来
    openChat: (n, ms) => openChat(n, ms),
    openStickers() {
      s.panel = true;
      s.openedAt = s.clock;
    },
  };
  return {
    s,
    disk,
    run,
    user,
    tile,
    panel,
    events,
    // 最后一条自己的消息旁出现红色「重发」
    failLast: () => rows.at(-1).mark.push(node({ desc: () => '重发' })),
    circle: () => tile().b.text,
    circleRing: () => tile().b.background.stroke,
    // 终端那头：在服务器上给这台手机排一条命令，返回命令编号
    remoteCmd(cmd, ...args) {
      const id = 'c' + (s.remote.queue.length + s.remote.results.length + 1) + '_' + s.clock;
      s.remote.queue.push({ id, cmd, args });
      return id;
    },
    remoteResult: (id) => s.remote.results.find((r) => r.id === id),
    switchText: () => tile().s.text,
    log: () => disk.files[LOG] || '',
    stored: (k) => (k in disk.kv ? JSON.parse(disk.kv[k]) : undefined),
    uploaded: () =>
      s.posts
        .filter((p) => p.status === 200)
        .map((p) => p.body.log)
        .join(''),
    // 装好、打开开关、站在聊天页
    start() {
      run(500);
      if (tile().s.text === '▶ 开始') user.tapSwitch();
      run(500);
      return this;
    },
  };
}
module.exports = { createPhone, LOG };
