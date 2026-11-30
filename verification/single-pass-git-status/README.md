# Single-pass Git status: verification evidence

This change reads tracked statuses and line counts in one native `git diff --raw --numstat -z` invocation. It removes the second traversal and rename-detection pass from `gitStatus`; the returned status objects keep the existing meanings.

## Source identity

| Item | Identity |
| --- | --- |
| Upstream | `JetBrains/thinkrail` |
| Baseline | `27241a387e63b62b1cc8d60b1692d0de49819285` |
| Published source | `fa145202372f4f5d58d52e0179b544ffe3b4c42b` |
| Exact application tree | `f15787fa60638e0a8582968f3ddeb79dbc4d5c8a` |
| Local commit with that tree | `164bca5d9eb48b2fd288378179d8019b3a47866a` |
| Validation commit | `cd11d0dac496a1d6a585204c4aafe6997503658b` |
| Author and committer | `Afloat <ShuffleMonkey@163.com>` |

Production file SHA-256 hashes:

- `packages/server/src/git/git.ts`: `315cb8f2046d85f4f1df60a7da04f4924f8312d6b4bdf60332d4ff26aa9f04bf`
- `packages/server/src/git/diffScope.ts`: `22295b111565a9d33c481cc6b35718841cc3e3ffd4dcb2228bd88b3ec3e60952`

The benchmark records the local source commit and hashes. The published commit has the same complete application tree. Neither verification scripts nor workflow files are included in the proposed upstream source diff.

## Correctness and repeated work

`git.test.ts` runs against actual temporary Git repositories. The new process-count regression wraps the real Git executable and records diff invocations; it does not replace Git responses.

| Execution | Passed | Failed | Result |
| --- | ---: | ---: | --- |
| Baseline production source with the final tests | 69 | 1 | The process-count assertion sees 2 diff processes instead of 1 |
| Final application source | 70 | 0 | 245 assertions; one tracked diff process and identical returned status/count objects |

The added rename/copy regressions exercise branch, uncommitted, pinned, commit and turn scopes. They cover binary changes without counts, additions, deletions, copies and renames. POSIX paths contain tabs, newlines and a leading colon; Windows uses legal ordinary names. Existing tests retain unborn/root-commit behavior, failure propagation, untracked budgets and content classification, and live branch handling.

`compatibility.ts` supplies four additional native-Git comparisons. Every baseline/candidate result is exactly equal:

| Scenario | Existing result preserved |
| --- | --- |
| Real merge conflict with an unmerged three-stage index | `file.txt`, modified, +4/-0 |
| Submodule gitlink advanced to a new commit | `child`, modified, +1/-1 |
| Dirty tracked file in the submodule | `child`, modified, +0/-0 |
| Only an untracked file inside the submodule | No change row |

The conflict case uses the production `diff HEAD` scope, whose native raw output is `M`. It does not claim coverage of the separate no-revision `git diff` U+M representation, which the current range resolver does not request. Full native output and returned objects are retained in `compatibility.json`.

## Public corpus and actual production-function timings

The corpus consists of the official ThinkRail [v0.4.0](https://github.com/JetBrains/thinkrail/releases/tag/v0.4.0) and [v0.5.0](https://github.com/JetBrains/thinkrail/releases/tag/v0.5.0) Git trees:

- Base release commit: `d32c6a13ff98109b916321113cbe08eaf2502677`
- Head release commit: `0880a5563c41650f4f9e011f0a61a974c0a0e930`
- Returned changes: **1,597** — 806 added, 18 deleted, 765 modified and 8 renamed.
- SHA-256 of the complete serialized `gitStatus` return value: `a8d638ce9968ee62d1365dd1989e4dce743172b5e612be28f7ae9d4591781c3a` in every measured baseline and candidate call.

`benchmark.ts` imports and calls the actual exported production function from two source worktrees. The measured interval includes persistence loading, range verification, native Git processes, parsing and sorting. It excludes module import, comparison and result serialization performed by the harness. It uses a valid turn scope with both immutable release-tree endpoints.

Environment: Linux 6.18.57, Git 2.56.1, Bun 1.4.4, CPU affinity 2, warm filesystem caches. Two unmeasured calls per lane precede an ABBAABBA sequence; the table reports the median of four calls per lane. Every measured sample, including slower candidate samples, is retained.

| Actual `gitStatus` measurement | Baseline median | Candidate median | Elapsed reduction |
| --- | ---: | ---: | ---: |
| Final source and fully typed turn fixture | 360.862 ms | 264.870 ms | 26.60% |
| Earlier repetition, same production file contents | 344.671 ms | 264.804 ms | 23.17% |

The earlier repetition preceded a correction to test-only TypeScript annotations and supplied the same tree endpoints without unused turn metadata. Its raw output is retained as `benchmark-initial.json` and `.log`. The final run includes the complete scope contract and final local source identity.

A separate preliminary native-Git-only probe measured the same release range with two parallel baseline Git processes versus one combined process. Its median summed child CPU time was **320.983 ms → 268.094 ms**, a **16.48% reduction**. That probe uses a Python parser prototype and is labelled accordingly; it is not a measurement of the TypeScript production function. Its raw runs and script remain available as `git-phase-probe.json` and `git-phase-probe.py`.

These measurements describe this release-range workload on one CPU. They do not establish a UI-rendering speedup, cold-cache performance, all-repository performance, or a memory improvement. Reported RSS samples belong to a shared Bun process and are not independent per-lane memory peaks. The structural work reduction—two tracked diff invocations becoming one—is separately asserted by the native regression.

## Exact-tree CI

[Final verification run](https://github.com/Afloat16/thinkrail/actions/runs/46368043043): **all seven jobs passed**. The full unit command completed all 34 tasks (server: 3,224 passed, 7 skipped, 0 failed). The complete no-agent browser suite recorded 1,200 passed and 2 skipped across the three CI jobs; each job internally ran two lanes. Both new Windows Git regressions passed before the Windows binary smoke checks.

Every job checks out the pinned baseline, applies `change.patch`, and asserts `git write-tree` equals `f15787fa60638e0a8582968f3ddeb79dbc4d5c8a` before checking the application. The workflow uses the upstream frozen dependency lockfile and standard read-only workflow permissions.

The seven jobs cover dependency, boundary, seam, spec-surface, localization, compiler, lint and type checks; the complete unit suite; vanilla pi and extension package checks; all three shards of the complete no-agent browser suite; and Windows path tests, build and binary smoke checks. Windows also runs both new native rename/copy regressions. No provider tokens or real model runs are needed for this Git-only change.

The first verification attempt, [46367536132](https://github.com/Afloat16/thinkrail/actions/runs/46367536132), caught overly wide test expectation types and missing turn metadata in the new tests. Those were corrected with the existing contract types, without suppressions or production changes. `initial-typecheck.log` preserves that failure. Only the final exact-tree run is used as the release gate.

## Reproduction

Prepare two ThinkRail worktrees at the baseline and published source commits. In each worktree, use the Bun version declared by its `package.json` and run `bun install --frozen-lockfile`. The source tree has no dependency changes.

```sh
git init --bare corpus
git -C corpus fetch --depth=1 https://github.com/JetBrains/thinkrail.git d32c6a13ff98109b916321113cbe08eaf2502677 0880a5563c41650f4f9e011f0a61a974c0a0e930
mkdir -p temporary

NODE_ENV=test CI=true DO_NOT_TRACK=1 TURBO_TELEMETRY_DISABLED=1 \
  taskset -c 2 bun benchmark.ts BASELINE_ROOT CANDIDATE_ROOT corpus temporary benchmark.json

NODE_ENV=test CI=true DO_NOT_TRACK=1 TURBO_TELEMETRY_DISABLED=1 \
  bun compatibility.ts BASELINE_ROOT CANDIDATE_ROOT temporary compatibility.json
```

The benchmark checks that its CPU affinity is exactly CPU 2. On a machine without that allowed CPU, adjust the affinity assertion and invocation together and record the different environment. The compatibility script creates only local disposable Git repositories and local submodules; it does not access a model or an external repository.

Run the permanent source tests with:

```sh
NODE_ENV=test CI=true DO_NOT_TRACK=1 TURBO_TELEMETRY_DISABLED=1 \
  bun test packages/server/src/git/git.test.ts
```

For the baseline comparison, copy only the final `git.test.ts` into the baseline worktree, leave its production files unchanged, and run the same command. The single expected failure is the two-versus-one diff assertion. For complete application verification, reuse the included exact-tree workflow.

## Novelty

The audit reviewed 33 all-state Afloat16 PRs and all 77 existing fork branch heads. Seventy-five branches contained `git.ts`, covering eight distinct valid implementations; two asset-only branches had no such file. All valid implementations retained separate status/count diff invocations. Related upstream PR #265 moved reads off the event loop but kept the two native diff processes; this patch removes their duplicate work. Related searches and immutable branch heads are recorded in `dedup.json`.

