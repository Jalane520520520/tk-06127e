// Test actual AutoX adapter with a documented-files API shim; not a phone substitute.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const data=new Map();let posts=0,reject=false;
const ctx={Date,JSON,Object,Error,Number,String,module:{exports:{}},files:{
 ensureDir:()=>{},listDir:()=>[...data.keys()],read:p=>data.get(p.split('/').pop()),write:(p,s)=>data.set(p.split('/').pop(),s),
 rename:(p,b)=>{let n=p.split('/').pop();data.set(b,data.get(n));data.delete(n);return true;},remove:p=>data.delete(p.split('/').pop())
},java:{io:{File:function(p){this.length=()=>Buffer.byteLength(data.get(p.split('/').pop())||'');}}},http:{postJson:(url,body,options)=>{posts++;assert.equal(options.headers['X-Token'],'test');return {statusCode:reject?403:200,body:{json:()=>({ok:!reject})}};}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/diagnostic_spool.js','utf8')+'\n'+fs.readFileSync(__dirname+'/diagnostic_transport.js','utf8')+'\nthis.create=diagnosticTransport;',ctx);
const t=ctx.create({dir:'/test',url:'http://localhost/yb/report',token:'test'},{dev:'synthetic00001',ver:'test',build:'test',session:'drain'});
for(let i=0;i<20;i++)t.save('record '+i+'\n',0);
reject=true;assert.equal(t.drain().length,1);assert.equal(posts,1);assert.equal(t.pending().length,20);
reject=false;assert.equal(t.drain().length,16);assert.equal(t.pending().length,4);assert.equal(t.drain().length,4);assert.equal(t.pending().length,0);
console.log('PASS: adapter drains up to 16 batches; stops on rejected upload; all 20 retained then recovered');
