import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const repo = resolve(process.argv[2]);
const label = process.argv[3];
const { HistoryIndex } = await import(pathToFileURL(join(repo, "packages/server/src/history/historyIndex.ts")).href);
const { writeFixtureSession } = await import(pathToFileURL(join(repo, "packages/server/src/history/testFixtures.ts")).href);
const corpusFiles = [
  "README.md", "CONTRIBUTING.md", "architecture.md", "goal-and-requirements.md",
  "packages/server/src/history/SPEC.md", "packages/server/src/changes/SPEC.md",
  "packages/server/src/git/SPEC.md", "packages/server/src/host/SPEC.md",
  "packages/server/src/agent/SPEC.md", "packages/server/src/search/SPEC.md",
  "apps/web/src/chat/SPEC.md", "e2e/SPEC.md",
];
const corpusRevision = "27241a387e63b62b1cc8d60b1692d0de49819285";
const docs = corpusFiles.map((path) => execFileSync("git", ["-C", repo, "show", `${corpusRevision}:${path}`], { encoding: "utf8" }).slice(0, 24_000));
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const results = [];
for (const [sessionCount, turns] of [[16, 8], [128, 20]]) {
  const dir = mkdtempSync(join(resolve(process.env.TMPDIR ?? "."), "thinkrail-history-bench-"));
  try {
    let inputBytes = 0;
    for (let s = 0; s < sessionCount; s++) {
      const messages = [];
      for (let t = 0; t < turns; t++) {
        const d = (s * turns + t) % docs.length;
        const stamp = 1_700_000_000_000 + (s * turns + t) * 1000;
        const prompt = t % 5 === 0
          ? `Explain the async behavior in ${corpusFiles[d]}.`
          : `Review ${corpusFiles[d]} for session ${s}, turn ${t}: preserve the async contract and error behavior.`;
        messages.push({ role: "user", text: prompt, timestamp: stamp });
        messages.push({ role: "assistant", text: docs[d], timestamp: stamp + 500 });
      }
      const f = writeFixtureSession(dir, { id: `bench-${s}`, cwd: `/fixture/project-${s % 4}`, name: `History ${s}`, messages });
      inputBytes += statSync(f.path).size;
    }
    const index = new HistoryIndex(dir);
    let view = await index.sessions();
    while (view.state !== "ready") {
      await Bun.sleep(5);
      view = await index.sessions();
    }
    if (view.sessions.length !== sessionCount) throw new Error("Corpus was not fully indexed");
    const workloads = [
      { name: "empty", query: "", limit: 50, scoped: false },
      { name: "whitespace", query: " \t\n", limit: 50, scoped: false },
      { name: "empty-scope", query: "", limit: 10, scoped: true },
      { name: "empty-limit-zero", query: "", limit: 0, scoped: false },
      { name: "search", query: "async contract", limit: 50, scoped: false },
      { name: "no-match", query: "unfindable-history-corpus-marker-741", limit: 50, scoped: false },
    ];
    const measurements = [];
    for (const workload of workloads) {
      const input = {
        query: workload.query, limit: workload.limit,
        filter: (cwd: string) => !workload.scoped || cwd.endsWith("project-1"),
        labels: (cwd: string) => ({ projectId: cwd, workspaceId: `workspace:${cwd}` }),
      };
      for (let i = 0; i < 3; i++) await index.search(input);
      const wall = [], cpu = [];
      let last;
      for (let i = 0; i < 9; i++) {
        const c = process.cpuUsage();
        const w = performance.now();
        last = await index.search(input);
        wall.push(performance.now() - w);
        const used = process.cpuUsage(c);
        cpu.push((used.user + used.system) / 1000);
      }
      const { indexing, ...content } = last;
      measurements.push({ ...workload, median_wall_ms: median(wall), median_cpu_ms: median(cpu), wall_ms: wall, cpu_ms: cpu, output_sha256: hash(JSON.stringify(content)), prompt_total: last.promptTotal, message_total: last.messageTotal });
    }
    results.push({ session_count: sessionCount, turns_per_session: turns, input_bytes: inputBytes, indexed_entries: view.sessions.reduce((n, s) => n + s.entries.length, 0), measurements });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(JSON.stringify({ label, bun: Bun.version, platform: process.platform, architecture: process.arch, source_sha256: hash(readFileSync(join(repo, "packages/server/src/history/historyIndex.ts"), "utf8")), corpus_revision: corpusRevision, corpus: corpusFiles.map((path, i) => ({ path, sha256: hash(docs[i]), characters: docs[i].length })), fixture_notice: "Generated native pi JSONL sessions using the repository's public Markdown/spec text; no private history or live agent calls.", results }));
