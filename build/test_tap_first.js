// 办法A「先点后查」（老板 12-05「OK. Agree A」「just build it」）。真代码切片 + 假手机：每次读屏耗 300ms。
// 要求：面板刚核对过是开着的 → 点之前一次屏都不读；点完才核对，核对不对只记一行、不补点；
//       状态过期/从没见过面板 → 走原来的路；忙时被丢的按下也要记一行。
// 跑法：node test_tap_first.js [main.js 路径]
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('fs').readFileSync(process.argv[2] || __dirname + '/main.js', 'utf8');
const part = src.slice(src.indexOf('let maxY = store.get'), src.indexOf('// ---- 常驻工作线程'));
assert.ok(part.includes('function act(') && part.includes('function fin('), '切片不对');

function phone() {
  const s = { clock: 10000, events: [], logs: [], expected: [], panel: true, custom: true, top: 1500, win: { top: 0, bottom: 2340 } };
  class Rect {
    constructor(l, t, r, b) {
      this.left = l || 0;
      this.top = t || 0;
      this.right = r || 0;
      this.bottom = b || 0;
    }
    width() {
      return this.right - this.left;
    }
    height() {
      return this.bottom - this.top;
    }
    centerX() {
      return (this.left + this.right) / 2;
    }
    centerY() {
      return (this.top + this.bottom) / 2;
    }
  }
  const read = (what) => {
    s.clock += s.cost || 300;
    s.events.push('read:' + what);
  };
  const btn = {
    refresh() {
      read('btn');
      return true;
    },
    isVisibleToUser: () => true,
    getWindow() {
      read('win');
      return {
        getBoundsInScreen: (r) => {
          r.top = s.win.top;
          r.bottom = s.win.bottom;
          r.right = 1080;
        },
      };
    },
  };
  const manage = {
    refresh() {
      read('manage');
      return s.panel && s.custom;
    },
    getParent: () => null,
  };
  const disk = { cache2: JSON.stringify({ x: 400, dy: 300, cTop: 150, cBot: 450, win: '0,2340' }) };
  const ctx = {
    store: {
      get: (k, d) => (k in disk ? JSON.parse(disk[k]) : d),
      put: (k, v) => {
        disk[k] = JSON.stringify(v);
      },
    },
    Rect,
    device: { height: 2340 },
    busy: true,
    now: () => s.clock,
    sleep: (ms) => {
      s.clock += ms;
    },
    press: (x, y) => {
      s.events.push('press:' + x + ',' + y);
    },
    L: (line) => s.logs.push(line),
    svcOk: () => true,
    diagWhy: () => {},
    expectAppear: () => s.expected.push(presses(s.events).length), // 记下登记时已经点了几下
    roots: () => [],
    rectOf: (n) => (n === btn ? new Rect(900, s.top, 1000, s.top + 100) : new Rect(100, s.top + 150, 300, s.top + 450)),
    desc: (n) => (n === btn ? (s.panel ? '键盘' : '表情') : '管理我添加的单个表情'),
    RE_MANAGE: /管理我添加的单个表情/,
    RE_BTN_ANY: /^(表情|键盘)$/,
    RE_STICKER_BTN: /^表情$/,
    RE_CUSTOM_TAB: /添加的单个表情/,
    byId: (k) => {
      read('find:' + k);
      return k === 'btn' ? btn : k === 'manage' && s.panel && s.custom ? manage : null;
    },
    byDesc: () => null,
    Geometry: { target: () => null },
    testPhone: false, // 0.33：名单外的手机
  };
  vm.createContext(ctx);
  vm.runInContext(part + '\n;this.api = { act, markReady, checkWin, getBtn, takeTap, opened(t) { panelOpenedAt = t; }, get ready() { return ready; } };', ctx);
  const api = ctx.api;
  return {
    s,
    api,
    ctx,
    // 后台巡查做的事：握住按钮、认窗口、记下「现在能直接点」
    seen() {
      const b = api.getBtn({}, true);
      const wr = api.checkWin(b, null);
      return api.markReady(b, wr);
    },
    send(dry) {
      s.events = [];
      s.logs = [];
      api.act(s.clock, !!dry);
      return { events: s.events.slice(), line: s.logs.join('\n') };
    },
  };
}
const presses = (e) => e.filter((x) => x.startsWith('press:'));

// 1 面板刚核对过：先点，后读
let p = phone();
assert.ok(p.seen(), '面板开着应记为可直接点');
let r = p.send();
assert.equal(r.events[0], 'press:400,1800', '第一件事应是点，实际：' + r.events.join(' '));
assert.equal(presses(r.events).length, 1);
assert.ok(r.events.length > 1, '点完要读屏核对');
assert.match(r.line, /先点后查/);
assert.match(r.line, /点后核对对/);
assert.match(r.line, /总0ms/);

// 2 紧接着再按一张：核对对了就继续直接点
r = p.send();
assert.equal(r.events[0], 'press:400,1800', '连续发应继续直接点');

// 3 面板刚被关掉：这一下照点（已告知的风险），记「不对」，不补点；下一张走原路
p = phone();
p.seen();
p.s.panel = false;
r = p.send();
assert.equal(presses(r.events).length, 1, '核对不对不能补点');
assert.match(r.line, /点后核对不对:面板不在/);
assert.equal(p.api.ready, null);

// 4 别的表情页 / 面板挪了：同样记不对
p = phone();
p.seen();
p.s.custom = false;
assert.match(p.send().line, /点后核对不对:不是添加表情页/);
p = phone();
p.seen();
p.s.top = 1400;
assert.match(p.send().line, /点后核对不对:面板挪了/);

// 5 过期 1 秒以上：走原路（先读后点）
p = phone();
p.seen();
p.s.clock += 1001;
r = p.send();
assert.ok(r.events[0].startsWith('read:'), '过期了应先读屏');
assert.doesNotMatch(r.line, /先点后查/);

// 6 从没见过面板开着 / 面板关着：不记可直接点
p = phone();
r = p.send();
assert.ok(r.events[0].startsWith('read:'));
p = phone();
p.s.panel = false;
assert.equal(p.seen(), false);
assert.equal(p.api.ready, null);

// 7 预热绝不点
p = phone();
p.seen();
r = p.send(true);
assert.equal(presses(r.events).length, 0, '预热点了');

// 7b 出现时间：每张在点之前登记一次；预热不登记
p = phone();
p.seen();
p.send();
assert.deepEqual(p.s.expected, [0], '直接点那条路要在点之前登记');
p = phone();
p.send();
assert.deepEqual(p.s.expected, [0], '原路也要在点之前登记');
p = phone();
p.seen();
p.send(true);
assert.deepEqual(p.s.expected, [], '预热不登记');

// 8 忙时的按下（老板 12-05：面板没开时连点两下只出一张）：不丢，排队
const touch = src.slice(src.indexOf('function inCircle('), src.indexOf('// 开关条'));
const logs = [],
  queued = [];
const ctx = {
  w: {
    b: {
      setOnTouchListener(f) {
        ctx.on_touch = f;
      },
    },
  },
  ME: { ACTION_DOWN: 0, ACTION_MOVE: 2, ACTION_UP: 1, ACTION_CANCEL: 3 },
  on: true,
  busy: true,
  noRead: false,
  accOff: false,
  svcOk: () => true,
  L: (l) => logs.push(l),
  Q: { offer: (t) => queued.push(t) },
};
ctx.w.getX = () => 0;
ctx.w.getY = () => 0;
vm.createContext(ctx);
vm.runInContext(touch, ctx);
const ev = { getActionMasked: () => 0, getX: () => 50, getY: () => 50, getRawX: () => 0, getRawY: () => 0, getEventTime: () => 777 };
ctx.on_touch({ getWidth: () => 100, getHeight: () => 100 }, ev);
assert.deepEqual(queued, [777], '忙时的按下应排队');
assert.deepEqual(logs, ['排队_上一张做完就发 起点777']);
ctx.on = false;
ctx.on_touch({ getWidth: () => 100, getHeight: () => 100 }, ev);
assert.equal(queued.length, 1, '停着不能排');

// 9 排到的按下：照发；等超过 1 秒的不发；已经点了停止的不发
p = phone();
p.seen();
p.ctx.on = true;
p.s.events = [];
p.s.logs = [];
p.api.takeTap(p.s.clock - 900);
assert.equal(presses(p.s.events).length, 1, '排了0.9秒应发');
p = phone();
p.seen();
p.ctx.on = true;
p.s.events = [];
p.s.logs = [];
p.api.takeTap(p.s.clock - 1001);
assert.equal(presses(p.s.events).length, 0);
assert.match(p.s.logs.join(), /等太久没发/);
assert.equal(p.ctx.busy, false);
p = phone();
p.seen();
p.ctx.on = false;
p.s.events = [];
p.api.takeTap(p.s.clock);
assert.equal(presses(p.s.events).length, 0, '停止后排着的不能发');
assert.equal(p.ctx.busy, false);

// 10 刚用「开面板」发过一张，面板还在滑：下一张要等按钮停住再算点位
p = phone();
let tops = [1560, 1540, 1520, 1500]; // 按钮还在往上走，最后停在 1500
const rect = p.ctx.rectOf;
p.ctx.rectOf = (n) => {
  const r = rect(n);
  if (r.left === 900) r.top = tops.length > 1 ? tops.shift() : tops[0];
  return r;
};
p.s.cost = 5;
p.api.opened(p.s.clock);
r = p.send();
assert.deepEqual(presses(r.events), ['press:400,1800'], '应按停稳后的位置点，实际 ' + presses(r.events));

// 11 点击调用返回 false：日志写出来
p = phone();
p.seen();
p.ctx.press = () => false;
assert.match(p.send().line, /press返回false/);
// 12 点位低于微信窗口底边：不点
p = phone();
p.s.top = 2100;
r = p.send();
assert.equal(presses(r.events).length, 0, '超出窗口底边也点了');
assert.match(r.line, /坐标不安全/);

// 13 面板没开、滑上来的是别的表情页：不点（右页照发，作对照）
const slide = (custom) => {
  const p = phone();
  p.s.panel = false;
  p.s.custom = custom;
  p.s.cost = 5;
  p.api.getBtn({}, true).performAction = () => {
    p.s.panel = true;
    return true;
  };
  let top = 2000;
  const rect = p.ctx.rectOf;
  p.ctx.rectOf = (n) => {
    const r = rect(n);
    if (r.left === 900) {
      r.top = top;
      top = Math.max(1500, top - 60);
    }
    return r;
  };
  p.ctx.Geometry.target = () => ({ x: 400, y: 1800 });
  return presses(p.send().events).length;
};
assert.equal(slide(true), 1, '对照：添加表情页应发');
assert.equal(slide(false), 0, '别的表情页也点了');

// 14 无障碍关着：不排队；提示亮着再点去设置。15 圆外（方框角上）不发
function tap(over, xy) {
  const out = { queued: [], settings: 0 };
  const c = {
    w: {
      b: {
        setOnTouchListener(f) {
          out.f = f;
        },
      },
      getX: () => 0,
      getY: () => 0,
    },
    ME: { ACTION_DOWN: 0, ACTION_MOVE: 2, ACTION_UP: 1, ACTION_CANCEL: 3 },
    on: true,
    busy: false,
    noRead: false,
    accOff: false,
    svcOk: () => true,
    paint() {},
    openAccSettings: () => out.settings++,
    L() {},
    Q: { offer: (t) => out.queued.push(t) },
    ...over,
  };
  vm.createContext(c);
  vm.runInContext(touch, c);
  out.f(
    { getWidth: () => 100, getHeight: () => 100 },
    { getActionMasked: () => 0, getX: () => xy, getY: () => xy, getRawX: () => 0, getRawY: () => 0, getEventTime: () => 7 },
  );
  return out;
}
assert.equal(tap({ svcOk: () => false }, 50).queued.length, 0, '无障碍关了也发');
assert.equal(tap({ svcOk: () => false, accOff: true }, 50).settings, 1);
assert.equal(tap({}, 2).queued.length, 0, '圆外也发');
assert.equal(tap({}, 50).queued.length, 1);
console.log('PASS: 面板刚核对过先点后查；过期/没见过走原路；不补点；预热不点；忙时排队不丢；等超过1秒/已停止不发；开面板后等停稳；点击返回false有记录');
