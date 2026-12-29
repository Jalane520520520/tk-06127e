// 原型（不是客户版）：被微信挡住读屏时怎么发。这里只放纯逻辑，手机脚本和 Node 测试共用。
var MM = 'com.tencent.mm';

// windows: 我们的服务看到的每个窗口 [{pkg, nodes}]。微信只给一个空根 = 被挡。
function blockVerdict(windows) {
  var wx = windows.filter(function (w) {
    return w.pkg === MM;
  });
  if (!wx.length) return { blocked: null, why: '没看到微信窗口：先打开文件传输助手' };
  var most = Math.max.apply(
    null,
    wx.map(function (w) {
      return w.nodes;
    }),
  );
  return { blocked: most <= 1, why: '微信窗口节点数=' + most };
}

// match: images.findImage 的结果（左上角）或 null；size: 模板图大小。没找到就不点（客户规则 3：不发错表情）。
function tapPoint(match, size) {
  if (!match) return null;
  return { x: match.x + Math.round(size.w / 2), y: match.y + Math.round(size.h / 2) };
}

// saved = 记下的 {w, h, btn, sticker}。两条路都靠它：没记全就不点，返回给司机看的话；记全了返回 ''。
function setupMissing(saved) {
  return saved && saved.btn && saved.sticker ? '' : '还没记位置：先运行 setup_positions.js';
}

// 连点器式：screen = 现在的 {w, h}。
// 这条路点的时候看不到屏，所以屏幕大小一变（横屏、分屏）就不点，免得点到别的表情。
function fixedPlan(saved, screen) {
  var missing = setupMissing(saved);
  if (missing) return { refuse: missing };
  if (saved.w !== screen.w || saved.h !== screen.h) return { refuse: '屏幕变了：重新运行 setup_positions.js' };
  return { btn: saved.btn, sticker: saved.sticker };
}

// before/after: 点前、点后聊天区同一批取样点的颜色。新表情气泡会盖住一片，光标、时间跳一下不算。
var CHANGED_SHARE = 0.03;
function chatChanged(before, after) {
  var diff = 0;
  for (var i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
  return diff / before.length >= CHANGED_SHARE;
}

// 看点位那条路：saved = 记位置时车牌表情那一小块的取样颜色，seen = 现在屏幕上同一块的取样颜色（ARGB 整数）。
// 每个通道差不超过 SPOT_TOL 算同色；同色的点不到 SPOT_SHARE 就不是那张表情，不点（客户规则 3）。
var SPOT_TOL = 32;
var SPOT_SHARE = 0.95;
function channelsClose(a, b) {
  return [16, 8, 0].every(function (shift) {
    return Math.abs(((a >> shift) & 255) - ((b >> shift) & 255)) <= SPOT_TOL;
  });
}
function spotMatches(saved, seen) {
  if (!saved || !seen || !saved.length || saved.length !== seen.length) return false;
  var same = 0;
  for (var i = 0; i < saved.length; i++) if (channelsClose(saved[i], seen[i])) same++;
  return same / saved.length >= SPOT_SHARE;
}

// 每试一次一行，电脑那边的 summarize_routes.py 读它出表。steps: [[步骤名, 毫秒], …] 按先后。
function trialLine(route, n, steps, sent, fail) {
  var s = 'trial route=' + route + ' n=' + n + ' sent=' + (sent ? 1 : 0) + ' fail=' + (fail ? String(fail).replace(/\s+/g, '_') : '-');
  steps.forEach(function (st) {
    s += ' ' + st[0] + '=' + st[1];
  });
  return s;
}

module.exports = {
  blockVerdict: blockVerdict,
  tapPoint: tapPoint,
  setupMissing: setupMissing,
  fixedPlan: fixedPlan,
  chatChanged: chatChanged,
  spotMatches: spotMatches,
  trialLine: trialLine,
};
