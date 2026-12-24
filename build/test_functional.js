// 功能测试：照 .claude/skills/verify-yibudian/features/ 的清单，像司机一样点，只看结果（聊天里发了什么、圆上写什么、记住了什么）。
// 标 todo 的 = 现在做不到的要求：照实跑、会失败、不挡别的。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPhone } = require('./fake_phone.js');

const tap = (p, ms) => {
  p.user.tapCircle();
  p.run(ms || 4000);
};

// ---- 发表情 send-sticker.md
for (const [where, set] of [
  ['聊天列表', (s) => (s.page = 'list')],
  ['别的 App', (s) => (s.front = 'com.huawei.calculator')],
]) {
  test(`send-places：${where}点圆，不发、不乱点`, () => {
    const p = createPhone().start();
    set(p.s);
    tap(p, 1000);
    assert.deepEqual(p.s.sent, []);
    assert.deepEqual(p.s.presses, []);
    assert.match(p.log(), /不在聊天页/);
    assert.match(p.circle(), /不见/);
    p.run(8000);
    assert.equal(p.circle(), '抢', '红字几秒后撤掉');
  });
}
test('send-wait：点一下等 30 秒，只多一张', () => {
  const p = createPhone().start();
  tap(p, 30000);
  assert.deepEqual(p.s.sent, ['车牌']);
});
test('停着时点圆：不发', () => {
  const p = createPhone();
  p.run(1000);
  tap(p);
  assert.deepEqual(p.s.sent, []);
});
test('点方框的角（圆外）：不发', () => {
  const p = createPhone().start();
  p.user.tapCorner();
  p.run(3000);
  assert.deepEqual(p.s.sent, []);
});
test('开关记住上次状态', () => {
  const first = createPhone().start();
  const again = createPhone({ disk: first.disk });
  assert.equal(again.circle(), '抢');
  again.user.tapSwitch();
  assert.equal(createPhone({ disk: again.disk }).circle(), '停');
});

// ---- 分屏 split-screen.md
for (const [name, win] of [
  ['split-half-wxbottom', [1170, 2340]],
  ['split-half-wxtop', [0, 1170]],
  ['split-q1-wxtop', [0, 585]],
  ['split-q1-wxbottom', [1755, 2340]],
  ['split-q3-wxtop', [0, 1755]],
  ['split-q3-wxbottom', [585, 2340]],
]) {
  test(`${name}：发对一张，点的位置都在微信窗口里`, () => {
    const p = createPhone();
    p.s.win = win;
    p.start();
    tap(p);
    assert.deepEqual(p.s.sent, ['车牌'], p.log().split('\n').slice(-6).join('\n'));
    for (const q of p.s.presses) assert.ok(q.y >= win[0] && q.y <= win[1], '点到窗口外 y=' + q.y);
  });
}
test('split-change：全屏→分屏→全屏，每次发对，回到见过的窗口直接用原校准', () => {
  const p = createPhone().start();
  for (const win of [
    [0, 2340],
    [1170, 2340],
    [0, 2340],
  ]) {
    p.s.panel = false;
    p.s.win = win;
    p.run(1500);
    tap(p);
  }
  assert.deepEqual(p.s.sent, ['车牌', '车牌', '车牌']);
  assert.match(p.log(), /_重新校准/);
  assert.match(p.log(), /窗口0,2340_用该窗口校准/);
});

// ---- 发对的那张 sticker-choice.md
test('choice-slot1：很多表情，发第 1 格那张', () => {
  const p = createPhone().start();
  p.s.stickers = ['车牌', '图2', '图3'];
  tap(p);
  assert.deepEqual(p.s.sent, ['车牌']);
});
test('面板停在别的页：先切到「添加的表情」再发', () => {
  const p = createPhone().start();
  p.s.tab = 'emoji';
  p.user.openStickers();
  p.run(1000);
  tap(p);
  assert.deepEqual(p.s.sent, ['车牌']);
  assert.match(p.log(), /切到添加表情页/);
});
test('choice-slot3：车牌在第 3 格也要发车牌', { todo: '现在只认第 1 格' }, () => {
  const p = createPhone().start();
  p.s.stickers = ['图1', '图2', '车牌'];
  tap(p);
  assert.deepEqual(p.s.sent, ['车牌']);
});
test('choice-deleted：车牌被删了，什么都不发', { todo: '现在会发出第 1 格的别的表情' }, () => {
  const p = createPhone().start();
  p.s.stickers = ['别的图'];
  tap(p);
  assert.deepEqual(p.s.sent, []);
});

// ---- 新微信 / 中文微信 new-wechat.md
for (const zh of [true, false]) {
  test(`new-${zh ? 'zh' : 'en'}：从没校准过，第一下就发对`, () => {
    const p = createPhone();
    p.s.zh = zh;
    p.start();
    assert.equal(p.stored('cache2'), undefined);
    tap(p);
    assert.deepEqual(p.s.sent, ['车牌']);
  });
}
test('new-wechat-update：按钮名字变了，不乱点', () => {
  const p = createPhone();
  p.s.labels = { button: '贴图' };
  p.start();
  tap(p);
  assert.deepEqual(p.s.sent, []);
  assert.deepEqual(p.s.presses, []);
});

// ---- 设置 settings.md
function settings() {
  const p = createPhone();
  p.run(1000);
  p.user.tapSettings();
  p.run(500);
  assert.ok(p.panel(), '设置卡应打开');
  return p;
}
const slide = (p, row, value) => {
  const bar = p.panel()[row].children[0];
  bar.listener.onStartTrackingTouch(bar);
  bar.listener.onProgressChanged(bar, value, true);
  bar.listener.onStopTrackingTouch(bar);
  p.run(500);
  return bar;
};
test('set-open：停着能打开，开着打不开；完成能关', () => {
  const p = settings();
  p.panel().ok.handlers.click();
  assert.equal(p.panel(), null);
  p.user.tapSwitch();
  p.user.tapSettings();
  assert.equal(p.panel(), null);
});
test('开关一开，设置卡自动关', () => {
  const p = settings();
  p.user.tapSwitch();
  assert.equal(p.panel(), null);
});
test('set-color：五种颜色逐个点，圆跟着变并记住', () => {
  const p = settings();
  const seen = new Set();
  for (let i = 0; i < 5; i++) {
    p.panel()['cf' + i].handlers.click();
    seen.add(p.tile().b.background.color);
  }
  assert.equal(seen.size, 5);
  assert.equal(p.stored('look').color, '#DFA388');
});
test('set-size：拉到最小和最大，圆跟着变', () => {
  const p = settings();
  const bar = slide(p, 'szrow', 0);
  assert.equal(p.tile().b.width, 32 * 3);
  slide(p, 'szrow', bar.max);
  assert.equal(p.tile().b.width, (32 + bar.max) * 3);
  assert.equal(p.stored('look').d, 32 + bar.max);
});
test('set-alpha：0% 到 100%，越拉越浓', () => {
  const p = settings();
  const opacity = [0, 25, 50, 75, 100].map((a) => {
    slide(p, 'alrow', a);
    return parseInt(p.tile().b.background.color.slice(1, 3), 16);
  });
  assert.deepEqual(
    opacity,
    [...opacity].sort((a, b) => a - b),
  );
  assert.ok(opacity[0] > 0, '0% 也要找得到');
  assert.ok(opacity[4] > opacity[0]);
});
test('set-persist：重开后颜色、大小、透明度还在', () => {
  const p = settings();
  p.panel().cf2.handlers.click();
  slide(p, 'szrow', 60);
  slide(p, 'alrow', 80);
  const again = createPhone({ disk: p.disk });
  again.run(500);
  assert.deepEqual(again.stored('look'), { d: 92, color: '#5B8286', a: 80 });
  assert.equal(again.tile().b.width, 92 * 3);
});
test('set-send：最小和最大时都发得对', () => {
  for (const size of [0, 160]) {
    const p = settings();
    slide(p, 'szrow', size);
    p.panel().ok.handlers.click();
    p.user.tapSwitch();
    p.run(500);
    tap(p);
    assert.deepEqual(p.s.sent, ['车牌']);
  }
});
test('停着时能拖动圆并记住位置；开着时拖不动', () => {
  const p = createPhone();
  p.run(1000);
  const x = p.tile().x;
  p.user.drag(-100, 50);
  assert.equal(p.tile().x, x - 100);
  assert.equal(p.stored('pos').x, x - 100);
  p.user.tapSwitch();
  p.user.drag(-100, 50);
  assert.equal(p.tile().x, x - 100);
});

// ---- 点完马上按停止（开面板要几百毫秒，司机可能这时按停止）
test('面板正在打开时按停：后台线程照常睡眠，不空转', { todo: '现在这张照发，然后线程空转到下次打开开关' }, () => {
  const p = createPhone().start();
  p.s.onPanel = () => {
    p.s.onPanel = null;
    p.user.tapSwitch();
  };
  p.user.tapCircle();
  p.run(3000);
  assert.equal(p.circle(), '停');
});

// ---- 换群后第一下（0.31；客户 0.30 回传：换群后第一下按 id 重找 129–137ms，96% 记成「读不到聊天列表」）
const lastTap = (p) =>
  p
    .log()
    .split('\n')
    .filter((l) => l.includes('已注入_未验证发送'))
    .at(-1) || '';
for (const after of [100, 150, 250, 350, 450]) {
  test(`group-switch：新群出来 ${after}ms 后点，按钮已提前找好（握），发对一张`, () => {
    const p = createPhone().start();
    tap(p);
    p.user.openChat(3, 300);
    p.run(300 + after);
    tap(p);
    assert.deepEqual(p.s.sent, ['车牌', '车牌']);
    assert.match(lastTap(p), /找按钮\d+\(握\)/, lastTap(p));
  });
}
test('group-switch-log：换群后第一下，表情 120ms 后出现，日志记到「出现」不记「读不到聊天列表」', () => {
  const p = createPhone().start();
  p.s.appearMs = 120;
  tap(p);
  p.user.openChat(3, 300);
  p.run(450);
  tap(p, 6000);
  const lines = p.log().split('\n');
  const t0 = /起点(\d+)/.exec(lastTap(p))[1];
  const res = lines.filter((l) => l.includes('起点' + t0) && /^\S+ (出现|没看到出现)/.test(l));
  assert.equal(res.length, 1, res.join('\n'));
  assert.match(res[0], / 出现 起点\d+ 按后\d+ms/, res[0]);
});
