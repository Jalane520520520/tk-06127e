/* global images */
// 原型手机脚本共用：日志、存的位置、截图取样、微信布局猜测。不是客户版。
var DIR = '/sdcard/Download/ybd_proto/'; // run_routes.py 的 PHONE_DIR、PHONE_LOG 是同一个地方：改一边要改另一边
var LOG = DIR + 'ybd_proto.log';
var store = storages.create('ybd_proto');
files.ensureDir(DIR);

// 微信布局猜测都放这里。对象：微信 8.0.81、荣耀 9X（1080×2340，安卓 10）。都是估的，还没在 9X 上量过，跑完按截图改。
var WX = {
  chatTop: 0.15, // 聊天区顶：标题栏下面，占屏高比例
  chatAboveBtn: 100, // 聊天区底：表情按钮中心往上这么多 px（输入栏的一半多一点）
  btnFallbackFromBottom: 100, // 还没记位置时，猜表情按钮中心离屏底多少 px
  btnBarTop: 0.75, // 认表情按钮只看屏高这个比例往下（输入栏总在最底下）
  stickerAboveSaved: 200, // 认车牌表情只看记下的表情位置往上这么多 px 再往下：面板在输入栏下面，聊天里发过的车牌气泡在上面，不会认错
  panelWaitMs: 300, // 点「表情」后面板弹出来的时间（固定位置那条路要等它）
  panelMaxMs: 800, // 看图那条路：面板最多等这么久还没看到车牌表情就不点
  sentSettleMs: 1500, // 点完车牌表情，等聊天里的气泡出来再截图
  panelCloseMs: 400, // 按返回收起面板后，等聊天区回到原位
  armSettleMs: 600, // 圆出来后（或上一下收完面板后），等屏幕稳了再取聊天区
  matchThreshold: 0.9, // findImage 的相似度：微信表情小图要多像才算认出来
  setupCut: 140, // 记位置时截的小图边长 px（9X 上表情格约 200px，取中间一块）
  spotGrid: 14, // 看点位那条路：小图里每边取几个点（140px 里每 10px 一个，车牌上的字换了能看出来）
  setupNextUp: 400, // 记完表情按钮，十字往上挪多少 px 给下一步拖
};

function now() {
  return android.os.SystemClock.uptimeMillis();
}
// 每一步花多少毫秒，从 start（点圆那一刻）算起，第一步就含线程起来的时间。
function stopwatch(start) {
  var steps = [];
  var t = start;
  return {
    steps: steps,
    step: function (name) {
      var k = now();
      steps.push([name, k - t]);
      t = k;
    },
  };
}
function log(s) {
  files.append(LOG, new Date().toTimeString().slice(0, 8) + ' ' + s + '\n');
}
function screen() {
  return { w: device.width, h: device.height };
}
function saved() {
  return store.get('saved') || {};
}
function btnY() {
  return saved().btn ? saved().btn.y : device.height - WX.btnFallbackFromBottom;
}
// 聊天区 20×20 个点的颜色。只看颜色，不读微信的界面树。表情面板收起时取才可比。
function chatSamples(img) {
  var top = Math.round(device.height * WX.chatTop);
  var bottom = btnY() - WX.chatAboveBtn;
  var out = [];
  for (var r = 0; r < 20; r++)
    for (var c = 0; c < 20; c++) out.push(images.pixel(img, Math.round(((c + 0.5) * device.width) / 20), Math.round(top + ((r + 0.5) * (bottom - top)) / 20)));
  return out;
}
// 以 (cx, cy) 为中心、setupCut 见方那一块里 spotGrid×spotGrid 个点的颜色。
// 记位置时截的小图（中心在它自己的正中）和整屏截图（中心在记下的表情位置）用同一个取法，才能逐点比。只用 images.pixel，不用 OpenCV。
function spotSamples(img, cx, cy) {
  var left = cx - WX.setupCut / 2;
  var top = cy - WX.setupCut / 2;
  var out = [];
  for (var r = 0; r < WX.spotGrid; r++)
    for (var c = 0; c < WX.spotGrid; c++)
      out.push(images.pixel(img, Math.round(left + ((c + 0.5) * WX.setupCut) / WX.spotGrid), Math.round(top + ((r + 0.5) * WX.setupCut) / WX.spotGrid)));
  return out;
}
// 只在面板那片找车牌表情（[x, y, w, h]）。
function stickerRegion() {
  var top = Math.max(0, saved().sticker.y - WX.stickerAboveSaved);
  return [0, top, device.width, device.height - top];
}
function template(name) {
  return images.read(DIR + name + '.png');
}
function findIn(img, tpl, region) {
  return images.findImage(img, tpl, { threshold: WX.matchThreshold, region: region });
}
// 截屏权限（安卓 10 会弹「立即开始」，第一次要人点一下）。
function askCapture() {
  if (!images.requestScreenCapture()) {
    log('ABORT 没给截屏权限');
    exit();
  }
}
module.exports = {
  DIR: DIR,
  WX: WX,
  store: store,
  now: now,
  stopwatch: stopwatch,
  log: log,
  screen: screen,
  saved: saved,
  chatSamples: chatSamples,
  spotSamples: spotSamples,
  stickerRegion: stickerRegion,
  template: template,
  findIn: findIn,
  askCapture: askCapture,
};
