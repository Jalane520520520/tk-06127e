/* global images, captureScreen */
// 记位置（两条路共用）：拖十字到「表情」按钮点「记这里」；再自己打开表情、拖到车牌表情点「记这里」。
// 记的时候顺手截两张小图，给看图那条路认。这一步不在点圆的路上，慢一点没关系。
var p = require('./phone_common.js');
p.askCapture();
var CUT = p.WX.setupCut;
var names = ['btn', 'sticker'];
var hints = ['拖十字到「表情」按钮', '打开表情，拖十字到车牌表情'];
var saved = { w: p.screen().w, h: p.screen().h };
var HALF = 60; // 十字窗 120px 见方，位置是它的左上角，记的是中心
var cross = floaty.rawWindow(
  '<frame id="f" w="' + 2 * HALF + 'px" h="' + 2 * HALF + 'px"><text text="✛" textSize="40sp" textColor="#ff0000" gravity="center"/></frame>',
);
cross.setPosition(device.width / 2 - HALF, device.height / 2 - HALF);
var bar = floaty.window('<vertical bg="#ccffffff"><text id="hint" textSize="16sp"/><button id="ok" text="记这里"/></vertical>');
var step = 0;
function show() {
  ui.run(function () {
    bar.hint.setText(hints[step]);
  });
}
show();
cross.setTouchable(true);
var down = null;
cross.f.setOnTouchListener(function (v, e) {
  if (e.getAction() === e.ACTION_DOWN) down = [e.getRawX() - cross.getX(), e.getRawY() - cross.getY()];
  else if (down) cross.setPosition(e.getRawX() - down[0], e.getRawY() - down[1]);
  return true;
});
bar.ok.click(function () {
  var x = cross.getX() + HALF;
  var y = cross.getY() + HALF;
  threads.start(function () {
    ui.run(function () {
      cross.setPosition(-200, -200);
    });
    sleep(300);
    var img = captureScreen();
    images.save(images.clip(img, x - CUT / 2, y - CUT / 2, CUT, CUT), p.DIR + names[step] + '.png');
    saved[names[step]] = { x: x, y: y };
    p.log('setup ' + names[step] + ' x=' + x + ' y=' + y);
    step++;
    if (step < names.length) {
      ui.run(function () {
        cross.setPosition(x - HALF, y - HALF - p.WX.setupNextUp);
      });
      show();
      return;
    }
    p.store.put('saved', saved);
    p.log('DONE setup ' + JSON.stringify(saved));
    toast('记好了');
    exit();
  });
});
setInterval(function () {}, 1000);
