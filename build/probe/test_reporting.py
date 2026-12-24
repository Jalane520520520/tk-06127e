"""Real filesystem + unchanged receiver roundtrip; optional AutoX USB test.
Usage: python3 build/probe/test_reporting.py [--phone SERIAL]
Only synthetic diagnostic records; binds localhost; temporary USB reverse is removed.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import urllib.request
from http.server import ThreadingHTTPServer

HERE = Path(__file__).resolve().parent
BUILD = HERE.parent
ROOT = BUILD.parents[2]

def run(*args, **kwargs):
    return subprocess.run(args, check=True, text=True, capture_output=True, timeout=30, **kwargs).stdout

def get(url, token):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'X-Token': token}), timeout=10).read().decode()

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--phone')
    args = ap.parse_args()
    out = BUILD.parent / 'evidence/verify/recorder_1130/reporting'
    out.mkdir(parents=True, exist_ok=True)
    spec = importlib.util.spec_from_file_location('receiver_test', BUILD / 'log_receiver.py')
    receiver = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(receiver)
    with tempfile.TemporaryDirectory(prefix='yb_diag_') as tmp:
        receiver.DATA = str(Path(tmp) / 'received')
        receiver.TOKEN = 'synthetic-local-test-only'
        server = ThreadingHTTPServer(('127.0.0.1', 0), receiver.H)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        port = server.server_port
        base = f'http://127.0.0.1:{port}'
        try:
            # Exercise actual spool with real OS files and real HTTP from Node.
            node = r'''
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const create=require(process.argv[1]),dir=process.argv[2],url=process.argv[3],token=process.argv[4];
const io={list:()=>fs.readdirSync(dir),read:n=>fs.readFileSync(path.join(dir,n),'utf8'),write:(n,s)=>fs.writeFileSync(path.join(dir,n),s),rename:(a,b)=>{fs.renameSync(path.join(dir,a),path.join(dir,b));return true;},remove:n=>{fs.unlinkSync(path.join(dir,n));return true;},size:n=>fs.statSync(path.join(dir,n)).size};
(async()=>{
 let q=create(io,{dev:'syntheticnode01',ver:'0.27-diag-report',build:'synthetic',session:'node-original'});
 const log='100 tid=7 ctx=act:99 touch.accept event=99\n101 tid=7 ctx=act:99 sticker.press.enter call=1\n102 tid=7 ctx=act:99 sticker.press.exit call=1 result=false\n103 tid=7 ctx=act:99 act.result event=99 reason=synthetic_failure\n';
 q.add(log,0);const file=q.pending()[0],before=io.read(file);
 async function response(t){let r=await fetch(url,{method:'POST',headers:{'X-Token':t,'Content-Type':'application/json'},body:before,signal:AbortSignal.timeout(10000)});return {statusCode:r.status,body:await r.json()};}
 let rejected=await response('wrong-test-token');assert.equal(rejected.statusCode,403);
 assert.equal(q.sendOne(()=>rejected).status,'retry');assert.equal(io.read(file),before);
 q=create(io,{dev:'syntheticnode01',ver:'0.27-diag-report',build:'synthetic',session:'node-restarted'});
 let accepted=await response(token);assert.equal(q.sendOne(()=>accepted).status,'acked');assert.equal(q.pending().length,0);
 console.log(JSON.stringify({status:'pass',rejected_status:rejected.statusCode,recovered_session:JSON.parse(before).session,log:log,pending:0}));
})().catch(e=>{console.error(e);process.exit(1)});
'''
            spooldir = Path(tmp) / 'node-spool'
            spooldir.mkdir()
            node_result = json.loads(run('node', '-e', node, str(HERE / 'diagnostic_spool.js'), str(spooldir), base + '/yb/report', receiver.TOKEN))
            raw = get(base + '/yb/file/syntheticnode01/yibudian.log', receiver.TOKEN)
            assert raw == node_result['log']
            meta = json.loads(get(base + '/yb/file/syntheticnode01/reports.jsonl', receiver.TOKEN))
            assert meta['session'] == 'node-original' and meta['seq'] == 1
            (out / 'node_result.json').write_text(json.dumps(node_result, indent=2))
            (out / 'node_received.log').write_text(raw)
            print('PASS: real filesystem; HTTP403 retained; new sender recovered original session; HTTP200/ok ack; GET exact log and metadata', flush=True)
            if args.phone:
                phone_test(args.phone, port, base, receiver.TOKEN, out)
        finally:
            server.shutdown()
            server.server_close()

def phone_test(serial, port, base, token, out):
    from make_timing import HELPER
    adb = ['adb', '-s', serial]
    def a(*cmd):
        text = run(*adb, *cmd)
        with (out / 'phone_commands.log').open('a') as f:
            f.write('adb ' + ' '.join(cmd[:4]) + '\n' + text + '\n')
        return text
    a('get-state')
    run(str(ROOT / 'tools/android'), '--serial', serial, 'serve', '--stop')
    remote = '/sdcard/Download/yb_report_test_' + str(port)
    support = (HERE / 'diagnostic_spool.js').read_text() + '\n' + (HERE / 'diagnostic_transport.js').read_text()
    config = {'dir': remote + '/pending', 'url': base + '/yb/report', 'token': token}
    meta = {'dev': 'syntheticphone01', 'ver': '0.27-diag-report', 'build': 'synthetic', 'session': 'phone-original-' + str(port)}
    init = '\nlet config=' + json.dumps(config) + ';\nlet meta=' + json.dumps(meta) + ';\n'
    # Use actual recorder writer in phase one, without running any business code.
    helper = HELPER.replace('while (true) {', 'while (testRunning) {')
    original = 'files.append("/sdcard/Download/yibudian_timing.log", pending.join("\\n") + "\\n" +\n          now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\\n");'
    assert original in helper
    helper = helper.replace(original, 'transport.save(pending.join("\\n") + "\\n" + now() + " recorder.health lost_total=" + lost + " write_errors=" + writeErrors + "\\n", lost);')
    phase1 = support + init + '''
let testRunning=true;
function now(){return android.os.SystemClock.uptimeMillis();}
let transport=diagnosticTransport(Object.assign({},config,{token:"wrong-test-token"}),meta);
''' + helper + '''
try {
 let event=now();
 dMark("touch.entry",undefined,"event="+event);
 dMark("touch.accept",undefined,"event="+event);
 dWrap("act",function(){dNative("synthetic.press",function(){return false;});dMark("act.result",undefined,"event="+event+" reason=synthetic_failure");},true)(event);
 let deadline=now()+5000;while(DN.get() && now()<deadline)sleep(50);
 if(DN.get())throw Error("writer deadline; pending="+DN.get());
 let before=transport.pending(),first=String(files.read(config.dir+"/"+before[0]));
 let outcome=transport.upload();
 if(outcome.status!=="retry" || transport.pending().length!==before.length)throw Error("failed upload removed batch");
 files.write(config.dir+"/../phase1.json",JSON.stringify({status:"retained",outcome:outcome,count:before.length,body:JSON.parse(first),lost:DD.get()}));
} catch(e){files.write(config.dir+"/../phase1.json",JSON.stringify({status:"error",error:String(e)}));}
finally {testRunning=false;}
'''
    phase2 = support + init + '''
try {
 meta.session="phone-restarted";
 let transport=diagnosticTransport(config,meta),outcomes=[];
 let before=transport.pending().length;
 outcomes=transport.drain();
 for(let i=0;i<outcomes.length;i++){
   if(outcomes[i].status!=="acked")throw Error(JSON.stringify(outcomes[i]));
 }
 files.write(config.dir+"/../phase2.json",JSON.stringify({status:transport.pending().length?"incomplete":"acked",before:before,pending:transport.pending().length,outcomes:outcomes}));
} catch(e){files.write(config.dir+"/../phase2.json",JSON.stringify({status:"error",error:String(e)}));}
'''
    a('reverse', '--no-rebind', f'tcp:{port}', f'tcp:{port}')
    try:
        results = []
        for i, code in enumerate([phase1, phase2], 1):
            script = out / f'phone_phase{i}.js'
            script.write_text(code)
            a('push', str(script), f'/sdcard/Download/yb_report_phase{i}_{port}.js')
            a('shell', 'am', 'start', '-n', 'org.autojs.autoxjs.v6/org.autojs.autojs.external.shortcut.ShortcutActivity', '--es', 'path', f'/sdcard/Download/yb_report_phase{i}_{port}.js')
            target = remote + f'/phase{i}.json'
            wait_cmd = f'adb -s {serial} shell test -s {target}'
            print(run(str(ROOT / '.venv/bin/python'), str(ROOT / 'Project/Funnel-Deal/tools/wait_for.py'), '--result', wait_cmd, '--deadline', '25', '--every', '1', '--label', f'phone phase{i} result'), flush=True)
            a('pull', target, str(out / f'phone_phase{i}.json'))
            result = json.loads((out / f'phone_phase{i}.json').read_text())
            assert result['status'] == ('retained' if i == 1 else 'acked'), result
            results.append(result)
        body = results[0]['body']
        received = get(base + '/yb/file/syntheticphone01/yibudian.log', token)
        reports = [json.loads(line) for line in get(base + '/yb/file/syntheticphone01/reports.jsonl', token).splitlines()]
        assert received == body['log'], 'exact recorder body mismatch'
        assert len(reports) == results[0]['count'] == results[1]['before'] == 1
        for k in ['dev','ver','build','session','seq','lost']:
            assert reports[0][k] == body[k], k
        for stage in ['anchor','touch.entry','touch.accept','act.enter','synthetic.press.enter','synthetic.press.exit','result=false','act.result','act start=','recorder.health']:
            assert stage in received, stage
        assert results[0]['lost'] == 0 and results[1]['pending'] == 0
        (out / 'phone_received.log').write_text(received)
        (out / 'phone_received_metadata.json').write_text(json.dumps(reports, indent=2))
        final = {'status':'pass','scope':'AutoX6.6.8 synthetic recorder -> disk -> rejected HTTP -> second script -> unchanged receiver -> authenticated GET exact bytes','records':len(received.splitlines()),'batches':len(reports),'lost':0,'pending':0,'sha256':hashlib.sha256(received.encode()).hexdigest(),'not_verified':['WeChat visible output','client device/network','process kill or power-loss durability','production server connection']}
        (out / 'phone_roundtrip.json').write_text(json.dumps(final, indent=2))
        print('PASS: AutoX recorder/file/HTTP403 retention; fresh script recovery; receiver GET exact bytes and identity; lost=0 pending=0', flush=True)
    finally:
        a('reverse', '--remove', f'tcp:{port}')

if __name__ == '__main__':
    main()
