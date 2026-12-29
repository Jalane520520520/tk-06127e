const assert = require('node:assert/strict');
const core = require('./blocked_send_core');

// WeChat 8.0.81 on the 9X hands our service a root with no children: that is the block.
assert.deepEqual(core.blockVerdict([{ pkg: 'com.tencent.mm', nodes: 1 }]), { blocked: true, why: '微信窗口节点数=1' });
// A full tree is not blocked: the old route still works there.
assert.deepEqual(core.blockVerdict([{ pkg: 'com.tencent.mm', nodes: 212 }]), { blocked: false, why: '微信窗口节点数=212' });
// WeChat not on screen proves nothing either way.
assert.deepEqual(core.blockVerdict([{ pkg: 'org.autojs.autoxjs.v6', nodes: 40 }]), { blocked: null, why: '没看到微信窗口：先打开文件传输助手' });
// Image route: findImage gives the top-left corner; tap the middle of the template.
assert.deepEqual(core.tapPoint({ x: 380, y: 1790 }, { w: 60, h: 80 }), { x: 410, y: 1830 });
// Client rule 3: no match on the screenshot means no tap (never a guessed sticker).
assert.equal(core.tapPoint(null, { w: 60, h: 80 }), null);
// Fixed route: positions saved on a 1080x2340 screen are used as they are.
const saved = { w: 1080, h: 2340, btn: { x: 980, y: 2250 }, sticker: { x: 410, y: 1830 } };
assert.deepEqual(core.fixedPlan(saved, { w: 1080, h: 2340 }), { btn: { x: 980, y: 2250 }, sticker: { x: 410, y: 1830 } });
// Nothing saved yet: tell the driver to set it up, tap nothing.
assert.deepEqual(core.fixedPlan(null, { w: 1080, h: 2340 }), { refuse: '还没记位置：先运行 setup_positions.js' });
// Image route with nothing saved: same refusal, tap nothing (it needs the saved templates and panel spot).
assert.equal(core.setupMissing(null), '还没记位置：先运行 setup_positions.js');
assert.equal(core.setupMissing({ w: 1080, h: 2340, btn: { x: 980, y: 2250 } }), '还没记位置：先运行 setup_positions.js');
assert.equal(core.setupMissing(saved), '');
// Screen size changed (turned, split screen): the saved spot may be another sticker, so refuse.
assert.deepEqual(core.fixedPlan(saved, { w: 2340, h: 1080 }), { refuse: '屏幕变了：重新运行 setup_positions.js' });
// Sent check without reading WeChat: sampled chat-area colours before and after the tap.
const still = Array(400).fill(-1);
const bubble = still.map((c, i) => (i >= 300 ? 0xff95ec69 : c));
assert.equal(core.chatChanged(still, still.slice()), false);
assert.equal(core.chatChanged(still, bubble), true, 'a new bubble at the bottom of the chat changes a quarter of the samples');
// One blinking cursor or clock digit is not a sent sticker.
const blink = still.slice();
blink[7] = 0;
assert.equal(core.chatChanged(still, blink), false);
// One line per trial; the host table reads it. Steps keep their order; a reason never breaks the line.
assert.equal(
  core.trialLine(
    'image',
    3,
    [
      ['shot', 42],
      ['find_btn', 31],
    ],
    false,
    'find_sticker 没找到 表情',
  ),
  'trial route=image n=3 sent=0 fail=find_sticker_没找到_表情 shot=42 find_btn=31',
);
assert.equal(core.trialLine('fixed', 1, [['tap_btn', 6]], true, ''), 'trial route=fixed n=1 sent=1 fail=- tap_btn=6');
// Pixel route: before tapping the saved sticker spot, the colours there must be the saved sticker's.
const plate = Array.from({ length: 196 }, (_, i) => (i % 5 === 0 ? 0xffffffff | 0 : 0xff1e50c8 | 0));
// The same sticker, drawn a shade off (blending while the panel settles), still counts.
assert.equal(
  core.spotMatches(
    plate,
    plate.map((c) => c - 0x00030303),
  ),
  true,
);
// Panel not open yet: the spot shows chat background, so no tap (client rule 3).
assert.equal(core.spotMatches(plate, Array(196).fill(0xffededed | 0)), false, 'chat background is not the sticker');
// Another plate in that cell (same blue, different digits moves about a tenth of the points): no tap.
assert.equal(
  core.spotMatches(
    plate,
    plate.map((c, i) => (i % 10 === 3 ? 0xffffffff | 0 : c)),
  ),
  false,
  'a different plate is not the sticker',
);
// Nothing saved, or a different number of sample points: no tap.
assert.equal(core.spotMatches(null, plate), false);
assert.equal(core.spotMatches(plate, plate.slice(1)), false);
console.log('PASS test_blocked_send');
