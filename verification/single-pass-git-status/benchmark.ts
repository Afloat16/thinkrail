import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [baselineArg, candidateArg, corpusArg, temporaryArg, outputArg] = process.argv.slice(2);
if (!baselineArg || !candidateArg || !corpusArg || !temporaryArg || !outputArg) {
	throw new Error("Usage: bun benchmark.ts BASELINE_ROOT CANDIDATE_ROOT BARE_CORPUS TEMP_PARENT OUTPUT_JSON");
}
const roots = { baseline: resolve(baselineArg), candidate: resolve(candidateArg) };
const corpus = resolve(corpusArg);
const output = resolve(outputArg);
const refs = {
	base: "d32c6a13ff98109b916321113cbe08eaf2502677",
	head: "0880a5563c41650f4f9e011f0a61a974c0a0e930",
};
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const median = (values: number[]) => {
	const sorted = [...values].sort((a, b) => a - b);
	return (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2;
};
const command = (...args: string[]) => {
	const result = Bun.spawnSync(args, { stdout: "pipe", stderr: "pipe" });
	if (!result.success) throw new Error(Buffer.from(result.stderr).toString());
	return Buffer.from(result.stdout).toString().trim();
};
const statusInfo = readFileSync("/proc/self/status", "utf8");
const affinity = statusInfo.match(/^Cpus_allowed_list:\s*(.*)$/m)?.[1];
if (affinity !== "2") throw new Error(`Run through taskset -c 2, got ${affinity}`);
process.env.NODE_ENV = "test";
process.env.CI = "true";
process.env.DO_NOT_TRACK = "1";
process.env.TURBO_TELEMETRY_DISABLED = "1";
mkdirSync(temporaryArg, { recursive: true });
const dataDir = mkdtempSync(join(resolve(temporaryArg), "git-status-bench-"));
process.env.THINKRAIL_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "projects.json"), JSON.stringify([
	{ id: "p1", name: "Official release corpus", path: corpus, slug: "corpus", lastOpened: 1 },
]));
writeFileSync(join(dataDir, "workspaces.json"), JSON.stringify([
	{ id: "w1", projectId: "p1", name: "Release comparison", branch: "release-comparison", worktreePath: corpus, baseBranch: refs.base, createdAt: 1 },
]));
const scope = { kind: "turn" as const, id: "release-comparison", baseTree: refs.base, headTree: refs.head, startedAt: 1 };
type Lane = keyof typeof roots;
try {
	const modules = {
		baseline: await import(join(roots.baseline, "packages/server/src/git/git.ts")),
		candidate: await import(join(roots.candidate, "packages/server/src/git/git.ts")),
	};
	const expected = await modules.baseline.gitStatus("w1", scope);
	const expectedJson = JSON.stringify(expected);
	if (JSON.stringify(await modules.candidate.gitStatus("w1", scope)) !== expectedJson) {
		throw new Error("Baseline and candidate gitStatus results differ");
	}
	for (const lane of ["baseline", "candidate"] as const) {
		await modules[lane].gitStatus("w1", scope);
	}
	const order: Lane[] = ["baseline", "candidate", "candidate", "baseline", "baseline", "candidate", "candidate", "baseline"];
	const runs = [];
	for (const lane of order) {
		const started = performance.now();
		const value = await modules[lane].gitStatus("w1", scope);
		const milliseconds = performance.now() - started;
		const serialized = JSON.stringify(value);
		if (serialized !== expectedJson) throw new Error(`Different output in ${lane}`);
		const sample = { lane, milliseconds, changes: value.changes.length, output_sha256: sha256(serialized), process_rss_bytes: process.memoryUsage.rss() };
		runs.push(sample);
		console.log(JSON.stringify(sample));
	}
	const source = Object.fromEntries(Object.entries(roots).map(([lane, path]) => [lane, {
		root: path,
		head: command("git", "-C", path, "rev-parse", "HEAD"),
		files: Object.fromEntries(["packages/server/src/git/git.ts", "packages/server/src/git/diffScope.ts"].map(file => [file, sha256(readFileSync(join(path, file)))])),
	}]));
	const report = {
		repository: "JetBrains/thinkrail",
		release_range: "v0.4.0 to v0.5.0",
		refs,
		corpus,
		corpus_reproduction: "git init --bare CORPUS; git -C CORPUS fetch --depth=1 https://github.com/JetBrains/thinkrail.git d32c6a13ff98109b916321113cbe08eaf2502677 0880a5563c41650f4f9e011f0a61a974c0a0e930",
		scope,
		measured: "Actual exported gitStatus function, including persistence loading, range verification, native Git subprocesses, parsing, and sorting; UI rendering is not timed.",
		cache: "Warm filesystem cache; two unmeasured calls per lane before ABBAABBA; no discarded measured samples.",
		cpu_affinity: affinity,
		git: command("git", "--version"),
		bun: Bun.version,
		platform: process.platform,
		kernel: command("uname", "-sr"),
		source,
		changes: expected.changes.length,
		status_counts: expected.changes.reduce((counts: Record<string, number>, change: {status: string}) => { counts[change.status] = (counts[change.status] ?? 0) + 1; return counts; }, {}),
		output_sha256: sha256(expectedJson),
		runs,
		median_milliseconds: Object.fromEntries((Object.keys(roots) as Lane[]).map(lane => [lane, median(runs.filter(run => run.lane === lane).map(run => run.milliseconds))])),
		memory_note: "RSS is the shared Bun process after each call; it is not an isolated per-lane peak-memory measure.",
	};
	writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
	console.log(JSON.stringify(report));
} finally {
	rmSync(dataDir, { recursive: true, force: true });
}
