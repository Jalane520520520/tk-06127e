"""Execute real startup-controller source with isolated Node shims, no phone.
Usage: python3 build/probe/test_startup_controller.py
Checks refusal boundaries and cleanup only; not real Android startup.
"""
import ast
import json
from pathlib import Path
import subprocess

here = Path(__file__).resolve().parent
syntax = ast.parse((here / 'test_full_startup.py').read_text())
controllers = [n.value for n in ast.walk(syntax) if isinstance(n, ast.Constant)
               and isinstance(n.value, str)
               and n.value.startswith('// Isolated full-startup controller.')]
assert len(controllers) == 1
config = {'dir': '/test/pending', 'url': 'http://127.0.0.1:12345/yb/report', 'token': 'test-only'}
controller = controllers[0].replace('CONFIG', json.dumps(config)).replace('REMOTE', json.dumps('/test'))
node = r'''
const assert=require('node:assert/strict'),vm=require('node:vm');
const source=JSON.parse(process.argv[1]),configPath='/sdcard/Download/yibudian_diag_config.json';
function scenario(options={}){
 const data=new Map();let launches=0,stops=0,alive=true,clock=0,stopAt=Infinity;
 if(options.existing)data.set(configPath,'preserve-original');
 const child={getEngine:()=>({id:2,isDestroyed:()=>!alive,forceStop:()=>{stops++;if(options.delayed)stopAt=clock+150;else if(!options.hung)alive=false;}})};
 const context={JSON,String,Error,Date:{now:()=>clock},sleep:ms=>{clock+=ms;if(clock>=stopAt)alive=false;},storages:{create:()=>({get:()=>!!options.on})},
  files:{ensureDir:()=>{},exists:p=>data.has(p),write:(p,s)=>data.set(p,s),read:p=>data.get(p),remove:p=>data.delete(p),listDir:()=>[]},
  engines:{myEngine:()=>({id:1}),all:()=>options.other?[{id:1},{id:9}]:[{id:1}],execScriptFile:()=>{launches++;if(options.throwLaunch)throw Error('launch failed');return child;}}};
 vm.runInNewContext(source,context);
 const result=JSON.parse(data.get('/test/result.json')),cleanup=JSON.parse(data.get('/test/cleanup.json'));
 return {data,launches,stops,result,cleanup};
}
for(const options of [{other:true},{on:true},{existing:true}]){
 const s=scenario(options);assert.equal(s.result.status,'error');assert.equal(s.launches,0);assert.equal(s.stops,0);
 if(options.existing)assert.equal(s.data.get(configPath),'preserve-original');else assert(!s.data.has(configPath));
}
let s=scenario();assert.equal(s.launches,1);assert.equal(s.stops,1);assert.equal(s.result.status,'running_before_cleanup');assert(s.cleanup.child_stopped&&s.cleanup.own_config_removed);assert(!s.data.has(configPath));
s=scenario({throwLaunch:true});assert.equal(s.result.status,'error');assert.equal(s.stops,0);assert(s.cleanup.own_config_removed);assert(!s.data.has(configPath));
s=scenario({delayed:true});assert.equal(s.stops,1);assert(s.cleanup.child_stopped,'wait for delayed destruction');
s=scenario({hung:true});assert.equal(s.stops,1);assert.equal(s.cleanup.child_stopped,false,'timeout must not claim stopped');
console.log('PASS: actual controller refuses other engines/saved-on/existing config; preserves existing file; success stops only child; launch exception removes own config; delayed stop awaited; hung stop reports false after deadline. NODE SHIMS ONLY, not Android startup.');
'''
r = subprocess.run(['node', '-e', node, json.dumps(controller)], capture_output=True, text=True, timeout=10)
print(r.stdout + r.stderr, end='')
raise SystemExit(r.returncode)
