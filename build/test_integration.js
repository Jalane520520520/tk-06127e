// 集成测试：整份 main.js 跑在假手机上，看几块合起来对不对（点击→发送→出现时间→日志→回传、校准、重启、权限）。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPhone, LOG } = require('./fake_phone.js');

test('启动：写启动和环境行，圆上是「停」，启动日志送到服务器', () => {
  const p = createPhone();
  p.run(5000);
  assert.match(p.log(), /启动 v/);
  assert.match(p.log(), /环境 机型=HUAWEI FAKE/);
  assert.equal(p.circle(), '停');
  assert.match(p.uploaded(), /启动 v/);
  assert.match(p.s.posts[0].body.dev, /g2$/);
});

test('点一下：发出一张 → 日志记注入和出现 → 送到服务器', () => {
  const p = createPhone().start();
  p.user.tapCircle();
  p.run(8000);
  assert.deepEqual(p.s.sent, ['车牌']);
  assert.match(p.log(), /已注入_未验证发送 起点\d+/);
  assert.match(p.log(), /出现 起点\d+ 按后\d+ms/);
  assert.match(p.uploaded(), /已注入_未验证发送/);
});

test('服务器拒收：行不丢，重启后接着传', () => {
  const p = createPhone().start();
  p.s.status = 507;
  p.s.posts.length = 0;
  p.run(700000);
  p.user.tapCircle();
  p.run(5000);
  assert.match(p.log(), /回传失败 状态=507/);
  const again = createPhone({ disk: p.disk });
  again.run(5000);
  assert.match(again.uploaded(), /已注入_未验证发送/);
});

test('断网：记一行出错，脚本照常发', () => {
  const p = createPhone();
  p.s.status = 'offline';
  p.start();
  p.run(5000);
  assert.match(p.log(), /回传出错 .*network down/);
  p.user.tapCircle();
  p.run(3000);
  assert.deepEqual(p.s.sent, ['车牌']);
});

test('连点两下：排队，发两张，两条出现记录', () => {
  const p = createPhone().start();
  p.user.tapCircle();
  p.user.tapCircle();
  p.run(8000);
  assert.deepEqual(p.s.sent, ['车牌', '车牌']);
  assert.equal(p.log().match(/ 出现 起点/g).length, 2);
  assert.match(p.log(), /排队_上一张做完就发/);
});

test('第一次开面板时校准并存下来；重启后直接用', () => {
  const p = createPhone().start();
  p.user.tapCircle();
  p.run(3000);
  const cache = p.stored('cache2');
  assert.equal(cache.win, '0,2340');
  const again = createPhone({ disk: p.disk }).start();
  again.user.tapCircle();
  again.run(3000);
  assert.deepEqual(again.s.sent, ['车牌']);
});

test('面板开着时后台准备好，下一下先点后查', () => {
  const p = createPhone().start();
  p.user.openStickers();
  p.run(3000);
  assert.match(p.log(), /准备完成_下次无需校准/);
  p.user.tapCircle();
  p.run(2000);
  assert.deepEqual(p.s.sent, ['车牌']);
  assert.match(p.log(), /先点后查 点后核对对/);
});

test('发出去后出现红色重发：记「发送失败」', () => {
  const p = createPhone().start();
  p.user.tapCircle();
  p.run(1500);
  assert.match(p.log(), /出现 起点/);
  p.failLast();
  p.run(5000);
  assert.match(p.log(), /发送失败 起点\d+/);
  p.run(70000);
  assert.match(p.uploaded(), /发送失败/);
});

test('无障碍被关：圆变「权限被关」，不发；再点去设置；连回来撤提示', () => {
  const p = createPhone().start();
  p.s.a11y = false;
  p.run(2500);
  assert.equal(p.circle(), '权限\n被关');
  p.user.tapCircle();
  p.run(1000);
  assert.deepEqual(p.s.sent, []);
  assert.deepEqual(p.s.intents, ['a11y-settings']);
  p.s.a11y = true;
  p.run(1500);
  assert.equal(p.circle(), '抢');
});

test('微信不交出界面：圆变「开辅助」，弹一次说明，点「去开」进设置', () => {
  const p = createPhone().start();
  p.s.dialogAnswer = true;
  p.s.blind = true;
  p.run(4000);
  assert.equal(p.circle(), '开\n辅助');
  assert.deepEqual(p.s.dialogs, ['还差一步']);
  p.user.tapCircle();
  assert.deepEqual(p.s.sent, []);
  assert.equal(p.s.intents.length, 2);
  p.s.blind = false;
  p.run(1500);
  assert.equal(p.circle(), '抢');
});

// 12-22 微信 8.0.81：辅助已经开着、微信还是读不到 → 再叫他开辅助没用（evidence/verify/wechat_8081_1222/结果.md）
const HELPER_ON =
  'com.yibudian.app/com.stardust.autojs.core.accessibility.AccessibilityService:' +
  'com.yibudian.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService';

test('辅助已开、微信仍读不到（安卓11+）：圆写「重开微信」，说明叫他重开微信，点圆不进设置', () => {
  const p = createPhone().start();
  p.s.a11yList = HELPER_ON;
  p.s.dialogAnswer = true;
  p.s.blind = true;
  p.run(4000);
  assert.equal(p.circle(), '重开\n微信');
  assert.deepEqual(p.s.dialogs, ['重开微信']);
  assert.match(p.s.dialogBodies[0], /微信从最近任务里划掉/);
  assert.deepEqual(p.s.intents, []);
  p.user.tapCircle();
  p.run(500); // 说明在线程里弹
  assert.deepEqual(p.s.sent, []);
  assert.deepEqual(p.s.intents, []);
  assert.deepEqual(p.s.dialogs, ['重开微信', '重开微信']);
  p.s.blind = false;
  p.run(1500);
  assert.equal(p.circle(), '抢');
});

test('辅助已开、微信仍读不到（安卓10及以下）：说明叫他用微信 8.0.80', () => {
  const p = createPhone();
  p.s.sdk = 29;
  p.start();
  p.s.a11yList = HELPER_ON;
  p.s.blind = true;
  p.run(4000);
  assert.deepEqual(p.s.dialogs, ['微信版本太新']);
  assert.match(p.s.dialogBodies[0], /8\.0\.80/);
  assert.deepEqual(p.s.intents, []);
});

// 12-22 9X（安卓10、微信 8.0.81）：触摸浏览开着时注入的点按只变成悬停（3/3 没点到），无障碍点击能发（21:55 发出 1 张）
test('触摸浏览开着：不用注入点按，用无障碍点击开面板、发表情，连点两下发两张', () => {
  const p = createPhone().start();
  p.s.te = true;
  p.user.tapCircle();
  p.run(8000);
  assert.deepEqual(p.s.sent, ['车牌']);
  p.user.tapCircle();
  p.run(8000);
  assert.deepEqual(p.s.sent, ['车牌', '车牌']);
  assert.deepEqual(p.s.presses, []);
  assert.ok(p.s.accClicks.includes('sticker1'), p.s.accClicks.join(','));
});

test('触摸浏览开着、面板在别的页：用无障碍点击切到添加表情页再发', () => {
  const p = createPhone().start();
  p.s.te = true;
  p.s.tab = 'emoji';
  p.user.tapCircle();
  p.run(8000);
  assert.deepEqual(p.s.sent, ['车牌']);
  assert.deepEqual(p.s.presses, []);
  assert.ok(p.s.accClicks.includes('tab'), p.s.accClicks.join(','));
});

test('新版本启动：旧的一份收到广播后退出', () => {
  const p = createPhone().start();
  p.events.yibudian_quit('别的编号');
  assert.equal(p.s.exited, true);
  assert.match(p.log(), /新版本启动，旧的退出/);
});

test('启动时关掉同一脚本的旧引擎，不动别的脚本', () => {
  const stopped = [];
  const engine = (id, source) => ({ id, getSource: () => source, forceStop: () => stopped.push(id) });
  createPhone({ otherEngines: [engine(2, 'main'), engine(3, '别的项目')] });
  assert.deepEqual(stopped, [2]);
});

test('点了但聊天里没多出来：记「没看到出现」', () => {
  const p = createPhone().start();
  p.s.drop = true;
  p.user.tapCircle();
  p.run(8000);
  assert.match(p.log(), /没看到出现 起点\d+ 5000ms内聊天里没多出自己的一条/);
});

test('loader 启动的：上报里带跑的是哪一份', () => {
  const first = createPhone();
  const now = /^\d\d:\d\d:\d\d/.exec(first.log())[0];
  const p = createPhone({ disk: { files: { [LOG]: now + '.000 [loader] 运行 远程 版本\n' }, kv: {} } });
  p.run(5000);
  assert.match(p.s.posts[0].body.src, /运行 远程/);
});
