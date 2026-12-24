"""Independent reporting generation contract; does not run business sends.
Usage: python3 build/probe/test_generation.py
"""
from pathlib import Path
import re
from make_timing import generate

build = Path(__file__).resolve().parents[1]
source = (build / 'dist/main.js').read_text()
local, report = generate(source), generate(source, reporting=True)
for candidate in (local, report):
    assert candidate.count('Q.offer(e.getEventTime());') == source.count('Q.offer(e.getEventTime());') == 1
    assert 'if (on && !busy) { busy = true; dMark("touch.accept"' in candidate
    assert 'dMark("act.result", undefined, "event=" + r.t0' in candidate
    assert '(String(res).indexOf("出错") === 0 ? "出错" : String(res))' in candidate
    assert 'lost !== lastLost' in candidate and 'lastLost = lost;' in candidate
    assert 'pending.length < 64' in candidate
    assert 'RPT_TK = "LOCAL-DISABLED"' in candidate
    # Never echo the production credential, including upon test failure.
    credential = re.search(r'RPT_TK\s*=\s*"([^"]+)"', source).group(1)
    assert credential not in candidate, 'production credential leaked into candidate'
assert 'http.postJson(' not in local
assert report.count('http.postJson(') == 1
assert '0.27-diag-report' in report
assert 'DTransport.save(' in report and 'DTransport.drain()' in report
assert 'yibudian_diag_config.json' in report
assert 'lastTry = 0, lastOk = 0' not in report
assert report.index('let DTransport =') < report.index('let DQ =')
print('PASS: both generators; production credential absent; original send gate/one offer; final reason; bounded batches; no repeated empty loss reports; explicit reporting config')
