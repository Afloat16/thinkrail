import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [baselineArg, candidateArg, temporaryArg, outputArg] = process.argv.slice(2);
if (!baselineArg || !candidateArg || !temporaryArg || !outputArg) {
	throw new Error("Usage: bun compatibility.ts BASELINE_ROOT CANDIDATE_ROOT TEMP_PARENT OUTPUT_JSON");
}
process.env.NODE_ENV = "test";
process.env.CI = "true";
process.env.DO_NOT_TRACK = "1";
process.env.TURBO_TELEMETRY_DISABLED = "1";
mkdirSync(temporaryArg, { recursive: true });
const dataDir = mkdtempSync(join(resolve(temporaryArg), "git-status-compat-"));
process.env.THINKRAIL_DATA_DIR = dataDir;
const modules = {
	baseline: await import(join(resolve(baselineArg), "packages/server/src/git/git.ts")),
	candidate: await import(join(resolve(candidateArg), "packages/server/src/git/git.ts")),
};
const results: unknown[] = [];
function git(cwd: string, args: string[], expectedExit = 0) {
	const result = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== expectedExit) {
		throw new Error(`git ${args.join(" ")} exited ${result.exitCode}: ${Buffer.from(result.stderr)}`);
	}
	return Buffer.from(result.stdout).toString();
}
function initialize(path: string, contents: string) {
	mkdirSync(path);
	git(path, ["init", "-b", "main"]);
	git(path, ["config", "user.name", "Git compatibility fixture"]);
	git(path, ["config", "user.email", "fixture@thinkrail.test"]);
	git(path, ["config", "commit.gpgsign", "false"]);
	writeFileSync(join(path, "file.txt"), contents);
	git(path, ["add", "-A"]);
	git(path, ["commit", "-m", "initial"]);
}
async function compare(name: string, repo: string) {
	writeFileSync(join(dataDir, "projects.json"), JSON.stringify([
		{ id: "p1", name, path: repo, slug: "repo", lastOpened: 1 },
	]));
	writeFileSync(join(dataDir, "workspaces.json"), JSON.stringify([
		{ id: "w1", projectId: "p1", name, branch: "main", worktreePath: repo, baseBranch: "main", createdAt: 1 },
	]));
	const baseline = await modules.baseline.gitStatus("w1", { kind: "uncommitted" });
	const candidate = await modules.candidate.gitStatus("w1", { kind: "uncommitted" });
	if (JSON.stringify(baseline) !== JSON.stringify(candidate)) {
		throw new Error(`${name}: ${JSON.stringify({ baseline, candidate })}`);
	}
	const raw = git(repo, ["diff", "--raw", "--numstat", "-z", "HEAD", "--"]);
	results.push({ name, baseline, candidate, identical: true, native_raw_and_numstat: raw });
}
try {
	const conflictRepo = join(dataDir, "conflict");
	initialize(conflictRepo, "initial\n");
	git(conflictRepo, ["checkout", "-b", "feature"]);
	writeFileSync(join(conflictRepo, "file.txt"), "feature\n");
	git(conflictRepo, ["commit", "-am", "feature change"]);
	git(conflictRepo, ["checkout", "main"]);
	writeFileSync(join(conflictRepo, "file.txt"), "main\n");
	git(conflictRepo, ["commit", "-am", "main change"]);
	git(conflictRepo, ["merge", "feature"], 1);
	await compare("real merge conflict with unmerged index stages", conflictRepo);

	const sourceRepo = join(dataDir, "submodule-source");
	initialize(sourceRepo, "first revision\n");
	const parentRepo = join(dataDir, "parent");
	initialize(parentRepo, "parent\n");
	git(parentRepo, ["-c", "protocol.file.allow=always", "submodule", "add", sourceRepo, "child"]);
	git(parentRepo, ["commit", "-am", "add local submodule"]);
	const childRepo = join(parentRepo, "child");
	git(childRepo, ["config", "user.name", "Git compatibility fixture"]);
	git(childRepo, ["config", "user.email", "fixture@thinkrail.test"]);
	git(childRepo, ["config", "commit.gpgsign", "false"]);
	writeFileSync(join(childRepo, "file.txt"), "second revision\n");
	git(childRepo, ["commit", "-am", "second revision"]);
	await compare("submodule gitlink at a new commit", parentRepo);
	git(parentRepo, ["commit", "-am", "update submodule"]);
	writeFileSync(join(childRepo, "file.txt"), "uncommitted revision\n");
	await compare("dirty tracked file inside submodule", parentRepo);
	git(childRepo, ["checkout", "--", "file.txt"]);
	writeFileSync(join(childRepo, "untracked.txt"), "untracked\n");
	await compare("untracked file inside submodule", parentRepo);
	const report = { scenarios: results.length, passed: results.length, baseline_root: resolve(baselineArg), candidate_root: resolve(candidateArg), bun: Bun.version, results };
	writeFileSync(resolve(outputArg), `${JSON.stringify(report, null, 2)}\n`);
	console.log(JSON.stringify(report));
} finally {
	rmSync(dataDir, { recursive: true, force: true });
}
