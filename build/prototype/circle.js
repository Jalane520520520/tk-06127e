/* global images, captureScreen, back */
// 原型的圆：点一下 = 跑一次 tapPath（发一张），点完以后（不在点的路上）截图看聊天区变没变、记一行、收起表情面板。
// 忙的时候点不排队：一下只发一张（客户规则 1）。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
var CIRCLE = { x: 40, y: 700, size: 150 }; // run_routes.py 按这个位置点圆，改了两边一起改

function runCircle(route, tapPath) {
  p.askCapture();
  var w = floaty.rawWindow('<frame id="c" w="150px" h="150px" bg="#8800aa88"><text text="发" textSize="24sp" textColor="#ffffff" gravity="center"/></frame>');
  w.setPosition(CIRCLE.x, CIRCLE.y);
  var busy = false;
  var n = 0;
  var before = null;
  var btnY = (p.store.get('saved') || {}).btn ? p.store.get('saved').btn.y : device.height - 100;
  function arm() {
    sleep(600);
    before = p.chatSamples(captureScreen(), btnY);
  }
  threads.start(arm);
  w.c.on('click', function () {
    if (busy) return p.log('busy 这一下不发');
    busy = true;
    n++;
    threads.start(function () {
      var r = tapPath();
      sleep(1500); // 等表情出现，再看
      var img = captureScreen();
      images.save(img, p.DIR + route + '_' + n + '.png');
      var sent = !r.fail && core.chatChanged(before, p.chatSamples(img, btnY));
      p.log(core.trialLine(route, n, r.steps, sent, r.fail || (sent ? '' : 'check 点了但聊天区没变')));
      if (r.panelOpened) back(); // 每一下都从面板收起开始，固定位置那条路才不会点进键盘
      arm();
      busy = false;
    });
  });
  p.log('ready route=' + route + ' circle=' + JSON.stringify(CIRCLE));
  setInterval(function () {}, 1000);
}
module.exports = { runCircle: runCircle };
