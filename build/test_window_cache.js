// 11-24 客户「打开群第一下卡 / 一阵一阵的」：客户在全屏(0,2832)和分屏下半(1053,2832)之间来回切，
// 0.19–0.25 校准只存一份、窗口一变就扔掉 → 每切一次，下一张走「停稳后重新校准」慢路（450–830ms，平时 ~180ms）。
// 要求：每个窗口各记一份校准；切回见过的窗口直接用，不重新校准；重开脚本后也还在。
// 跑法：node test_window_cache.js [main.js 路径]（默认同目录 main.js）
const assert = require('node:assert/strict');
const vm = require('node:vm');
const file = process.argv[2] || __dirname + '/main.js';
const src = require('fs').readFileSync(file, 'utf8');
// 真代码：从「let maxY」到「function act(」= 窗口、握按钮、校准、查页
const part = src.slice(src.indexOf('let maxY = store.get'), src.indexOf('function act('));
assert.ok(part.includes('function checkWin') && part.includes('function calibrate'), '切片没切到 checkWin/calibrate');

function phone(saved) {
  const disk = saved || {};
  let win = { top: 0, bottom: 2832 };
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
  const manage = (top) => {
    const n = { r: new Rect(100, top, 400, top + 300), refresh: () => true, getParent: () => null, desc: '添加的单个表情' };
    return n;
  };
  const ctx = {
    store: {
      get: (k, d) => (k in disk ? JSON.parse(disk[k]) : d),
      put: (k, v) => {
        disk[k] = JSON.stringify(v);
      },
    },
    Rect,
    device: { height: 2832 },
    roots: () => [],
    rectOf: (n) => n.r,
    desc: (n) => n.desc,
    RE_MANAGE: /添加的单个表情/,
    RE_BTN_ANY: /表情|键盘/,
    byId: () => null,
    byDesc: () => null,
  };
  // 按钮：窗口用 getWindow().getBoundsInScreen 读；校准时「管理」格在按钮下方 dy 处，分屏和全屏 dy 不同
  ctx.btn = {
    getWindow: () => ({
      getBoundsInScreen: (r) => {
        r.top = win.top;
        r.bottom = win.bottom;
        r.right = 1316;
      },
    }),
  };
  ctx.byId = (k) => (k === 'manage' && ctx.panelOpen ? manage(ctx.manageTop) : null);
  vm.createContext(ctx);
  vm.runInContext(part + '\n;this.api = { checkWin, calibrate, get cache() { return cache; } };', ctx);
  return {
    disk,
    api: ctx.api,
    to(top, bottom) {
      win = { top, bottom };
    },
    send() {
      const r = {};
      ctx.api.checkWin(ctx.btn, r);
      return r.note || '';
    },
    calibrate(btop, manageTop) {
      ctx.panelOpen = true;
      ctx.manageTop = manageTop;
      const c = ctx.api.calibrate(btop);
      ctx.panelOpen = false;
      return c;
    },
  };
}

const p = phone();
p.to(0, 2832);
p.send();
p.calibrate(1700, 1900); // 全屏：第一次校准
const full = p.api.cache;
assert.ok(full, '全屏校准没存上');
p.to(1053, 2832);
assert.match(p.send(), /重新校准/, '第一次进分屏应重新校准（没见过的窗口）');
assert.equal(p.api.cache, null);
p.calibrate(2200, 2350); // 分屏：第一次校准
const split = p.api.cache;
p.to(0, 2832);
const back = p.send();
assert.doesNotMatch(back, /重新校准/, '切回全屏不该重新校准，实际日志：' + back);
assert.ok(p.api.cache && p.api.cache.dy === full.dy && p.api.cache.x === full.x, '切回全屏应用全屏那份校准');
p.to(1053, 2832);
assert.doesNotMatch(p.send(), /重新校准/, '切回分屏不该重新校准');
assert.equal(p.api.cache.dy, split.dy, '切回分屏应用分屏那份校准');

// 重开脚本：两份都还在，开在哪个窗口就用哪份
const q = phone(p.disk);
q.to(0, 2832);
assert.doesNotMatch(q.send(), /重新校准/);
assert.equal(q.api.cache && q.api.cache.dy, full.dy, '重开后全屏那份丢了');
q.to(1053, 2832);
assert.doesNotMatch(q.send(), /重新校准/);
assert.equal(q.api.cache.dy, split.dy, '重开后分屏那份丢了');

// 老用户升级：只有 0.25 的 cache2，不丢
const r = phone({ cache2: JSON.stringify(Object.assign({}, full)) });
r.to(0, 2832);
r.send();
assert.equal(r.api.cache && r.api.cache.dy, full.dy, '升级后旧校准丢了');

// 分隔条拖来拖去会出很多种窗口：最多记 8 个，不无限长
const s = phone();
for (let i = 0; i < 20; i++) {
  s.to(1000 + i, 2832);
  s.send();
  s.calibrate(2200, 2350);
}
assert.ok(Object.keys(JSON.parse(s.disk.cache3 || '{}')).length <= 8, '窗口校准记太多');
console.log('PASS: 每个窗口各一份校准，来回切不重新校准，重开/升级都在');
