// 日志修复（老板 12-05「We should fix the log ability」「go」）。真代码切片 + 假手机。
// 要求：①记表情出现时间 / 发送失败；②没传成、重启前没传的行下次补传；③时间带日期；④失败行也快传。
// 跑法：node test_log.js [main.js 路径]
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('fs').readFileSync(process.argv[2] || __dirname + '/main.js', 'utf8');
function slice(from, to) {
  const a = src.indexOf(from),
    b = src.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, '找不到代码段：' + from);
  return src.slice(a, b);
}

// ---- ③ 时间带日期，且服务器检查脚本按行首认的「时:分:秒.毫秒」和「^\S+ 诊 」不能坏
function logCtx() {
  const c = { out: [], LOG: 'log', rptWant: '', rptWantAt: 0, remoteSending: null, files: { append: (p, s) => c.out.push(s) } };
  vm.createContext(c);
  vm.runInContext(slice('function stamp()', '// 这份脚本是 loader') + ';this.L=L;this.stamp=stamp;', c);
  return c;
}
let c = logCtx();
assert.match(c.stamp(), /^\d\d:\d\d:\d\d\.\d{3}\/\d\d-\d\d$/, '时间应带日期');
c.L('诊 前台');
assert.match(c.out[0], /^\S+ 诊 /);

// ---- ④ 失败行也算「马上送」，成功行不能把它盖掉；预热不算
for (const line of ['不在聊天页 起点1', '面板没出来 起点1', '没看到出现 起点1', '发送失败 起点1', '等太久没发 起点1', '出错 x']) {
  c = logCtx();
  c.L(line);
  assert.equal(c.rptWant, 'fail', line);
}
c.L('已注入_未验证发送 起点2');
assert.equal(c.rptWant, 'fail', '成功行不能把失败盖掉');
c = logCtx();
c.L('预热_不在聊天页 起点1');
assert.equal(c.rptWant, '');

// ---- 上报编号：服务器上老文件夹已满（每台 5MB），0.30 起用「老编号+g2」另开一个，仍认得出是哪台
{
  const c = { VERSION: '0.30', BUILD: 'b', SRC: 's', rptSeq: 0, curWin: '', store: { get: () => '2b31454ad77b', put() {} } };
  vm.createContext(c);
  vm.runInContext(slice('function devIdGet()', '// ---- 回传（0.30）') + ';this.body=rptBody;', c);
  const dev = c.body(['x\n'], 'start', 0).dev;
  assert.equal(dev, '2b31454ad77bg2', '应上报到新文件夹');
  assert.match(dev, /^[a-z0-9]{8,32}$/, '要过服务器的编号检查');
}

// ---- ② 以日志文件为准补传
function phone(disk) {
  const c = {
    LOG: 'log',
    clock: 1e6,
    posts: [],
    status: 200,
    rptWant: '',
    rptWantAt: 0,
    testPhone: false, // 0.33：名单外的手机
    rptNext: 0,
    rptOkAt: 0,
    RPT_URL: 'u',
    RPT_TK: 't',
    logs: [],
    files: {
      read: () => disk.text,
      append: (p, s) => {
        disk.text += s;
      },
    },
    store: {
      get: (k, d) => (k in disk.kv ? disk.kv[k] : d),
      put: (k, v) => {
        disk.kv[k] = v;
      },
    },
    stamp: () => '10:00:00.000/12-05',
    threads: { start() {} },
    sleep() {},
    rptBody: (lines, kind, lost) => ({ log: lines.join(''), kind, lost }),
    http: {
      postJson: (u, b) => {
        c.posts.push(b);
        return { statusCode: c.status };
      },
    },
  };
  c.L = (s) => {
    c.logs.push(s);
    disk.text += c.stamp() + ' ' + s + '\n';
  };
  c.Date = class {
    static now() {
      return c.clock;
    }
  };
  vm.createContext(c);
  vm.runInContext(slice('// ---- 回传（0.30）', '// 重启时关掉旧的一份') + ';this.rptPending=rptPending;this.rptStep=rptStep;', c);
  return c;
}
let disk = { text: 'a 启动\nb 已注入 1\nc 回传成功 ok 2行\nd 半行', kv: {} };
let p = phone(disk);
let q = p.rptPending();
assert.deepEqual(Array.from(q.lines), ['a 启动\n', 'b 已注入 1\n'], '回传成功行和没写完的半行不传');

// 服务器拒收（507）：位置不动；「重启」后这些行还在；收下以后才前移
disk = { text: 'a 启动\nb 面板没出来\n', kv: {} };
p = phone(disk);
p.status = 507;
p.rptStep();
assert.equal(p.posts.length, 1);
p = phone(disk); // 重启：内存全没了
disk.text += 'c 重启后\n';
p.rptStep();
assert.ok(p.posts[0].log.startsWith('a 启动\nb 面板没出来\n'), '重启后应从没传成的地方接着传：' + JSON.stringify(p.posts[0].log));
assert.ok(p.posts[0].log.includes('c 重启后'));
p.clock += 700000;
const n = p.posts.length;
p.rptStep();
assert.equal(p.posts.length, n, '传过的不再传');
disk.text += 'd 新的\n';
p.clock += 700000;
p.rptStep();
assert.equal(p.posts.at(-1).log, 'd 新的\n');
// 日志文件被清掉重建：从头传
disk.text = 'e 清过\n';
p.clock += 700000;
p.rptStep();
assert.equal(p.posts.at(-1).log, 'e 清过\n');
// 积压很多：分批传完；超过上限的老行丢掉并写明丢了多少
disk = { text: ('x'.repeat(99) + '\n').repeat(6000), kv: {} }; // 60 万字
p = phone(disk);
let sent = 0;
for (let i = 0; i < 40; i++) {
  p.rptStep();
  p.clock += 3001;
}
for (const b of p.posts) {
  assert.ok(b.log.length <= 40000, '单次太大');
  sent += b.log.length;
}
assert.equal(sent, 400000, '最多补 40 万字，实际 ' + sent);
assert.equal(p.posts[0].lost, 0, '第一次回传：更早的老行按设计跳过，不算丢');
assert.equal(disk.kv.rptPos, disk.text.length, '过滤掉的「回传成功」行也要算读过');
// 以前传过（位置在开头）又积压超过上限：要写明丢了多少
disk = { text: ('x'.repeat(99) + '\n').repeat(6000), kv: { rptPos: 0 } };
p = phone(disk);
p.rptStep();
assert.equal(p.posts[0].lost, 200000, '要写明丢了多少');
// 失败行 60 秒内只快传一次
disk = { text: '', kv: {} };
p = phone(disk);
disk.text += 'a 面板没出来\n';
p.rptWant = 'fail';
p.rptWantAt = p.clock - 4000;
p.rptStep();
disk.text += 'b 面板没出来\n';
p.rptWant = 'fail';
p.rptWantAt = p.clock - 4000;
p.clock += 5000;
p.rptStep();
assert.equal(p.posts.length, 1);
p.clock += 60000;
p.rptStep();
assert.equal(p.posts.length, 2);

// ---- ① 表情出现时间 / 发送失败
function chat() {
  const s = { clock: 5000, logs: [], rows: [], count: 100 };
  class Rect {
    constructor() {
      this.left = this.top = this.right = this.bottom = 0;
    }
    centerX() {
      return (this.left + this.right) / 2;
    }
    height() {
      return this.bottom - this.top;
    }
  }
  const node = (o) => ({
    getContentDescription: () => o.desc || null,
    getClassName: () => o.cls || 'View',
    getChildCount: () => (o.kids || []).length,
    getChild: (i) => o.kids[i],
    refresh: () => true,
    isVisibleToUser: () => true,
    getBoundsInScreen: (r) => {
      r.left = o.l || 0;
      r.right = o.r || (o.l || 0) + 100;
      r.top = 0;
      r.bottom = o.h || 100;
    },
    equals(x) {
      return x === this;
    },
    o,
  });
  const row = (who) => node({ kids: [node({ desc: who + '头像', l: who === '我' ? 900 : 20 }), node({ desc: null })] });
  const list = node({ cls: 'androidx.recyclerview.widget.RecyclerView', l: 0, r: 1080, h: 1500 });
  Object.assign(list, {
    getChildCount: () => s.rows.length,
    getChild: (i) => s.rows[i],
    getCollectionInfo: () => ({ getRowCount: () => s.count }),
    equals: (x) => x === list,
  });
  const root = node({ kids: [list], cls: 'FrameLayout' });
  class Queue {
    constructor() {
      this.a = [];
    }
    add(x) {
      this.a.push(x);
    }
    poll() {
      return this.a.length ? this.a.shift() : null;
    }
    isEmpty() {
      return !this.a.length;
    }
  }
  const c = {
    java: { util: { concurrent: { ConcurrentLinkedQueue: Queue } } },
    Rect,
    on: true,
    roots: () => [root],
    now: () => s.clock,
    sleep() {},
    threads: { start() {} },
    L: (l) => s.logs.push(l),
  };
  vm.createContext(c);
  vm.runInContext(slice('// ---- 表情出现时间', '// ---- 表情出现时间完') + ';this.tick=appearTick;this.expect=expectAppear;', c);
  s.rows = [row('他'), row('我')];
  return {
    s,
    c,
    row,
    node,
    add(r) {
      s.rows.push(r);
      s.count++;
    },
    step(ms) {
      s.clock += ms || 50;
      c.tick();
    },
  };
}
let h = chat();
h.step();
h.c.expect(4990);
h.step(200);
assert.deepEqual(h.s.logs, [], '没新行不能记出现');
h.s.count++;
h.step();
assert.deepEqual(h.s.logs, [], '条数加了但新行还没挂上屏（最后一行仍是旧的自己那条）不能算');
h.s.rows.push(h.row('我'));
h.step();
assert.match(h.s.logs.join(), /^出现 起点4990 按后\d+ms 点后300ms$/);
// 别人的新消息不算；超时记一行
h = chat();
h.step();
h.c.expect(1);
h.add(h.row('他'));
for (let i = 0; i < 120; i++) h.step();
assert.equal(h.s.logs.length, 1);
assert.match(h.s.logs[0], /^没看到出现 起点1 5000ms内聊天里没多出自己的一条/);
// 连发两张：按顺序各记一行；中间夹一条别人的
h = chat();
h.step();
h.c.expect(11);
h.c.expect(22);
h.add(h.row('我'));
h.add(h.row('他'));
h.step();
assert.equal(h.s.logs.length, 1);
assert.match(h.s.logs[0], /起点11 /);
h.add(h.row('我'));
h.step();
assert.equal(h.s.logs.length, 2);
assert.match(h.s.logs[1], /起点22 /);
// 发送失败：那一行出现红色「重发」
h = chat();
h.step();
h.c.expect(33);
let mine = h.row('我');
h.add(mine);
h.step();
mine.o.kids.push(h.node({ desc: '重发' }));
h.step(300);
assert.match(h.s.logs.at(-1), /^发送失败 起点33 /);
// 转圈后消失 = 发出去了
h = chat();
h.step();
h.c.expect(44);
mine = h.row('我');
const bar = h.node({ cls: 'android.widget.ProgressBar' });
mine.o.kids.push(bar);
h.add(mine);
h.step();
assert.match(h.s.logs[0], /转圈中$/);
mine.o.kids.pop();
h.step(300);
assert.match(h.s.logs.at(-1), /^转完 起点44 /);
// 读不到聊天列表
h = chat();
h.c.roots = () => [];
h.step();
h.c.expect(55);
for (let i = 0; i < 120; i++) h.step();
assert.match(h.s.logs.join(), /没看到出现 起点55 5000ms内读不到聊天列表/);
console.log('PASS: 时间带日期；失败行快传；507/重启后补传、分批、上限；出现时间/没出现/连发/发送失败/转圈');
