// 随机输入测点位计算：只要给出点位，现在和下一帧都在表情格内，且在窗口底边之上。
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { target } = require('./panel_geometry');
const int = (min, max) => fc.integer({ min, max });
let hit = 0;
fc.assert(
  fc.property(
    int(100, 700),
    int(100, 300),
    int(0, 1080),
    int(200, 2800),
    int(-100, 300),
    int(1000, 3000),
    fc.constantFrom(undefined, 24, 120),
    (cTop, height, x, top, moved, bottom, margin) => {
      const cBot = cTop + height;
      const p = target(top, top + moved, { x, cTop, cBot, dy: Math.round((cTop + cBot) / 2) }, bottom, margin);
      if (!p) return;
      hit++;
      const delta = Math.max(0, Math.min(moved, 140));
      assert.equal(p.x, x);
      assert.ok(p.y >= top + cTop && p.y <= top + cBot, 'outside the cell now');
      assert.ok(p.y >= top - delta + cTop && p.y <= top - delta + cBot, 'outside the cell next frame');
      assert.ok(p.y <= bottom - (margin || 24), 'below the window');
    },
  ),
  { numRuns: 20000 },
);
assert.ok(hit > 1000, 'too few cases returned a point: ' + hit);
console.log('PASS: random inputs, tap point stays in the cell and above the window bottom');
