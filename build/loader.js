// 热更新加载器（APK 入口）。只负责决定运行哪一份 main.js，不放任何业务逻辑，保证它永远不需要更新。
// 照抄 Project/live-id-grabber/loader.js（主播采集，已交付在用）。顺序：远程（Gitee）→ 本地缓存 → APK 内置。
// 一步点改动只有：远程换成 Gitee 直链（中国网络可达；余彩益 10-18 实测 raw.giteeusercontent.com 免登录、
// 不跳转、CDN 约 40 秒生效；gitee.com/.../raw/ 会 302 跳转，不用），版本号认 VERSION，日志写本单日志。
let RAW_URL = "https://raw.giteeusercontent.com/Jalane/yibudian-script/raw/master/main.js";
let LOG_FILE = "/sdcard/Download/yibudian.log";

function L(s) {
  try { files.append(LOG_FILE, new Date().toTimeString().slice(0, 8) + " [loader] " + s + "\n"); } catch (e) {}
}
function versionOf(code) {
  let m = /\bVERSION\s*=\s*"([^"]+)"/.exec(code || "");
  return m ? m[1] : null;
}

// 缓存位置：优先 /sdcard/Android/data/<包名>/files，写不了就用 files.cwd()
let cacheFile = "/sdcard/Android/data/" + context.getPackageName() + "/files/yibudian_cache.js";   // 不叫 main_cache.js：开发机上和主播采集共用 AutoX 目录
try { files.ensureDir(cacheFile); files.write(cacheFile + ".probe", "1"); files.remove(cacheFile + ".probe"); }
catch (e) { cacheFile = files.join(files.cwd(), "yibudian_cache.js"); }

// 1. 远程，最多等 5 秒
let remote = null;
function fetchUrl(url, headers) {
  try {
    let r = http.get(url, { headers: headers });
    if (r.statusCode === 200) return r.body.string();
    L("远程返回 " + r.statusCode + " " + url.slice(0, 40));
  } catch (e) { L("远程下载失败 " + e); }
  return null;
}
let t = threads.start(function () {
  remote = fetchUrl(RAW_URL + "?t=" + Date.now(), { "Cache-Control": "no-cache" });
});
t.join(5000);
if (t.isAlive()) { t.interrupt(); L("远程下载超时"); }

let code = null, source = null;
if (versionOf(remote)) {
  code = remote; source = "远程";
  try { files.write(cacheFile, remote); } catch (e) { L("写缓存失败 " + e); }
} else if (files.exists(cacheFile) && versionOf(files.read(cacheFile))) {
  code = files.read(cacheFile); source = "缓存";
} else {
  try { code = files.read(files.path("./main.js")); } catch (e) { L("读内置失败 " + e); }
  source = "内置";
}

L("运行 " + source + " 版本 " + versionOf(code));
if (code) engines.execScript("yibudian", code);
else engines.execScriptFile("./main.js");
