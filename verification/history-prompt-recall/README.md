# Prompt-recall candidate verification

Baseline: `27241a387e63b62b1cc8d60b1692d0de49819285`. Candidate tree: `04b8e49fc31f5c8ea70729a658183d89d0943882`.

This branch contains a verification workflow and patch, not a production change. Each job checks out the baseline separately, applies the same patch, verifies its full Git tree, and runs the corresponding upstream CI gates. E2E covers all three no-agent shards; no provider-backed tests run. The production branch is published only after the required results are available.
