# Empty prompt recall: reproducible evidence

Source commit: `ef89e099689dd6c1b802197df2eb491dcce4066f`. Parent: `27241a387e63b62b1cc8d60b1692d0de49819285`. The source tree is `04b8e49fc31f5c8ea70729a658183d89d0943882`.
The source commit changes only `historyIndex.ts`, its existing search tests, and the history specification. This separate branch stores evidence, not additional production changes.

## Problem and scope

An empty or whitespace-only query returns recent user prompts and no message hits. The old loop still called `matchesTerms` on every user and assistant entry; `matchesTerms` lowercases the entire text before checking its empty term list. It also constructed an unused prompt hit for each assistant entry. Long responses therefore delay opening prompt recall even though their text cannot contribute a result.

The change skips non-user entries for empty queries and bypasses term matching for those queries. Nonempty queries retain the previous predicate. Filtering, timestamps, prompt de-duplication, sorting, totals, limits and jump anchors retain their existing implementation. There is no new cache or persistent state.

## Native correctness and project gates

Local native Bun history tests: **49 passed, 0 failed, 168 assertions** across four files. Empty query coverage now includes ASCII whitespace and Unicode whitespace. Existing tests cover scoping, totals, de-duplication, anchors, updates, deletion and index freshness. Baseline tests already passed: this is a performance improvement, not a claim of a pre-existing correctness failure.

[CI run 46360937582](https://github.com/Afloat16/thinkrail/actions/runs/46360937582) completed successfully for all seven upstream default app jobs: lint/typecheck, unit tests, three no-agent E2E shards, published packages outside the repository, and Windows binary smoke. The separate verification harness checks out the fixed parent, applies the exact three-file patch, and checks `git write-tree` against `04b8e49fc31f5c8ea70729a658183d89d0943882` before each job. It retains the upstream commands and dependency setup. Agent/provider-backed tests are outside this change. The source branch contains no verification workflow.

## Controlled benchmark

Bun 1.4.4, Linux x86-64, CPU 6. Eight sequential fresh processes in **ABBAABBA** order, with three warmups and nine measurements per workload. Reported values are the median of the four per-process medians. `process.cpuUsage` measures user plus system CPU. Raw wall and CPU samples, all ranges, source hashes, public-corpus hashes and result hashes are included.

The benchmark imports the actual `HistoryIndex` and repository `writeFixtureSession`. It generates native pi-shaped JSONL sessions from twelve public repository Markdown/spec files at the pinned parent (the first 24,000 characters per file). It uses no private conversation data or live agent calls. The small corpus is 16 sessions / 8 turns, 2,645,618 bytes. The larger corpus is 128 sessions / 20 turns, 53,121,357 bytes and 5,120 indexed entries. Index construction completes before the timed calls. Search timing includes filtering, matching, hit construction, sorting, de-duplication and capping.

| Sessions | Query | Baseline CPU ms | Changed CPU ms | Change |
|---|---|---:|---:|---:|
| 16 | empty | 6.9115 | 0.1550 | -97.76% |
| 16 | whitespace | 8.3125 | 0.2075 | -97.50% |
| 16 | empty-scope | 2.3020 | 0.0705 | -96.94% |
| 16 | empty-limit-zero | 6.1300 | 0.1390 | -97.73% |
| 16 | search | 10.4040 | 10.5965 | +1.85% |
| 16 | no-match | 6.7660 | 6.5140 | -3.72% |
| 128 | empty | 130.0795 | 3.1145 | -97.61% |
| 128 | whitespace | 131.7530 | 4.9185 | -96.27% |
| 128 | empty-scope | 31.6280 | 0.6505 | -97.94% |
| 128 | empty-limit-zero | 125.4785 | 3.2410 | -97.42% |
| 128 | search | 230.7450 | 229.3845 | -0.59% |
| 128 | no-match | 132.2745 | 133.9365 | +1.26% |


All twelve configurations have identical serialized semantic-result hashes across the eight runs. Only the asynchronous `indexing` freshness flag is omitted from this hash; existing native freshness tests cover it. The large empty-query baseline CPU range is 124.639–276.523 ms and the changed range is 2.598–3.975 ms. The slower baseline sample is retained. Nonempty controls remain near noise, including +1.85% and +1.26% regressions; no nonempty-search speedup is claimed. Small/short histories benefit less in absolute terms. These results do not measure cold indexing, browser rendering, an end-to-end UI latency, or agent execution.

The earlier exploratory pilot processes were partly concurrent and are not used for any reported timing. The published raw-runs directory contains only the final sequential runs.

## Reproduce

Install the pinned checkout's Bun dependencies with `bun install --frozen-lockfile`. Use the benchmark with a separate clean baseline and source checkout:

```sh
CI=1 NODE_ENV=test DO_NOT_TRACK=1 TURBO_TELEMETRY_DISABLED=1 \
  taskset -c 6 bun benchmark_thinkrail_history.ts /path/to/baseline A > baseline.json
CI=1 NODE_ENV=test DO_NOT_TRACK=1 TURBO_TELEMETRY_DISABLED=1 \
  taskset -c 6 bun benchmark_thinkrail_history.ts /path/to/source B > changed.json
```

Run sequentially in ABBAABBA order. The original runner is retained unchanged to document the recorded run; its workspace paths must be adapted for a new machine. It restores candidate source in a `finally` block. The TypeScript benchmark itself accepts the checkout path as its first argument. Use the saved workflow for the full upstream default app gates.

## Novelty and capacity

Reviewed all 33 author PRs and all 74 then-existing fork branches. 72 source branches reduce to two historical `HistoryIndex` versions; both call `matchesTerms` unconditionally. The other two branches contain only image assets and were checked via their tree listings. Upstream history/query/recall searches, five history-index path commits, and relevant PR files were inspected. #109 introduced history search, #805 refactored session views, and #1501 caches disk session-state projections in the agent subsystem; none contains this prompt-recall change. `thinkrail-history-novelty-audit.json` retains raw branch variants and search/patch evidence. These are public snapshots, not a guarantee about unpublished third-party work.

Immediately before publication, the upstream parent remained unchanged and 17 Afloat16 PRs were open. This adds one reserved submission slot, for 18 of the user ceiling 20. No stricter concurrent-PR cap was found in the repository instructions read for this change. No merged count has been incremented.
