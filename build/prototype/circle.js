/* global images, captureScreen, back */
// 原型的圆：点一下 = 跑一次 tapPath（发一张）。tapPath 返回 {steps, fail?: {step, why}}，why 是给司机看的话。点完以后（不在点的路上）截图看聊天区变没变、记一行、收起表情面板。
// 忙的时候点不排队：一下只发一张（客户规则 1）。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
var CIRCLE = { x: 40, y: 700, size: 150 }; // run_routes.py 从 ready 行读它，只在这里改

function pressedBtn(result) {
  return result.steps.some(function (st) {
    return st[0] === 'tap_btn';
  });
}

function runCircle(route, tapPath) {
  auto.waitFor(); // press() 是无障碍手势：没开就等司机开，不然第一下就在点的线程里出错、圆从此不动
  p.askCapture();
  var sticker = p.template('sticker');
  var circleWindow = floaty.rawWindow(
    '<frame id="c" w="' +
      CIRCLE.size +
      'px" h="' +
      CIRCLE.size +
      'px" bg="#8800aa88"><text text="发" textSize="24sp" textColor="#ffffff" gravity="center"/></frame>',
  );
  circleWindow.setPosition(CIRCLE.x, CIRCLE.y);
  var busy = false;
  var n = 0;
  var before = null; // 面板收起时的聊天区，发完收起面板后再取一次比
  function arm() {
    sleep(p.WX.armSettleMs);
    before = p.chatSamples(captureScreen());
  }
  function stop(why) {
    p.log('STOP route=' + route + ' ' + why);
    toast('圆停了：别再点，截一张屏给我们');
    sleep(2000); // toast 是排到界面线程的，马上 exit 会把它一起关掉
    exit();
  }
  threads.start(arm);
  circleWindow.c.on('click', function () {
    if (busy) return p.log('busy 这一下不发');
    if (!before) return p.log('notready 圆还没准备好，这一下不发');
    var start = p.now();
    busy = true;
    n++;
    threads.start(function () {
      var result = tapPath(start);
      if (result.fail) toast(result.fail.why); // 不发的时候司机得知道为什么、下一步做什么，日志他看不到
      sleep(p.WX.sentSettleMs);
      var img = captureScreen();
      images.save(img, p.DIR + route + '_' + n + '.png');
      // 只在看得见车牌表情（面板确实开着）时才按返回；不然返回会退出文件传输助手，下一下就点到别的聊天里去
      var panelUp = !!sticker && !!p.saved().sticker && !!p.findIn(img, sticker, p.stickerRegion());
      if (panelUp) {
        back();
        sleep(p.WX.panelCloseMs);
        img = captureScreen();
      }
      var sent = !result.fail && core.chatChanged(before, p.chatSamples(img));
      var fail = result.fail ? result.fail.step + ' ' + result.fail.why : sent ? '' : 'check 点了但聊天区没变';
      p.log(core.trialLine(route, n, result.steps, sent, fail));
      if (!sent && !panelUp && pressedBtn(result)) return stop('点过了但面板不在、聊天区也没变：不知道屏幕现在是什么样，看截图 ' + route + '_' + n + '.png');
      arm();
      busy = false;
    });
  });
  p.log('ready route=' + route + ' circle=' + JSON.stringify(CIRCLE));
  setInterval(function () {}, 1000);
}
module.exports = { runCircle: runCircle };
