"""Verify isolation of the saved synthetic AutoX reporting test.
Usage: python3 build/probe/test_reporting_safety.py
Read-only checks: no network/device actions; never print credentials.
"""
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

build = Path(__file__).resolve().parents[1]
evidence = build.parent / 'evidence/verify/recorder_1130/reporting'
sys.path.insert(0, str(build))
import make_dist
try:  # 口令不在仓库里，只在本机 report.local.json；没有这份文件就没有口令可泄露，跳过那一项
    _, production_token = make_dist.read_report_config(make_dist.REPORT_CONFIG)
except ValueError:
    production_token = None
for phase in (1, 2):
    script = (evidence / f'phone_phase{phase}.js').read_text()
    config = json.loads(re.search(r'let config=(\{[^\n]+\});', script).group(1))
    meta = json.loads(re.search(r'let meta=(\{[^\n]+\});', script).group(1))
    url = urlsplit(config['url'])
    assert url.scheme == 'http' and url.hostname == '127.0.0.1'
    assert url.path == '/yb/report' and url.port
    assert config['token'] == 'synthetic-local-test-only'
    assert config['dir'] == f'/sdcard/Download/yb_report_test_{url.port}/pending'
    assert meta['dev'] == 'syntheticphone01' and meta['build'] == 'synthetic'
    assert production_token is None or production_token not in script, 'production credential must not enter test scripts'
    for forbidden in ('settings put', 'events.broadcast', '.forceStop(', 'press(', 'click(', 'shell(', 'stopAll('):
        assert forbidden not in script, 'test must not operate UI, permissions, or other scripts'
    assert 'files.remove' in script  # only dedicated spool file removal through adapter
first = json.loads((evidence / 'phone_phase1.json').read_text())
second = json.loads((evidence / 'phone_phase2.json').read_text())
assert first['status'] == 'retained' and first['outcome']['status'] == 'retry'
assert second['status'] == 'acked' and second['pending'] == 0
body = first['body']
assert (evidence / 'phone_received.log').read_text() == body['log']
metadata = json.loads((evidence / 'phone_received_metadata.json').read_text())
assert len(metadata) == 1
for key in ('dev', 'ver', 'build', 'session', 'seq', 'lost'):
    assert metadata[0][key] == body[key]
summary = json.loads((evidence / 'phone_roundtrip.json').read_text())
assert summary['status'] == 'pass' and summary['lost'] == summary['pending'] == 0
print('PASS: loopback-only test configuration; dedicated test directory; synthetic identity/token; production credential absent; no UI/permission/other-engine actions; retained/recovered evidence and exact received body verified')
