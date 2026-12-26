/* global captureScreen */
// 路线 1：截图 + 认图 + 手势点。不读微信的界面树。
// 圆每一下都从面板收起开始，所以先认表情按钮；车牌表情只在面板那片找，免得点到聊天里发过的车牌气泡。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
var BTN = p.template('btn');
var STICKER = p.template('sticker');
var BTN_SIZE = { w: BTN.getWidth(), h: BTN.getHeight() };
var STICKER_SIZE = { w: STICKER.getWidth(), h: STICKER.getHeight() };
var PANEL_MAX_MS = 800; // 面板最多等这么久还没看到车牌表情就不点
var BAR = [0, Math.round(device.height * p.WX.btnBarTop), device.width, device.height - Math.round(device.height * p.WX.btnBarTop)];

function tapPath(start) {
  var w = p.stopwatch(start);
  var b = core.tapPoint(p.findIn(captureScreen(), BTN, BAR), BTN_SIZE);
  w.step('find_btn');
  if (!b) return { steps: w.steps, fail: 'find_btn 截图里没认出表情按钮' };
  press(b.x, b.y, 1);
  w.step('tap_btn');
  var hit = null;
  var waited = p.now();
  while (!hit && p.now() - waited < PANEL_MAX_MS) hit = core.tapPoint(p.findIn(captureScreen(), STICKER, p.stickerRegion()), STICKER_SIZE);
  w.step('panel');
  if (!hit) return { steps: w.steps, fail: 'panel ' + PANEL_MAX_MS + 'ms内截图里没认出车牌表情' };
  press(hit.x, hit.y, 1);
  w.step('tap_sticker');
  return { steps: w.steps };
}
require('./circle.js').runCircle('image', tapPath);
