# 测量探针版（只给荣耀9X自己用，不推 Gitee、不给客户）：在 dist/main.js 上打补丁，输出 probe/main.js
import re,sys
s=open("dist/main.js",encoding="utf8").read()
assert 'let VERSION = "0.26";' in s
s=s.replace('let VERSION = "0.26";','let VERSION = "0.26p";')
PROBE='''
// ==== 探针（只在 9X 测量用）：聊天列表(RecyclerView)最后一项的位置/个数一变 = 微信已经把新表情放进列表 ====
let pList = null, pSig0 = null;
function pFindList() {
  let rs = roots(); if (!rs.length) return null;
  let st = [rs[0]], best = null, bh = 0, c = 0;
  while (st.length && c < 600) { let n = st.pop(); c++; try {
    if (String(n.getClassName() || "").indexOf("RecyclerView") >= 0 && n.isScrollable()) { let h = rectOf(n).height(); if (h > bh) { bh = h; best = n; } }
    for (let i = 0; i < n.getChildCount(); i++) { let k = n.getChild(i); if (k) st.push(k); } } catch (e) {} }
  return best;
}
function pRc() { try { let ci = pList.getCollectionInfo(); return ci ? ci.getRowCount() : -1; } catch (e) { return -2; } }
function pSig() {
  if (!pList || !pList.refresh()) pList = pFindList();
  if (!pList) return null;
  let n = pList.getChildCount(); if (n < 1) return "-9:0";
  let k = pList.getChild(n - 1); if (!k) return null;
  let r = rectOf(k); return pRc() + "|" + n + ":" + r.top + ":" + r.bottom;
}
function pChanged(a, b) {   // 总条数有效(>=0)就只看总条数（新表情 = +1，面板展开不影响）；读不到才看位置
  let ra = parseInt(a.split("|")[0]), rb = parseInt(b.split("|")[0]);
  if (ra >= 0 && rb >= 0) return ra !== rb;
  return a !== b;
}
function pProbe(t0, t5) {
  threads.start(function () {
    let t = now(), s0 = pSig0, s = null;
    try {
      while (now() - t < 1500) { s = pSig(); if (s && s0 && pChanged(s0, s)) { L("探针 表情出现 距触摸" + (now() - t0) + "ms 距点击" + (now() - t5) + "ms 基线=" + s0 + " 现=" + s); return; } sleep(2); }
      L("探针 1.5秒内没变化 基线=" + s0 + " 现=" + s);
    } catch (e) { L("探针出错 " + e); }
  });
}
'''
s=s.replace("function act(t0, dry) {",PROBE+"function act(t0, dry) {",1)
s=s.replace("    press(x, y, 1);\n    r.t5 = now();","    press(x, y, 1);\n    r.t5 = now();\n    pProbe(t0, r.t5);",1)
# 基线：watcher 空闲时每轮刷新
s=s.replace("  if (busy || !on) return;","  if (!busy) { try { let q = pSig(); if (q) pSig0 = q; } catch (e) {} }\n  if (busy || !on) return;",1)
assert s.count("pProbe(t0, r.t5)")==1 and "pSig0 = q" in s
open("probe/main.js","w",encoding="utf8").write(s)
print("ok", len(s))
