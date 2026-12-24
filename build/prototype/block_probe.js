// 第一步：证明 9X 上微信对我们的服务是空的（被挡）。只读，不点。先打开文件传输助手再跑。
var core = require('./blocked_send_core.js');
var p = require('./phone_common.js');
auto.waitFor();
sleep(1500);
function count(n) {
  if (!n) return 0;
  var k = 1;
  for (var i = 0; i < n.getChildCount(); i++) k += count(n.getChild(i));
  return k;
}
var seen = [];
var ws = auto.service.getWindows();
for (var i = 0; i < ws.size(); i++) {
  var root = ws.get(i).getRoot();
  if (root) seen.push({ pkg: String(root.getPackageName()), nodes: count(root) });
}
var v = core.blockVerdict(seen);
p.log('block blocked=' + v.blocked + ' why=' + v.why + ' windows=' + JSON.stringify(seen));
p.log('DONE block');
