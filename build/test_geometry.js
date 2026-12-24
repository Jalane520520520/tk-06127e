const assert = require('node:assert/strict');
const { target } = require('./panel_geometry');
// Measured on the test phone: cell [532, 751] below the button top, centre 641, x 407; window bottom 2340.
const c = { x: 407, dy: 641, cTop: 532, cBot: 751 };
const B = 2340;
// Cell still below the screen: never tap (v0.9 clamped this to 2320 and missed).
assert.equal(target(1837, 1956, c, B), null);
assert.equal(target(2086, 2138, c, B), null, 'never tap y=2727-type positions');
// Earliest frame: cell top 2296, 20 px exposed above the safe bottom -> tap at the safe bottom.
assert.deepEqual(target(1764, 1880, c, B), { x: 407, y: 2316 });
// Mid-slide: centre minus half a frame's movement.
assert.deepEqual(target(1605, 1722, c, B), { x: 407, y: 2187 });
// Settled.
assert.deepEqual(target(1189, 1189, c, B), { x: 407, y: 1830 });
// No calibration -> no tap.
assert.equal(target(1605, 1722, null, B), null);
// A navigation bar shortens the window: the same frame must wait.
assert.equal(target(1764, 1880, c, 2200), null);
// Sweep every button position and frame step: any tap is inside the cell now and after one frame, and on screen.
let earliest = null;
for (let t = 1189; t <= 2189; t++)
  for (let d = 0; d <= 140; d += 10) {
    const p = target(t, t + d, c, B);
    if (!p) continue;
    if (earliest === null || t > earliest) earliest = t;
    assert.ok(p.y <= B - 24, 'on screen');
    assert.ok(p.y >= t + c.cTop + 20, 'inside cell now');
    assert.ok(p.y <= t + c.cBot - d - 20, 'inside cell after one more frame');
  }
console.log('PASS: offscreen, earliest frame, mid-slide, settled, no calibration, nav bar, sweep; earliest button top', earliest);

// v0.20 T3: split-top window (bottom 1194, the divider). A tap clamped to bottom-24 = 1170 sat at the very edge of the cell
// and sent nothing on the 9X (3 manual taps at 1170 on a settled panel: 0 plates; 1 tap at 1002: 1 plate).
// A window that ends at a divider gets a bigger bottom margin; the screen-bottom case keeps 24.
const SPLIT_B = 1194,
  MARGIN = 120;
assert.ok(target(500, 560, c, SPLIT_B, MARGIN), 'early frame still taps inside the cell');
assert.equal(target(600, 660, c, SPLIT_B, MARGIN), null, 'cell only 40 px exposed above the margin: wait');
for (let t = 421; t <= 1050; t++)
  for (let d = 0; d <= 140; d += 10) {
    const p = target(t, t + d, c, SPLIT_B, MARGIN);
    if (!p) continue;
    assert.ok(p.y <= SPLIT_B - MARGIN, 'split-top: tap stays 120 px above the divider, got ' + p.y + ' at t=' + t);
  }
assert.deepEqual(target(1764, 1880, c, B), { x: 407, y: 2316 }, 'default margin unchanged');
console.log('PASS: split-top margin');
