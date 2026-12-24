// 11-20 崩溃：窗口已关(新版本 forceStop 旧的)后，旧的 clampTile / 设置卡摆放 才执行 setPosition → Floaty NPE → 进程崩 → 无障碍卡 Binding。
// 规矩：所有「定时器里」的 setPosition 前，必须先确认那个窗口还挂在屏上。
const assert = require('node:assert/strict');
const src = require('fs').readFileSync(__dirname + '/main.js', 'utf8');
const clamp = src.slice(src.indexOf('function clampTile'), src.indexOf('function applySize'));
assert.match(clamp, /alive\(w\)/, 'clampTile 要先 alive(w)');
const timer = src.slice(src.indexOf('量出卡片真高以后再摆'), src.indexOf('paint(); paintPanel();\n  L("设置打开")'));
assert.match(timer, /alive\(panel\)/, '设置卡摆放要先 alive(panel)');
assert.match(src, /function alive\(win\)/);
console.log('PASS: timer-driven setPosition guarded by alive()');
