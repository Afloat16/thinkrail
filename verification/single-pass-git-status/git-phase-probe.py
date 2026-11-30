import concurrent.futures
import hashlib
import json
import os
import resource
import statistics
import subprocess
import time
from pathlib import Path

os.sched_setaffinity(0, {2})
root = Path('/workspace/scratch/bca8d20cf45d/systems_new/thinkrail-git-corpus')
refs = ['d32c6a13ff98109b916321113cbe08eaf2502677', '0880a5563c41650f4f9e011f0a61a974c0a0e930']
pool = concurrent.futures.ThreadPoolExecutor(max_workers=2)

def run(flags):
    return subprocess.check_output(['git', 'diff', *flags, '-z', '--end-of-options', *refs, '--'], cwd=root)

def fields(data):
    return data.decode().rstrip('\0').split('\0') if data else []

def counts(parts):
    out = {}
    i = 0
    while i < len(parts):
        added, removed, path = parts[i].split('\t', 2)
        i += 1
        if not path:
            path = parts[i + 1]
            i += 2
        if added != '-' and removed != '-':
            out[path] = {'added': int(added), 'removed': int(removed)}
    return out

def statuses(parts, raw=False):
    out = []
    i = 0
    while i < len(parts) and (not raw or parts[i].startswith(':')):
        code = parts[i].rsplit(' ', 1)[-1] if raw else parts[i]
        path = parts[i + 1]
        i += 2
        if code[0] in 'RC':
            path = parts[i]
            i += 1
        out.append((code, path))
    return out, i

def phase(lane):
    if lane == 'baseline':
        tasks = [pool.submit(run, [flag]) for flag in ['--name-status', '--numstat']]
        named, numbered = [task.result() for task in tasks]
        changes, _ = statuses(fields(named))
        totals = counts(fields(numbered))
    else:
        parts = fields(run(['--raw', '--numstat']))
        changes, stop = statuses(parts, raw=True)
        totals = counts(parts[stop:])
    return sorted([{'code': code, 'path': path, **totals.get(path, {})} for code, path in changes], key=lambda x:x['path'])

expected = phase('baseline')
assert phase('candidate') == expected
for lane in ['baseline', 'candidate']:
    phase(lane)
runs = []
for lane in ['baseline', 'candidate', 'candidate', 'baseline', 'baseline', 'candidate', 'candidate', 'baseline']:
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    started = time.perf_counter()
    result = phase(lane)
    elapsed = time.perf_counter() - started
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    assert result == expected
    runs.append({'lane': lane, 'seconds': elapsed, 'child_cpu_seconds': after.ru_utime + after.ru_stime - before.ru_utime - before.ru_stime})
pool.shutdown()
report = {'repository': 'JetBrains/thinkrail', 'from': refs[0], 'to': refs[1], 'release_range': 'v0.4.0 to v0.5.0', 'scope': 'Native Git diff phase only, proposed parser prototype; not a production-source benchmark.', 'cpu_affinity': [2], 'git': subprocess.check_output(['git','--version'],text=True).strip(), 'changes':len(expected), 'sha256': hashlib.sha256(json.dumps(expected,sort_keys=True).encode()).hexdigest(), 'runs': runs, 'median': {lane: {metric:statistics.median(r[metric] for r in runs if r['lane']==lane) for metric in ['seconds','child_cpu_seconds']} for lane in ['baseline','candidate']}}
out = root.parent / 'thinkrail-git-status-probe.json'
out.write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
