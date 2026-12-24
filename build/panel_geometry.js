// Pure geometry, shared by the phone script and Node regression tests.
// top: emoji/keyboard button's current top; previousTop: its top one poll earlier.
// cache: sticker cell offsets relative to the button top when the panel is open.
// bottom: bottom edge of WeChat's window (above any navigation bar).
// margin: optional; px kept free at the window bottom (default 24; main.js passes 120 when the window ends at a split divider).
function target(top, previousTop, cache, bottom, margin) {
  if (!cache || !isFinite(top) || !isFinite(bottom)) return null;
  // The panel may move up by about one frame's distance before the tap lands.
  var delta = Math.max(0, Math.min((previousTop || top) - top, 140));
  var upper = top + cache.cTop;          // sticker cell top edge now
  var lower = top + cache.cBot;          // sticker cell bottom edge now
  var safeBottom = bottom - (margin || 24);   // never tap the last 24 px of the window (more where the window ends at a split divider)
  // The tap point must be inside the cell both now and after one more frame of movement,
  // and inside the visible window. Never move an off-screen point onto the screen edge:
  // if the cell's exposed part is too small, wait for the next frame.
  var lo = upper + 20;
  var hi = Math.min(lower - delta - 20, safeBottom);
  if (lo > hi) return null;
  var y = top + cache.dy - Math.round(delta / 2);
  if (y > hi) y = hi;
  if (y < lo) y = lo;
  return { x: cache.x, y: y };
}
module.exports = { target: target };
