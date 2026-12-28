"""Run the exact release on stopped test phone, verify production GET; no UI sends.
The release is pkg/main.js (python3 build/make_dist.py --package): dist/ has no report address or token.
Usage: python3 build/probe/test_release_startup.py --phone SERIAL
"""
import argparse, hashlib, json, re, subprocess, urllib.request
from pathlib import Path

B=Path(__file__).resolve().parents[1]
ROOT=B.parents[2]
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--phone',required=True);args=ap.parse_args()
    out=B.parent/'evidence/push_v028';out.mkdir(exist_ok=True)
    def run(cmd):
        p=subprocess.run(cmd,capture_output=True,text=True,timeout=35)
        with (out/'phone_commands.log').open('a') as f:f.write('$ '+' '.join(cmd)+'\n'+p.stdout+p.stderr+'\nEXIT='+str(p.returncode)+'\n')
        if p.returncode:raise RuntimeError('Command failed; see phone_commands.log')
        return p.stdout
    adb=['adb','-s',args.phone]
    def a(*cmd):return run(adb+list(cmd))
    src=(B/'pkg/main.js').read_text();version=re.search(r'let VERSION = "([^"]+)"',src)[1];build=re.search(r'let BUILD = "([^"]+)"',src)[1]
    url=re.search(r'RPT_URL = "([^"]+)"',src)[1];token=re.search(r'RPT_TK = "([^"]+)"',src)[1]
    def get(path):
        req=urllib.request.Request(url.rsplit('/yb/report',1)[0]+path,headers={'X-Token':token})
        with urllib.request.urlopen(req,timeout=30) as r:return r.read().decode()
    before=a('shell','settings','get','secure','enabled_accessibility_services');(out/'accessibility_before.txt').write_text(before)
    assert 'org.autojs.autoxjs.v6/' in before
    remote='/sdcard/Download/yb_release_'+build
    controller='''let remote=REMOTE, child=null;
files.ensureDir(remote+"/result");
try {
 if(engines.all().some(function(e){return e.id!==engines.myEngine().id;}))throw Error("Other engines running");
 if(storages.create("yibudian").get("on",false)!==false)throw Error("Saved on; refusing");
 child=engines.execScriptFile(remote+"/candidate.js");sleep(14000);
 files.write(remote+"/ready.json",JSON.stringify({alive:!child.getEngine().isDestroyed(),dev:storages.create("yibudian").get("devId")}));
} catch(e){files.write(remote+"/ready.json",JSON.stringify({error:String(e)}));}
finally {
 if(child&&!child.getEngine().isDestroyed())child.getEngine().forceStop();
 let until=Date.now()+2000;while(child&&!child.getEngine().isDestroyed()&&Date.now()<until)sleep(50);
 files.write(remote+"/cleanup.json",JSON.stringify({stopped:!child||child.getEngine().isDestroyed()}));
}
'''.replace('REMOTE',json.dumps(remote))
    (out/'controller.js').write_text(controller)
    a('shell','mkdir','-p',remote);a('push',str(B/'pkg/main.js'),remote+'/candidate.js');a('push',str(out/'controller.js'),remote+'/controller.js')
    a('shell','am','start','-n','org.autojs.autoxjs.v6/org.autojs.autojs.external.shortcut.ShortcutActivity','--es','path',remote+'/controller.js')
    run([str(ROOT/'.venv/bin/python'),str(ROOT/'Project/Funnel-Deal/tools/wait_for.py'),'--result',f'adb -s {args.phone} shell test -s {remote}/cleanup.json','--deadline','35','--every','1'])
    for name in ['ready.json','cleanup.json']:a('pull',remote+'/'+name,str(out/name))
    ready=json.loads((out/'ready.json').read_text());cleanup=json.loads((out/'cleanup.json').read_text())
    assert ready.get('alive') and cleanup['stopped'],(ready,cleanup)
    dev=ready['dev'];reports=get('/yb/file/'+dev+'/reports.jsonl');raw=get('/yb/file/'+dev+'/yibudian.log')
    rows=[json.loads(l) for l in reports.splitlines()];rows=[r for r in rows if r.get('build')==build]
    diag=[r for r in rows if r.get('kind')=='diagnostic'];ordinary=[r for r in rows if r.get('kind')!='diagnostic']
    assert diag and ordinary, 'Production diagnostic and ordinary reports both required'
    assert all(r.get('ver')==version for r in rows)
    assert 'anchor wall=' in raw and 'background.enter' in raw
    (out/'release_metadata.jsonl').write_text('\n'.join(json.dumps(r,ensure_ascii=False) for r in rows)+'\n')
    # Save only this diagnostic session's lines, not historical phone logs.
    wall=int(diag[0]['session'].split('-')[0]);anchor='anchor wall='+str(wall)
    tail=raw[raw.rfind('\n',0,raw.index(anchor))+1:]
    (out/'release_received.log').write_text(tail)
    assert 'touch.accept' not in tail and 'sticker.press.enter' not in tail
    after=a('shell','settings','get','secure','enabled_accessibility_services');(out/'accessibility_after.txt').write_text(after);assert before==after
    result={'status':'pass','version':version,'build':build,'sha256':hashlib.sha256(src.encode()).hexdigest(),'diagnostic_batches':len(diag),'ordinary_batches':len(ordinary),'cleanup':cleanup,'not_verified':['client updated','client network','visible sticker output','lag root cause']}
    (out/'production_startup.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
if __name__=='__main__':main()
