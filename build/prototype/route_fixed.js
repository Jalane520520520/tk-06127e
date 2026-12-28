// 路线 2：连点器式，点记下的位置，点的路上不截图、不读屏。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');

function tapPath(start) {
  var clock = p.stopwatch(start);
  var plan = core.fixedPlan(p.saved(), p.screen());
  clock.step('plan');
  if (plan.refuse) return { steps: clock.steps, fail: { step: 'plan', why: plan.refuse } };
  press(plan.btn.x, plan.btn.y, 1);
  clock.step('tap_btn');
  sleep(p.WX.panelWaitMs); // 面板没出来就点，会点到输入框或聊天里
  clock.step('panel');
  press(plan.sticker.x, plan.sticker.y, 1);
  clock.step('tap_sticker');
  return { steps: clock.steps };
}
require('./circle.js').runCircle('fixed', tapPath);
