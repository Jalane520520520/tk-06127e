/* global images */
// 原型手机脚本共用：日志、存的位置、截图取样。不是客户版。
var DIR = '/sdcard/Download/ybd_proto/';
var LOG = DIR + 'ybd_proto.log';
var store = storages.create('ybd_proto');
files.ensureDir(DIR);

function now() {
  return android.os.SystemClock.uptimeMillis();
}
function log(s) {
  files.append(LOG, new Date().toTimeString().slice(0, 8) + ' ' + s + '\n');
}
function screen() {
  return { w: device.width, h: device.height };
}
// 聊天区：屏幕 15% 往下到表情按钮上方 100px，20×20 个点。只看颜色，不读微信的界面树。
function chatSamples(img, btnY) {
  var top = Math.round(device.height * 0.15);
  var bottom = btnY - 100;
  var out = [];
  for (var r = 0; r < 20; r++)
    for (var c = 0; c < 20; c++) out.push(images.pixel(img, Math.round(((c + 0.5) * device.width) / 20), Math.round(top + ((r + 0.5) * (bottom - top)) / 20)));
  return out;
}
// 截屏权限（安卓 10 会弹「立即开始」，第一次要人点一下）。
function askCapture() {
  if (!images.requestScreenCapture()) {
    log('ABORT 没给截屏权限');
    exit();
  }
}
module.exports = { DIR: DIR, LOG: LOG, store: store, now: now, log: log, screen: screen, chatSamples: chatSamples, askCapture: askCapture };
