"""Complete generated candidate startup against an isolated localhost receiver.
Usage: python3 build/probe/test_full_startup.py --phone SERIAL
Requires user-enabled AutoX accessibility and stopped saved state. Never sets permissions.
Candidate is run unmodified; controller refuses other engines or an existing config.
Only controller's child engine and own temporary config are cleaned up.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import ThreadingHTTPServer
from test_reporting import get
from make_timing import generate

HERE = Path(__file__).resolve().parent
BUILD = HERE.parent
ROOT = BUILD.parents[2]

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--phone', required=True)
    args = ap.parse_args()
    out = BUILD.parent / 'evidence/verify/recorder_1130/reporting/full_startup'
    out.mkdir(parents=True, exist_ok=True)
    adb = ['adb', '-s', args.phone]
    def run(cmd):
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        with (out / 'commands.log').open('a') as log:
            log.write('$ ' + ' '.join(cmd) + '\n' + r.stdout + r.stderr + f'\nEXIT={r.returncode}\n')
        if r.returncode:
            raise RuntimeError(r.stderr or r.stdout)
        return r.stdout
    def a(*cmd):
        return run(adb + list(cmd))
    def wait(remote, label):
        print(run([str(ROOT / '.venv/bin/python'), str(ROOT / 'Project/Funnel-Deal/tools/wait_for.py'), '--result', f'adb -s {args.phone} shell test -s {remote}', '--deadline', '25', '--every', '1', '--label', label]), flush=True)
    a('get-state')
    services = a('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')
    (out / 'accessibility_before.txt').write_text(services)
    assert 'org.autojs.autoxjs.v6/' in services, 'User must enable AutoX accessibility first'
    run([str(ROOT / 'tools/android'), '--serial', args.phone, 'serve', '--stop'])
    spec = importlib.util.spec_from_file_location('full_startup_receiver', BUILD / 'log_receiver.py')
    receiver = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(receiver)
    with tempfile.TemporaryDirectory(prefix='yb_startup_') as tmp:
        receiver.DATA = str(Path(tmp) / 'received')
        receiver.TOKEN = 'synthetic-local-startup-only'
        server = ThreadingHTTPServer(('127.0.0.1', 0), receiver.H)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        port = server.server_port
        base = f'http://127.0.0.1:{port}'
        remote = f'/sdcard/Download/yb_full_startup_{port}'
        config = {'dir': remote + '/pending', 'url': base + '/yb/report', 'token': receiver.TOKEN}
        candidate = generate((BUILD / 'dist/main.js').read_text(), reporting=True)
        (out / 'candidate.js').write_text(candidate)
        candidate_sha = hashlib.sha256(candidate.encode()).hexdigest()
        controller = '''// Isolated full-startup controller. No permission/UI operations.
let config=CONFIG, remote=REMOTE;
let configPath="/sdcard/Download/yibudian_diag_config.json";
let encoded=JSON.stringify(config), child=null, installed=false;
files.ensureDir(remote+"/result");
try {
 let others=engines.all().filter(function(e){return e.id!==engines.myEngine().id;});
 if(others.length)throw Error("Other scripts running; refusing startup broadcast");
 if(storages.create("yibudian").get("on",false)!==false)throw Error("Saved state is on; refusing test");
 if(files.exists(configPath))throw Error("Existing diagnostic config; refusing overwrite");
 files.write(configPath,encoded);installed=true;
 child=engines.execScriptFile(remote+"/candidate.js");
 sleep(5500);
 let alive=!child.getEngine().isDestroyed();
 files.write(remote+"/ready.json",JSON.stringify({status:alive?"running":"exited",engine:String(child.getEngine().id)}));
 sleep(6500);
 let beforeStop=!child.getEngine().isDestroyed();
 files.write(remote+"/result.json",JSON.stringify({status:beforeStop?"running_before_cleanup":"exited_early",engine:String(child.getEngine().id),pending:files.listDir(config.dir).filter(function(n){return /\\.json$/.test(n);}).length}));
} catch(e) {
 files.write(remote+"/result.json",JSON.stringify({status:"error",error:String(e)}));
} finally {
 if(child && !child.getEngine().isDestroyed())child.getEngine().forceStop();
 let stopDeadline=Date.now()+2000;
 while(child && !child.getEngine().isDestroyed() && Date.now()<stopDeadline)sleep(50);
 let removed=false;
 if(installed && files.exists(configPath) && String(files.read(configPath))===encoded)removed=files.remove(configPath);
 files.write(remote+"/cleanup.json",JSON.stringify({child_stopped:!child || child.getEngine().isDestroyed(),own_config_removed:removed,config_installed:installed}));
}
'''.replace('CONFIG', json.dumps(config)).replace('REMOTE', json.dumps(remote))
        (out / 'controller.js').write_text(controller)
        reversed_port = False
        try:
            a('reverse', '--no-rebind', f'tcp:{port}', f'tcp:{port}')
            reversed_port = True
            a('shell', 'mkdir', '-p', remote)
            a('push', str(out / 'candidate.js'), remote + '/candidate.js')
            a('push', str(out / 'controller.js'), remote + '/controller.js')
            a('shell', 'am', 'start', '-n', 'org.autojs.autoxjs.v6/org.autojs.autojs.external.shortcut.ShortcutActivity', '--es', 'path', remote + '/controller.js')
            wait(remote + '/ready.json', 'full candidate startup result')
            a('pull', remote + '/ready.json', str(out / 'ready.json'))
            ready = json.loads((out / 'ready.json').read_text())
            assert ready['status'] == 'running', ready
            with (out / 'running.png').open('wb') as image:
                subprocess.run(adb + ['exec-out', 'screencap', '-p'], stdout=image, check=True, timeout=15)
            devices = json.loads(get(base + '/yb/devices', receiver.TOKEN))
            assert len(devices) == 1, devices
            dev = devices[0]['dev']
            raw = get(base + f'/yb/file/{dev}/yibudian.log', receiver.TOKEN)
            reports = get(base + f'/yb/file/{dev}/reports.jsonl', receiver.TOKEN)
            (out / 'received.log').write_text(raw)
            (out / 'metadata.jsonl').write_text(reports)
            rows = [json.loads(line) for line in reports.splitlines()]
            assert all(row['ver'] == '0.27-diag-report' for row in rows)
            build = candidate.split('let BUILD = "', 1)[1].split('"', 1)[0]
            assert all(row['build'] == build and row['lost'] == 0 for row in rows)
            assert 'anchor wall=' in raw and 'background.enter' in raw and 'act.result' in raw
            assert 'touch.accept' not in raw and 'sticker.press.enter' not in raw, 'Unexpected send-path execution'
            wait(remote + '/cleanup.json', 'candidate self cleanup result')
            for name in ('result.json', 'cleanup.json'):
                a('pull', remote + '/' + name, str(out / name))
            result = json.loads((out / 'result.json').read_text())
            cleanup = json.loads((out / 'cleanup.json').read_text())
            assert result['status'] == 'running_before_cleanup', result
            assert cleanup['child_stopped'] and cleanup['own_config_removed'], cleanup
            services_after = a('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')
            (out / 'accessibility_after.txt').write_text(services_after)
            assert services == services_after, 'Accessibility state changed during test'
            summary = {'status':'pass','scope':'unmodified full candidate startup on stopped desktop; real background records to isolated receiver','candidate_sha256':candidate_sha,'build':build,'batches_received':len(rows),'records_received':len(raw.splitlines()),'cleanup':cleanup,'not_verified':['customer network/device','production server connection','visible sticker output','original bug root cause']}
            (out / 'summary.json').write_text(json.dumps(summary, indent=2))
            print('PASS: full candidate alive; actual background records received; no send path; own child/config cleaned; permissions unchanged', flush=True)
        finally:
            if reversed_port:
                a('reverse', '--remove', f'tcp:{port}')
            server.shutdown()
            server.server_close()

if __name__ == '__main__':
    main()
