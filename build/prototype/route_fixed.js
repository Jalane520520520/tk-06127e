// 路线 2：连点器式，点记下的位置，点的路上不截图、不读屏。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
// 微信 8.0.81、荣耀 9X 上点「表情」后面板弹出来的时间（估计，跑完用 tap_btn→出现 的录屏再定）
var PANEL_WAIT_MS = 300;

function tapPath() {
  var steps = [];
  var t = p.now();
  function step(name) {
    var k = p.now();
    steps.push([name, k - t]);
    t = k;
  }
  var plan = core.fixedPlan(p.store.get('saved'), p.screen());
  step('plan');
  if (plan.refuse) return { steps: steps, fail: 'plan ' + plan.refuse };
  press(plan.btn.x, plan.btn.y, 1);
  step('tap_btn');
  sleep(PANEL_WAIT_MS);
  step('panel');
  press(plan.sticker.x, plan.sticker.y, 1);
  step('tap_sticker');
  return { steps: steps, panelOpened: true };
}
require('./circle.js').runCircle('fixed', tapPath);
