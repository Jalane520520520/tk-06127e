/* global captureScreen */
// 路线 3：点记下的位置，但点车牌表情之前先看那个位置上是不是那张表情（逐点比颜色）。
// 不读微信的界面树；不用 findImage（打包的一步点 App 里没有 OpenCV）；认不出就不点（客户规则 3）。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
// 小图在启动时读一次、取一次样（读文件慢，不放在点的路上）；还没记位置时是 null，点的时候拒绝。
var STICKER = p.template('sticker');
var WANT = STICKER && p.spotSamples(STICKER, STICKER.getWidth() / 2, STICKER.getHeight() / 2);

function stickerShown(at) {
  return core.spotMatches(WANT, p.spotSamples(captureScreen(), at.x, at.y));
}

function tapPath(start) {
  var clock = p.stopwatch(start);
  var plan = core.fixedPlan(WANT ? p.saved() : null, p.screen());
  clock.step('plan');
  if (plan.refuse) return { steps: clock.steps, fail: { step: 'plan', why: plan.refuse } };
  // 面板已经开着、车牌表情就在那个位置：直接点。这时不能点「表情」按钮，它会把面板换成键盘。
  var shown = stickerShown(plan.sticker);
  clock.step('look');
  if (!shown) {
    press(plan.btn.x, plan.btn.y, 1);
    clock.step('tap_btn');
    var waited = p.now();
    while (!shown && p.now() - waited < p.WX.panelMaxMs) shown = stickerShown(plan.sticker);
    clock.step('panel');
    if (!shown) return { steps: clock.steps, fail: { step: 'panel', why: p.WX.panelMaxMs + 'ms内那个位置上不是车牌表情：重新记位置再试' } };
  }
  press(plan.sticker.x, plan.sticker.y, 1);
  clock.step('tap_sticker');
  return { steps: clock.steps };
}
require('./circle.js').runCircle('pixel', tapPath);
