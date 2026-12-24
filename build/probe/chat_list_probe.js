// 只读探测 2（测试机专用）：聊天列表有没有行数/行号，只读「列表＋最后一行」要多久。不点击、不发送。
let OUT = "/sdcard/Download/yb_list.log";
function now() { return android.os.SystemClock.uptimeMillis(); }
files.write(OUT, "");
function say(s) { files.append(OUT, s + "\n"); }
let rect = new android.graphics.Rect();
function box(n) { n.getBoundsInScreen(rect); return "[" + rect.left + "," + rect.top + "," + rect.right + "," + rect.bottom + "]"; }
function find(node, depth) {
  if (!node || depth > 25) return null;
  if (node.isScrollable() && /RecyclerView|ListView/.test(String(node.getClassName())) && node.isVisibleToUser()) return node;
  for (let i = 0; i < node.getChildCount(); i++) { let r = find(node.getChild(i), depth + 1); if (r) return r; }
  return null;
}
function marks(node, depth, out) {   // 一行里：头像在左还是右、有没有转圈、图片/文字节点
  if (!node || depth > 12) return;
  let c = String(node.getClassName()), d = node.getContentDescription();
  if (d && /头像$/.test(String(d))) { node.getBoundsInScreen(rect); out.push("头像x=" + rect.left); }
  else if (/ProgressBar/.test(c)) out.push("转圈" + box(node));
  else if (/ImageView/.test(c) && node.isVisibleToUser()) { node.getBoundsInScreen(rect); if (rect.width() > 150) out.push("大图" + rect.width() + (d ? " desc=" + String(d).slice(0, 8) : "")); }
  for (let i = 0; i < node.getChildCount(); i++) marks(node.getChild(i), depth + 1, out);
}
let root = auto.service.getRootInActiveWindow();
if (!root || String(root.getPackageName()) !== "com.tencent.mm") say("ABORT not_wechat");
else {
  let t0 = now(), list = find(root, 0);
  say("find_ms=" + (now() - t0));
  if (!list) say("ABORT no_list");
  else {
    let ci = list.getCollectionInfo();
    say("class=" + list.getClassName() + " rowCount=" + (ci ? ci.getRowCount() : "none") + " kids=" + list.getChildCount() + " " + box(list));
    for (let i = 0; i < list.getChildCount(); i++) {
      let row = list.getChild(i), ii = row ? row.getCollectionItemInfo() : null, out = [];
      marks(row, 0, out);
      say("row" + i + " index=" + (ii ? ii.getRowIndex() : "none") + " " + (row ? box(row) : "-") + " " + out.join(" "));
    }
    let cost = [];
    for (let k = 0; k < 10; k++) {   // 只读列表和最后一行
      let a = now(); list.refresh();
      let info = list.getCollectionInfo(); if (info) info.getRowCount();
      let last = list.getChild(list.getChildCount() - 1); let o = []; marks(last, 0, o);
      cost.push(now() - a); sleep(50);
    }
    say("tail_read_ms=" + cost.join(","));
  }
}
say("DONE");
