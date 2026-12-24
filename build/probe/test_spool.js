// Same spool logic runs under Node and AutoX. Real receiver test is separate.
const assert = require('node:assert/strict');
const create = require('./diagnostic_spool.js');
const data = new Map(); let failWrite=false, failRename=false;
const io={
 list:()=>Array.from(data.keys()), read:n=>{if(!data.has(n))throw Error('missing');return data.get(n);},
 write:(n,s)=>{if(failWrite)throw Error('disk');data.set(n,s);},
 rename:(a,b)=>{if(failRename)return false;data.set(b,data.get(a));data.delete(a);return true;},
 remove:n=>data.delete(n), size:n=>Buffer.byteLength(data.get(n)||'')
};
const meta={dev:'test00000001',ver:'0.27-diag',build:'testbuild',session:'session1'};
let queue=create(io,meta,{maxBytes:5000,maxBatchBytes:2000});
failWrite=true;assert.throws(()=>queue.add('entry\n',0));assert.equal(data.size,0);failWrite=false;
failRename=true;assert.throws(()=>queue.add('entry\n',0));assert([...data.keys()].some(n=>n.endsWith('.tmp')));
const retainedNames=io.list();for(let i=0;i<3;i++)assert.throws(()=>queue.add('entry\n',0));assert.deepEqual(io.list(),retainedNames,'rename retries reuse the same disk slot');failRename=false;
queue=create(io,meta,{maxBytes:5000,maxBatchBytes:2000});
assert.equal(queue.pending().length,1,'recover complete tmp after restart');
let first=queue.pending()[0], before=io.read(first), body=JSON.parse(before);
assert.equal(body.session,meta.session);assert.equal(body.build,meta.build);assert.equal(body.dev,meta.dev);
for(const response of [null,{statusCode:500,body:{ok:true}},{statusCode:200,body:{ok:false}},{statusCode:200,body:{}}]){
 assert.equal(queue.sendOne(()=>response).status,'retry');assert.equal(io.read(first),before);
}
queue=create(io,{...meta,session:'session2'},{maxBytes:5000,maxBatchBytes:2000});
let sent;
assert.equal(queue.sendOne(b=>{sent=b;return {statusCode:200,body:{ok:true}};}).status,'acked');
assert.equal(sent.session,'session1','restart preserves original session');assert(!data.has(first));
data.set('broken.json','broken');
assert.equal(queue.sendOne(()=>{throw Error('must not send corrupt')}).status,'corrupt');assert(data.has('broken.json.bad'));assert(!data.has('broken.json'));
queue.add('after corrupt\n',0);assert.equal(queue.sendOne(()=>({statusCode:200,body:{ok:true}})).status,'acked');
data.clear();queue=create(io,meta,{maxBytes:200,maxBatchBytes:2000});
assert.throws(()=>queue.add('x'.repeat(500),0),/full/);assert.equal(data.size,0);
queue=create(io,meta,{maxBytes:5000,maxBatchBytes:200});assert.throws(()=>queue.add('x'.repeat(500),0),/batch/);
console.log('PASS: write/rename failure retained; restart/tmp recovery; bad acknowledgements retained; session/build/device preserved; ack only removes own batch; corrupt/full/oversize explicit');
