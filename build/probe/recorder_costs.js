// Local isolated primitive cost survey. No UI, network, permissions or WeChat.
let out = '/sdcard/Download/yibudian_recorder_costs_v1.json';
try {
  let System = java.lang.System, Thread = java.lang.Thread;
  let clock = android.os.SystemClock;
  let q = new java.util.concurrent.ConcurrentLinkedQueue();
  let counter = new java.util.concurrent.atomic.AtomicInteger(0);
  let map = new java.util.concurrent.ConcurrentHashMap(); map.put('test', 'act');
  let local = new java.lang.ThreadLocal(); local.set('act');
  let array = [], n = 200, rows = [];
  let ops = [
    ['js_noop', function(){return 1;}],
    ['clock', function(){return clock.uptimeMillis();}],
    ['thread_lookup', function(){return String(java.lang.Thread.currentThread().getId());}],
    ['cached_thread_class', function(){return String(Thread.currentThread().getId());}],
    ['atomic', function(){return counter.incrementAndGet();}],
    ['map', function(){return map.get('test');}],
    ['threadlocal', function(){return local.get();}],
    ['java_queue', function(){q.offer('test');}],
    ['js_array', function(){array.push([1, 'enter', 3]);}],
    ['js_format', function(){return 123 + ' tid=' + '7' + ' ctx=' + 'act' + ' root.enter call=' + 5;}]
  ];
  for (let j=0;j<ops.length;j++) {
    let op=ops[j][1]; for(let k=0;k<10;k++)op();
    let samples=[];
    for(let round=0;round<3;round++) {
      let start=System.nanoTime(); for(let k=0;k<n;k++)op();
      samples.push((System.nanoTime()-start)/n/1000000);
    }
    rows.push({operation:ops[j][0], ms_per_call:samples});
  }
  files.write(out, JSON.stringify({status:'measured', iterations:n, rows:rows, scope:'primitive survey, not end-to-end'},null,2));
} catch(e) {files.write(out,JSON.stringify({status:'error',error:String(e)}));}
