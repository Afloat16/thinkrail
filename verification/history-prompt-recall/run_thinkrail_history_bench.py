from pathlib import Path
import hashlib
import json
import os
import subprocess
import time

root = Path(__file__).resolve().parent
repo = root / "systems_new/thinkrail"
source = repo / "packages/server/src/history/historyIndex.ts"
candidate = (root / "thinkrail-history-candidate.ts").read_bytes()
baseline = subprocess.check_output([
    "git", "-C", str(repo), "show",
    "27241a387e63b62b1cc8d60b1692d0de49819285:packages/server/src/history/historyIndex.ts",
])
out = root / "thinkrail-history-benchmark-runs"
out.mkdir(exist_ok=True)
env = dict(os.environ, CI="1", NODE_ENV="test", DO_NOT_TRACK="1", TURBO_TELEMETRY_DISABLED="1", TMPDIR=str(root / "lerobot-tmp"))
index = []
try:
    for i, variant in enumerate("ABBAABBA"):
        data = baseline if variant == "A" else candidate
        source.write_bytes(data)
        target = out / f"{i:02d}-{variant}.json"
        started = time.time()
        with target.open("w") as stdout, target.with_suffix(".stderr").open("w") as stderr:
            subprocess.run([
                "taskset", "-c", "6", str(root / "thinkrail-toolchain/package/bin/bun"),
                str(root / "benchmark_thinkrail_history.ts"), str(repo), variant,
            ], env=env, stdout=stdout, stderr=stderr, check=True)
        result = json.loads(target.read_text())
        assert result["source_sha256"] == hashlib.sha256(data).hexdigest()
        record = {"variant": variant, "file": target.name, "elapsed_seconds": time.time() - started, "source_sha256": result["source_sha256"]}
        index.append(record)
        (out / "runs.json").write_text(json.dumps(index, indent=2) + "\n")
        print(json.dumps(record), flush=True)
finally:
    source.write_bytes(candidate)
