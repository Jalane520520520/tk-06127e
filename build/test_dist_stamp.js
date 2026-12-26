// 工单 #12：上报地址和口令只在出包时从环境变量填进 dist（仓库公开，main.js 和提交的 dist 只有占位）。
// 真跑 make_dist.py 写到临时目录，再把写出来的 dist 放到假手机上跑，看它报到哪里、远程线连到哪里。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HERE = __dirname;
const PLACEHOLDER_URL = 'http://203.0.113.10:8791/yb/report';
const PLACEHOLDER_TK = 'REPLACE_WITH_REPORT_TOKEN';
const REAL_URL = 'http://198.51.100.7:9001/yb/report';
const REAL_TK = 'tk-"quote"-\\-测试';

function build(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yb-dist-'));
  const clean = { ...process.env };
  delete clean.YB_RPT_URL;
  delete clean.YB_RPT_TK;
  const r = spawnSync('python3', [path.join(HERE, 'make_dist.py'), dir], {
    env: { ...clean, PYTHONDONTWRITEBYTECODE: '1', ...env },
    encoding: 'utf8',
  });
  return { r, dir, js: r.status === 0 ? fs.readFileSync(path.join(dir, 'main.js'), 'utf8') : '' };
}

// 在另一个进程里用这份 dist 起假手机（fake_phone 加载时就读 YB_MAIN）：名单里的 9X，开远程线，点一下
function runOnPhone(file) {
  const probe = `
    const { createPhone } = require(${JSON.stringify(path.join(HERE, 'fake_phone.js'))});
    const p = createPhone({ disk: { files: {}, kv: { devId: JSON.stringify('c97b0bc3a0aa') } } }).start();
    p.s.remote.on = true;
    p.run(70000);
    console.log(JSON.stringify({
      posts: p.s.posts.map((x) => x.url),
      polls: p.s.remote.polls.map((x) => x.url),
      tokens: p.s.remote.tokens,
    }));`;
  const r = spawnSync(process.execPath, ['-e', probe], { env: { ...process.env, YB_MAIN: file }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test('不设 YB_RPT_URL / YB_RPT_TK：dist 留占位，和提交的 dist 一样', () => {
  const { r, js } = build({});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /上报=占位/);
  assert.ok(js.includes(`let RPT_URL = "${PLACEHOLDER_URL}", RPT_TK = "${PLACEHOLDER_TK}";`));
  assert.equal(js, fs.readFileSync(path.join(HERE, 'dist', 'main.js'), 'utf8'));
});

test('设了两个变量：填进 dist，占位没了；假手机上报到这个地址，远程线连同一台的 remote/，口令在请求头里', () => {
  const { r, dir, js } = build({ YB_RPT_URL: REAL_URL, YB_RPT_TK: REAL_TK });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /上报=已填/);
  assert.ok(!r.stdout.includes(REAL_TK), '口令不打出来');
  assert.ok(!js.includes(PLACEHOLDER_URL) && !js.includes(PLACEHOLDER_TK));
  const seen = runOnPhone(path.join(dir, 'main.js'));
  assert.ok(seen.posts.length > 0 && seen.posts.every((u) => u === REAL_URL), seen.posts.join(','));
  assert.ok(seen.polls.length > 0);
  assert.ok(
    seen.polls.every((u) => u === 'http://198.51.100.7:9001/yb/remote/poll'),
    seen.polls.join(','),
  );
  assert.ok(seen.tokens.length > 0 && seen.tokens.every((t) => t === REAL_TK));
});

test('只设一个变量，或地址不以 /report 结尾：不出包', () => {
  for (const env of [{ YB_RPT_URL: REAL_URL }, { YB_RPT_TK: REAL_TK }, { YB_RPT_URL: 'http://x/yb', YB_RPT_TK: 't' }]) {
    const { r } = build(env);
    assert.notEqual(r.status, 0, JSON.stringify(env));
  }
});
