/* global images, captureScreen */
// 路线 1：截图 + 认图 + 手势点。不读微信的界面树。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
var BTN = images.read(p.DIR + 'btn.png');
var STICKER = images.read(p.DIR + 'sticker.png');
var SIZE = { w: STICKER.getWidth(), h: STICKER.getHeight() };
var PANEL_MAX_MS = 800; // 面板最多等这么久还没看到车牌表情就不点
var LOWER = [0, Math.round(device.height * 0.4), device.width, Math.round(device.height * 0.6)];
var BAR = [0, Math.round(device.height * 0.75), device.width, Math.round(device.height * 0.25)];

function find(img, tpl, region) {
  return images.findImage(img, tpl, { threshold: 0.9, region: region });
}
function tapPath() {
  var steps = [];
  var t = p.now();
  function step(name) {
    var k = p.now();
    steps.push([name, k - t]);
    t = k;
  }
  var img = captureScreen();
  step('shot');
  var hit = core.tapPoint(find(img, STICKER, LOWER), SIZE);
  step('find_sticker_open');
  if (hit) {
    press(hit.x, hit.y, 1);
    step('tap_sticker');
    return { steps: steps, panelOpened: true };
  }
  var b = core.tapPoint(find(img, BTN, BAR), { w: BTN.getWidth(), h: BTN.getHeight() });
  step('find_btn');
  if (!b) return { steps: steps, fail: 'find_btn 截图里没认出表情按钮' };
  press(b.x, b.y, 1);
  step('tap_btn');
  var start = p.now();
  while (!hit && p.now() - start < PANEL_MAX_MS) hit = core.tapPoint(find(captureScreen(), STICKER, LOWER), SIZE);
  step('panel');
  if (!hit) return { steps: steps, panelOpened: true, fail: 'panel ' + PANEL_MAX_MS + 'ms内截图里没认出车牌表情' };
  press(hit.x, hit.y, 1);
  step('tap_sticker');
  return { steps: steps, panelOpened: true };
}
require('./circle.js').runCircle('image', tapPath);
