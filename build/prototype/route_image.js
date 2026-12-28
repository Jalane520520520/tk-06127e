/* global captureScreen */
// 路线 1：截图 + 认图 + 手势点。不读微信的界面树。
// 圆每一下都从面板收起开始，所以先认表情按钮；车牌表情只在面板那片找，免得点到聊天里发过的车牌气泡。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
// 小图在启动时读一次（读文件慢，不放在点的路上）；还没记位置时是 null，点的时候拒绝。
var BTN = p.template('btn');
var STICKER = p.template('sticker');
function sizeOf(img) {
  return img && { w: img.getWidth(), h: img.getHeight() };
}
var BTN_SIZE = sizeOf(BTN);
var STICKER_SIZE = sizeOf(STICKER);
var BAR_TOP = Math.round(device.height * p.WX.btnBarTop);
var BAR = [0, BAR_TOP, device.width, device.height - BAR_TOP];

function tapPath(start) {
  var clock = p.stopwatch(start);
  var missing = core.setupMissing(BTN && STICKER ? p.saved() : null);
  clock.step('plan');
  if (missing) return { steps: clock.steps, fail: { step: 'plan', why: missing } };
  var region = p.stickerRegion();
  var btnAt = core.tapPoint(p.findIn(captureScreen(), BTN, BAR), BTN_SIZE);
  clock.step('find_btn');
  if (!btnAt) return { steps: clock.steps, fail: { step: 'find_btn', why: '没认出表情按钮：收起表情面板再点' } };
  press(btnAt.x, btnAt.y, 1);
  clock.step('tap_btn');
  var stickerAt = null;
  var waited = p.now();
  while (!stickerAt && p.now() - waited < p.WX.panelMaxMs) stickerAt = core.tapPoint(p.findIn(captureScreen(), STICKER, region), STICKER_SIZE);
  clock.step('panel');
  if (!stickerAt) return { steps: clock.steps, fail: { step: 'panel', why: p.WX.panelMaxMs + 'ms内没认出车牌表情：重新记位置再试' } };
  press(stickerAt.x, stickerAt.y, 1);
  clock.step('tap_sticker');
  return { steps: clock.steps };
}
require('./circle.js').runCircle('image', tapPath);
