// 本地模拟 AutoX，测 loader 三条路：远程 → 缓存 → 内置（照主播采集热更新测法）。
const assert = require('node:assert/strict'),
  fs = require('fs');
const SRC = fs.readFileSync(__dirname + '/dist/loader.js', 'utf8');
function run({ remote, cache, builtin = 'let VERSION = "0.14";' }) {
  const disk = {},
    log = [],
    ran = [];
  if (cache) disk['/sdcard/Android/data/pkg/files/yibudian_cache.js'] = cache;
  const files = {
    append: (f, s) => log.push(s),
    ensureDir() {},
    write: (f, s) => {
      disk[f] = s;
    },
    remove: (f) => delete disk[f],
    exists: (f) => f in disk,
    read: (f) => {
      if (f === 'BUILTIN') return builtin;
      if (!(f in disk)) throw 'no';
      return disk[f];
    },
    cwd: () => '/x',
    join: (a, b) => a + '/' + b,
    path: () => 'BUILTIN',
  };
  const http = {
    get(url) {
      assert.match(url, /^https:\/\/raw\.giteeusercontent\.com\/Jalane\/yibudian-script\/raw\/master\/main\.js\?t=\d+$/);
      if (remote === 'throw') throw 'net';
      if (remote === 404) return { statusCode: 404 };
      return { statusCode: 200, body: { string: () => remote } };
    },
  };
  const threads = {
    start(fn) {
      fn();
      return { join() {}, isAlive: () => false, interrupt() {} };
    },
  };
  const engines = { execScript: (n, c) => ran.push([n, c]), execScriptFile: (f) => ran.push(['file', f]) };
  new Function('files', 'http', 'threads', 'engines', 'context', SRC)(files, http, threads, engines, { getPackageName: () => 'pkg' });
  return { ran, log: log.join(''), disk };
}
let r = run({ remote: 'let VERSION = "0.15";' });
assert.deepEqual(r.ran, [['yibudian', 'let VERSION = "0.15";']]);
assert.match(r.log, /运行 远程 版本 0.15/);
assert.equal(r.disk['/sdcard/Android/data/pkg/files/yibudian_cache.js'], 'let VERSION = "0.15";');
r = run({ remote: 'throw', cache: 'let VERSION = "0.15";' });
assert.match(r.log, /运行 缓存 版本 0.15/);
r = run({ remote: 404, cache: null });
assert.match(r.log, /运行 内置 版本 0.14/);
assert.equal(r.ran[0][0], 'yibudian');
r = run({ remote: '<html>Gitee 404 page</html>', cache: 'let VERSION = "0.15";' }); // 没版本号的网页不能当代码跑
assert.match(r.log, /运行 缓存 版本 0.15/);
r = run({ remote: 'let SCRIPT_VERSION = "9";', cache: null }); // 别的项目的版本号不认
assert.match(r.log, /运行 内置 版本 0.14/);
console.log('PASS loader: remote+writes cache, offline->cache, 404->built-in, html page rejected, foreign version rejected');
