// 出包：上报地址和口令不在仓库里，make_dist.py --package 从本地文件填进 dist/main.js。
// 全用假地址假口令；假手机的 http 不出网。
'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FAKE_URL = 'http://report.test.invalid:9/yb/report';
const FAKE_TOKEN = 'made-up-token-for-tests';
const BLANK = 'let RPT_URL = "", RPT_TK = "";';
const dist = fs.readFileSync(path.join(__dirname, 'dist', 'main.js'), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ybd_pkg_'));

function pack(config, out) {
  return spawnSync('python3', [path.join(__dirname, 'make_dist.py'), '--package', '--config', config, '--out', out], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
}

// 1 仓库里的脚本没有地址和口令
for (const f of ['main.js', 'dist/main.js']) {
  const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
  assert.equal(src.split(BLANK).length - 1, 1, f + ' 里上报地址和口令应是空的');
}

// 2 没有本地文件：一行说缺哪个文件，不出包，连上次的包也不留
const missing = path.join(tmp, 'nope', 'report.local.json');
const staleOut = path.join(tmp, 'stale');
fs.mkdirSync(staleOut);
fs.writeFileSync(path.join(staleOut, 'main.js'), 'old package');
const r1 = pack(missing, staleOut);
assert.notEqual(r1.status, 0, '缺文件应失败');
const said = (r1.stdout + r1.stderr).trim();
assert.equal(said.split('\n').length, 1, '只说一行：' + said);
assert.ok(said.includes(missing), '要说出缺的文件：' + said);
assert.ok(!fs.existsSync(path.join(staleOut, 'main.js')), '缺文件时不该留下包');

// 3 文件里的值不对也不出包
const bad = path.join(tmp, 'bad.json');
fs.writeFileSync(bad, JSON.stringify({ url: 'report.test.invalid', token: FAKE_TOKEN }));
const r2 = pack(bad, path.join(tmp, 'bad_out'));
assert.notEqual(r2.status, 0);
assert.ok(!fs.existsSync(path.join(tmp, 'bad_out', 'main.js')));
fs.writeFileSync(bad, JSON.stringify({ url: 'http://:9/yb/report', token: FAKE_TOKEN }));
const r2b = pack(bad, path.join(tmp, 'bad_out'));
assert.notEqual(r2b.status, 0, '地址里没有主机名也不出包');
assert.ok(!fs.existsSync(path.join(tmp, 'bad_out', 'main.js')));

// 3b 写不出包（文件系统出错）：也只说一行，上次的包一个都不留
const good = path.join(tmp, 'good.json');
fs.writeFileSync(good, JSON.stringify({ url: FAKE_URL, token: FAKE_TOKEN }));
const jammed = path.join(tmp, 'jammed');
fs.mkdirSync(path.join(jammed, 'main.js'), { recursive: true });
fs.writeFileSync(path.join(jammed, 'main.js', 'x'), '');
fs.writeFileSync(path.join(jammed, 'loader.js'), 'old loader');
const r4 = pack(good, jammed);
assert.notEqual(r4.status, 0);
assert.equal((r4.stdout + r4.stderr).trim().split('\n').length, 1, '只说一行：' + r4.stderr);
assert.ok(!fs.existsSync(path.join(jammed, 'loader.js')), '出错时不该留下上次的 loader.js');

// 4 有本地文件：填进去，其余和 dist 逐字一样，BUILD 不变
const config = path.join(tmp, 'report.local.json');
fs.writeFileSync(config, JSON.stringify({ url: FAKE_URL, token: FAKE_TOKEN }));
const out = path.join(tmp, 'pkg');
const r3 = pack(config, out);
assert.equal(r3.status, 0, r3.stderr);
const packaged = fs.readFileSync(path.join(out, 'main.js'), 'utf8');
const filled = `let RPT_URL = "${FAKE_URL}", RPT_TK = "${FAKE_TOKEN}";`;
assert.equal(packaged, dist.replace(BLANK, filled), '只该改地址口令那一行');
const stamp = (s) => s.match(/^let BUILD = "([0-9a-f]{8})";$/m)[1];
assert.equal(stamp(packaged), stamp(dist), 'BUILD 按填之前的内容算');
assert.equal(fs.readFileSync(path.join(out, 'loader.js'), 'utf8'), fs.readFileSync(path.join(__dirname, 'dist', 'loader.js'), 'utf8'));

// 5 出的包在假手机上跑：启动日志送到文件里的地址，带文件里的口令
process.env.YB_MAIN = path.join(out, 'main.js');
const { createPhone } = require('./fake_phone.js');
const p = createPhone();
p.run(5000);
assert.ok(p.s.posts.length > 0, '启动后应回传一次');
for (const post of p.s.posts) {
  assert.equal(post.url, FAKE_URL);
  assert.equal(post.token, FAKE_TOKEN);
}
assert.match(p.s.posts[0].body.log, /启动 v/);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('PASS test_package（缺文件一行不出包；有文件填对地址口令；BUILD 不变；假手机送到假地址）');
