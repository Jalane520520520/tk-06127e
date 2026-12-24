// Local recorder contract; desktop stubs do NOT establish Android performance.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const s = fs.readFileSync(__dirname + '/timing_local.js', 'utf8');
const a = s.indexOf('let DQ = new java.util.concurrent.ConcurrentLinkedQueue();');
const b = s.indexOf('threads.start(function () {', a);
let clock = 100;
class Queue { constructor(){this.q=[];} offer(x){this.q.push(x);return true;} poll(){return this.q.length?this.q.shift():null;} }
class Atomic { constructor(n){this.n=n;} get(){return this.n;} incrementAndGet(){return ++this.n;} decrementAndGet(){return --this.n;} getAndSet(n){const v=this.n;this.n=n;return v;} }
class MapLike { constructor(){this.m=new Map();} get(k){return this.m.has(k)?this.m.get(k):null;} put(k,v){this.m.set(k,v);} remove(k){this.m.delete(k);} }
const ctx={now:()=>clock++, java:{util:{concurrent:{ConcurrentLinkedQueue:Queue,ConcurrentHashMap:MapLike,atomic:{AtomicInteger:Atomic}}},lang:{ThreadLocal:class {constructor(){this.v=null;}get(){return this.v;}set(v){this.v=v;}},Thread:{currentThread:()=>({getId:()=>7})}}}};
vm.createContext(ctx);
vm.runInContext(s.slice(a,b)+'\nthis.wrap=dWrap;this.native=dNative;this.mark=dMark;this.queue=DQ;this.count=DN;this.lost=DD;',ctx);
let entered=false;
const result=ctx.native('sample',()=>{
  entered=ctx.queue.q.some(x=>String(x).includes('sample.enter'));
  return false;
});
assert(entered,'entry must be observable before native call returns');
assert.equal(result,false);
assert(ctx.queue.q.some(x=>String(x).includes('sample.exit')&&String(x).includes('result=false')));
const error=new Error('original');
assert.throws(()=>ctx.native('bad',()=>{throw error;}),e=>e===error);
assert(ctx.queue.q.some(x=>String(x).includes('bad.throw')));
let wrappedEntry=false;
const obj={v:4, fn:ctx.wrap('act',function(n){wrappedEntry=ctx.queue.q.some(x=>String(x).includes('act.enter')); return this.v+n;},true)};
assert.equal(obj.fn(6),10); assert(wrappedEntry);
ctx.queue.q=[];ctx.count.n=0;ctx.lost.n=0;
for(let i=0;i<12005;i++)ctx.mark('overflow');
assert.equal(ctx.queue.q.length,12000);assert.equal(ctx.count.get(),12000);assert.equal(ctx.lost.get(),5);
for(const name of ['touch.entry','touch.accept','touch.drop.busy','touch.drop.stopped','touch.drop.outside','touch.drop.accessibility','touch.drop.unreadable'])assert(s.includes(name),name);
assert(s.includes('if (on && !busy) { busy = true;'));
assert(s.includes('Q.offer(e.getEventTime());'));
assert(!s.includes('http.postJson('));
assert(s.includes('pending.length = 0;'),'writer retains batch until append succeeds');
assert(s.includes('write_errors='));
console.log('PASS: entry-before-call; false result; original throw/this/args; bounded 12000 records + explicit losses; all touch gates; local-only writer retry contract');
