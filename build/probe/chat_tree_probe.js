// 只读探测（测试机专用，不是业务代码）：列出当前微信聊天页里脚本能读到的节点。不点击、不发送。
// 目的：能不能认出「聊天里多了一条表情」。
let OUT = "/sdcard/Download/yb_tree.log";
function now() { return android.os.SystemClock.uptimeMillis(); }
files.write(OUT, "");
let t0 = now(), n = 0, lines = [];
let rect = new android.graphics.Rect();
function walk(node, depth) {
  if (!node || depth > 40) return;
  n++;
  node.getBoundsInScreen(rect);
  let d = node.getContentDescription(), t = node.getText(), id = node.getViewIdResourceName();
  lines.push(depth + " " + String(node.getClassName()).replace("android.widget.", "").replace("android.view.", "")
    + " id=" + (id ? String(id).replace("com.tencent.mm:id/", "") : "-")
    + " desc=" + (d ? String(d).slice(0, 20) : "-") + " text=" + (t ? String(t).slice(0, 12) : "-")
    + " [" + rect.left + "," + rect.top + "," + rect.right + "," + rect.bottom + "] kids=" + node.getChildCount()
    + (node.isScrollable() ? " scroll" : "") + (node.isVisibleToUser() ? "" : " hidden"));
  for (let i = 0; i < node.getChildCount(); i++) walk(node.getChild(i), depth + 1);
}
let root = auto.service.getRootInActiveWindow();
if (!root || String(root.getPackageName()) !== "com.tencent.mm") {
  files.write(OUT, "ABORT not_wechat\nDONE\n");
} else {
  walk(root, 0);
  files.write(OUT, lines.join("\n") + "\nnodes=" + n + " walk_ms=" + (now() - t0) + "\nDONE\n");
}
