// 测试环境 + 远程线（工单 #6）：只有名单里的手机多记、快传、能从终端看和点；别的手机和 0.31 一样。
// 整份 main.js 跑在假手机上；服务器那头是假手机里的 remoteServer（开关、命令队列、收结果）。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPhone } = require('./fake_phone.js');

const TEST_ID = 'c97b0bc3a0aa'; // 名单里的 9X（main.js TEST_PHONES 里是加了 g2 的 c97b0bc3a0aag2）
const testPhone = () => createPhone({ disk: { files: {}, kv: { devId: JSON.stringify(TEST_ID) } } });

test('名单外的手机：从不连远程线，圆上没有标记', () => {
  const p = createPhone().start();
  p.s.remote.on = true;
  p.run(60000);
  assert.deepEqual(p.s.remote.polls, []);
  assert.equal(p.circle(), '抢');
});

test('9X 换编号前的旧编号（87e99dd8722ag2）不再在名单里：不连远程线', () => {
  const p = createPhone({ disk: { files: {}, kv: { devId: JSON.stringify('87e99dd8722a') } } }).start();
  p.s.remote.on = true;
  p.run(60000);
  assert.deepEqual(p.s.remote.polls, []);
});

test('同一台 9X 装成一步点 APK 时的编号（8ca8a42dc5fbg2）也在名单里：连远程线', () => {
  const p = createPhone({ disk: { files: {}, kv: { devId: JSON.stringify('8ca8a42dc5fb') } } }).start();
  p.s.remote.on = true;
  p.run(31000);
  assert.ok(p.s.remote.polls.length >= 1, '30 秒内至少问一次');
  assert.equal(p.s.remote.polls[0].dev, '8ca8a42dc5fbg2');
});

test('名单里的手机：远程线默认关、30 秒问一次；服务器打开后每 2 秒问一次，圆上有蓝圈', () => {
  const p = testPhone().start();
  p.run(61000);
  const offPolls = p.s.remote.polls.length;
  assert.ok(offPolls >= 2 && offPolls <= 3, '关着时 30 秒一次，实际 ' + offPolls);
  assert.notEqual(p.circleRing(), '#1E6BD6');
  p.s.remote.on = true;
  p.run(31000); // 下一次问才知道开了
  const at = p.s.remote.polls.length;
  p.run(10000);
  assert.ok(p.s.remote.polls.length - at >= 4, '开着时 2 秒一次');
  assert.equal(p.s.remote.polls[0].dev, TEST_ID + 'g2');
  assert.equal(p.circleRing(), '#1E6BD6');
  assert.equal(p.circle(), '抢', '圆上的字不变');
  assert.match(p.log(), /远程 开/);
  p.s.remote.on = false;
  p.run(3000);
  assert.notEqual(p.circleRing(), '#1E6BD6');
  assert.match(p.log(), /远程 关/);
});

// 打开远程线、等手机知道开了
const remotePhone = () => {
  const p = testPhone().start();
  p.s.remote.on = true;
  p.run(31000);
  return p;
};
const ask = (p, cmd, ...args) => {
  const id = p.remoteCmd(cmd, ...args);
  p.run(3000);
  const r = p.remoteResult(id);
  assert.ok(r, cmd + ' 3 秒内没回结果');
  return r;
};

test('info：回版本、机型、开关、无障碍、微信屏读不读得到；不带编号和口令', () => {
  const p = remotePhone();
  const r = ask(p, 'info');
  assert.equal(r.ok, true);
  assert.match(r.out, /版本 0\.33/);
  assert.match(r.out, /机型 HUAWEI FAKE/);
  assert.match(r.out, /圆=开/);
  assert.match(r.out, /无障碍=连着/);
  assert.match(r.out, /微信屏=可读/);
  assert.match(r.out, /截图权限=还没要/);
  assert.doesNotMatch(r.out, new RegExp(TEST_ID));
  assert.equal(r.dev, TEST_ID + 'g2');
});

test('logs：回手机日志最后几行', () => {
  const p = remotePhone();
  p.user.tapCircle();
  p.run(3000);
  const r = ask(p, 'logs', 5);
  assert.equal(r.ok, true);
  assert.equal(r.out.trim().split('\n').length, 5);
  assert.match(ask(p, 'logs').out, /已注入_未验证发送/);
});

test('tap：在那个位置点一下；点在圆上就不点（免得替司机发表情）', () => {
  const p = remotePhone();
  const r = ask(p, 'tap', 950, 2240);
  assert.equal(r.ok, true);
  assert.deepEqual(
    p.s.presses.map((x) => [x.x, x.y]),
    [[950, 2240]],
  );
  const w = p.tile();
  const onCircle = ask(p, 'tap', w.x + 10, w.y + 10);
  assert.equal(onCircle.ok, false);
  assert.match(onCircle.out, /圆/);
  assert.equal(p.s.presses.length, 1);
  assert.deepEqual(p.s.sent, []);
});

test('swipe：从一点划到另一点；起点或终点在圆上就不划', () => {
  const p = remotePhone();
  assert.equal(ask(p, 'swipe', 540, 1800, 540, 600, 300).ok, true);
  assert.deepEqual(p.s.swipes, [[540, 1800, 540, 600, 300]]);
  const w = p.tile();
  assert.equal(ask(p, 'swipe', 540, 1800, w.x + 5, w.y + 5).ok, false);
  assert.equal(p.s.swipes.length, 1);
});

test('tap / swipe：微信表情面板开着时不点也不划到面板上（会往随便哪个群发表情）', () => {
  const p = remotePhone();
  p.user.openStickers();
  p.run(1000);
  // 假手机的面板：按钮下沿往下到窗口底；第 1 个表情格在按钮上沿 +150..370、x 290..540
  const btnTop = p.s.win[1] - 150 - Math.min(800, Math.round((p.s.win[1] - p.s.win[0]) * 0.42));
  const sticker = [415, btnTop + 260];
  const r = ask(p, 'tap', ...sticker);
  assert.equal(r.ok, false);
  assert.match(r.out, /表情面板/);
  assert.equal(ask(p, 'swipe', ...sticker, ...sticker, 50).ok, false);
  assert.equal(ask(p, 'swipe', 540, 600, ...sticker).ok, false);
  assert.deepEqual(p.s.presses, []);
  assert.deepEqual(p.s.swipes, []);
  assert.deepEqual(p.s.sent, []);
  assert.equal(ask(p, 'tap', 540, 600).ok, true, '面板上面的聊天区照样能点');
});

test('只认固定命令：别的命令、坏数字、代码都不跑', () => {
  const p = remotePhone();
  globalThis.pwned = false;
  for (const [cmd, ...args] of [
    ['eval', 'globalThis.pwned=true'],
    ['tap', 'x', 5],
    ['tap', 1],
    ['logs', 'require("fs")'],
    ['swipe', 1, 2, 3],
  ]) {
    const r = ask(p, cmd, ...args);
    assert.equal(r.ok, false, cmd + ' ' + args.join(','));
  }
  assert.equal(globalThis.pwned, false);
  assert.deepEqual(p.s.presses, []);
  assert.deepEqual(p.s.swipes, []);
});

test('远程线关着时服务器不给命令；关了以后不再执行', () => {
  const p = testPhone().start();
  p.remoteCmd('tap', 950, 2240);
  p.run(65000);
  assert.deepEqual(p.s.presses, []);
});

test('open-wechat：打开微信（远程线没人在手机旁时用）；back：按一下返回', () => {
  const p = remotePhone();
  const o = ask(p, 'open-wechat');
  assert.equal(o.ok, true);
  assert.deepEqual(p.s.launched, ['com.tencent.mm']);
  const b = ask(p, 'back');
  assert.equal(b.ok, true);
  assert.equal(p.s.backs, 1);
  assert.equal(ask(p, 'open-wechat', 1).ok, false, '不收参数');
});

test('reload：从 Gitee 下最新脚本、先回结果再启动新的一份（没人在手机旁也能换版本）', () => {
  const p = remotePhone();
  const r = ask(p, 'reload');
  assert.equal(r.ok, true);
  assert.match(r.out, /0\.99/);
  assert.equal(p.s.gets.length, 1);
  assert.match(p.s.gets[0], /^https:\/\/raw\.giteeusercontent\.com\/Jalane\/yibudian-script\/raw\/master\/main\.js\?t=/);
  assert.equal(p.s.execs.length, 1);
  assert.equal(p.s.execs[0].code, p.s.gitee.body);
});

test('reload：下载失败或下来的不是脚本 → 不换，照旧跑', () => {
  const p = remotePhone();
  p.s.gitee = { statusCode: 404, body: 'Not Found' };
  const r = ask(p, 'reload');
  assert.equal(r.ok, false);
  p.s.gitee = { statusCode: 200, body: '<html>维护中</html>' };
  assert.equal(ask(p, 'reload').ok, false);
  assert.equal(p.s.execs.length, 0);
  assert.equal(ask(p, 'reload', 1).ok, false, '不收参数');
});

test('shot：第一次先要司机点安卓的「允许」，之后直接截；回缩小的 jpg', () => {
  const p = remotePhone();
  const first = ask(p, 'shot');
  assert.equal(first.ok, true);
  assert.equal(first.img, 'jpg:60:540x1170');
  assert.equal(ask(p, 'shot').ok, true);
  assert.equal(p.s.shotAsks, 1, '只要一次允许');
  assert.match(ask(p, 'info').out, /截图权限=有/);
});

test('shot：司机没点允许 → 回「没允许」，下次再要', () => {
  const p = remotePhone();
  p.s.shotAllow = false;
  const r = ask(p, 'shot');
  assert.equal(r.ok, false);
  assert.match(r.out, /没允许/);
  assert.equal(r.img, '');
  p.s.shotAllow = true;
  assert.equal(ask(p, 'shot').ok, true);
  assert.equal(p.s.shotAsks, 2);
});

test('send-test：在文件传输助手里，照司机点圆一样发一张，回点击那行和出现那行', () => {
  const p = remotePhone();
  p.s.title = '文件传输助手';
  const id = p.remoteCmd('send-test');
  p.run(8000);
  const r = p.remoteResult(id);
  assert.ok(r, '8 秒内要回结果');
  assert.equal(r.ok, true, r.out);
  assert.deepEqual(p.s.sent, ['车牌']);
  assert.match(r.out, /已注入_未验证发送 起点\d+/);
  assert.match(r.out, /出现 起点\d+ 按后\d+ms/);
});

test('send-test：不在文件传输助手（在群里）就不发', () => {
  const p = remotePhone();
  const r = ask(p, 'send-test');
  assert.equal(r.ok, false);
  assert.match(r.out, /文件传输助手/);
  assert.deepEqual(p.s.sent, []);
  assert.deepEqual(p.s.presses, []);
});

test('send-test：圆停着就不发', () => {
  const p = remotePhone();
  p.s.title = '文件传输助手';
  p.user.tapSwitch();
  const r = ask(p, 'send-test');
  assert.equal(r.ok, false);
  assert.match(r.out, /停/);
  assert.deepEqual(p.s.sent, []);
});

test('send-test：发不出去时回真正的原因', () => {
  const p = remotePhone();
  p.s.title = '文件传输助手';
  p.s.drop = true;
  const id = p.remoteCmd('send-test');
  p.run(8000);
  const r = p.remoteResult(id);
  assert.equal(r.ok, false);
  assert.match(r.out, /没看到出现 起点\d+ 5000ms内聊天里没多出自己的一条/);
});

test('测试机每下点击的日志：每一步的毫秒数、微信屏可读还是空白', () => {
  const p = testPhone().start();
  p.user.tapCircle();
  p.run(3000);
  assert.match(p.log(), /已注入_未验证发送 起点\d+ 总\d+ms 找按钮\d+.* 微信屏=可读\(\d+ms前\)/);
  p.s.blind = true;
  p.run(1000);
  p.user.tapCircle();
  p.run(3000);
  assert.match(p.log(), /起点\d+ 总\d+ms .* 微信屏=空白\(\d+ms前\)/);
});

test('名单外的手机：点击日志和 0.31 一样，不加微信屏', () => {
  const p = createPhone().start();
  p.user.tapCircle();
  p.run(3000);
  assert.doesNotMatch(p.log(), /微信屏=/);
});

test('测试机失败马上传（不等 3 秒、不受 60 秒一次的限制）', () => {
  const p = testPhone().start();
  p.s.page = 'list';
  p.run(70000);
  const before = p.s.posts.length;
  p.user.tapCircle();
  p.run(1500);
  assert.match(p.uploaded(), /不在聊天页/);
  p.user.tapCircle();
  p.run(1500);
  assert.equal(p.uploaded().match(/不在聊天页/g).length, 2, '第二下也在 60 秒内传');
  assert.ok(p.s.posts.length > before);
});

test('名单外的手机：失败仍是 3 秒后才传', () => {
  const p = createPhone().start();
  p.s.page = 'list';
  p.run(70000);
  p.user.tapCircle();
  p.run(1500);
  assert.doesNotMatch(p.uploaded(), /不在聊天页/);
});

test('口令只在请求头里：手机日志和回传都没有口令', () => {
  const p = remotePhone();
  p.s.title = '文件传输助手';
  for (const c of ['info', 'shot', 'logs', 'send-test']) ask(p, c);
  ask(p, 'tap', 1, 1);
  p.run(70000);
  const token = p.s.remote.tokens[0];
  assert.ok(token.length > 10);
  assert.ok(p.s.remote.tokens.every((t) => t === token));
  assert.ok(!p.log().includes(token));
  assert.ok(!JSON.stringify(p.s.posts).includes(token));
  assert.ok(!JSON.stringify(p.s.remote.results).includes(token));
});
