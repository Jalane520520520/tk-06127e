// 路线 2：连点器式，点记下的位置，点的路上不截图、不读屏。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');

function tapPath(start) {
  var w = p.stopwatch(start);
  var plan = core.fixedPlan(p.store.get('saved'), p.screen());
  w.step('plan');
  if (plan.refuse) {
    toast(plan.refuse); // 不发的时候司机得知道为什么、下一步做什么，日志他看不到
    return { steps: w.steps, fail: 'plan ' + plan.refuse };
  }
  press(plan.btn.x, plan.btn.y, 1);
  w.step('tap_btn');
  sleep(p.WX.panelWaitMs); // 面板没出来就点，会点到输入框或聊天里
  w.step('panel');
  press(plan.sticker.x, plan.sticker.y, 1);
  w.step('tap_sticker');
  return { steps: w.steps };
}
require('./circle.js').runCircle('fixed', tapPath);
