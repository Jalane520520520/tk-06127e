// 计时包装器不改变返回值、异常、this、参数；阶段上下文可嵌套。
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const s = fs.readFileSync(__dirname + '/timing_local.js', 'utf8');
const a = s.indexOf('let DQ = new java.util.concurrent.ConcurrentLinkedQueue();');
const b = s.indexOf('threads.start(function () {', a);
assert(a >= 0 && b > a);
let clock = 100;
class Queue { constructor() { this.q = []; } offer(x) { this.q.push(x); } }
class Atomic { constructor(n) { this.n = n; } get() { return this.n; } incrementAndGet() { return ++this.n; } }
class MapLike { constructor() { this.m = new Map(); } get(k) { return this.m.has(k) ? this.m.get(k) : null; } put(k,v) { this.m.set(k,v); } remove(k) { this.m.delete(k); } }
const ctx = {now:()=>clock++, java:{util:{concurrent:{ConcurrentLinkedQueue:Queue,ConcurrentHashMap:MapLike,atomic:{AtomicInteger:Atomic}}},lang:{ThreadLocal:class {constructor(){this.v=null;}get(){return this.v;}set(v){this.v=v;}},Thread:{currentThread:()=>({getId:()=>7})}}}};
vm.createContext(ctx);
vm.runInContext(s.slice(a,b) + '\nthis.wrap=dWrap;this.native=dNative;this.queue=DQ;',ctx);
const obj={v:4,fn:ctx.wrap('act',function(n){return this.v+n;},true)};
assert.equal(obj.fn(6),10);
const error=new Error('original');
assert.throws(()=>ctx.wrap('fail',()=>{throw error;},true)(),e=>e===error);
assert.equal(ctx.native('native',()=>23),23);
assert.throws(()=>ctx.native('nativeFail',()=>{throw error;}),e=>e===error);
assert(ctx.queue.q.some(x=>String(x).includes('ctx=act:6 act')));
assert(!s.includes('http.postJson('));
assert(s.includes('RPT_TK = "LOCAL-DISABLED"'));
assert(s.includes('if (on && !busy) { busy = true; dMark("touch.accept"'));
assert.equal((s.match(/Q\.offer\(e\.getEventTime\(\)\);/g)||[]).length,1);
console.log('PASS: wrapper return/throw/this/args/context; original tap gate retained; upload disabled');
