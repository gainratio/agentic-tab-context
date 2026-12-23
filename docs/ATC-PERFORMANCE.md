# ATC performance baseline

ATC is a local CLI plus a small background daemon. This page publishes the numbers the
repository checks, so "fast enough" is explicit rather than anecdotal.

## Reproduce

```sh
npm run build
node scripts/perf-baseline.mjs            # 5 runs; add --runs=N
npm test -- test/unit/performance.test.ts # regression guard
```

`scripts/perf-baseline.mjs` starts a throwaway daemon under a temporary `ATC_HOME`, measures
five `atc --version` invocations, one cold and four warm `atc doctor` invocations, reads the
idle daemon's RSS from `/proc` (Linux) or `ps` (macOS), and shuts the daemon down. It exits
non-zero when a budget is exceeded.

## Published baseline

Measured 2026-12-23 on macOS arm64, Node 24.22.2, local checkout (5 runs; medians):

| Measurement | Result | Regression budget |
| --- | ---: | ---: |
| `atc --version` (no daemon) | 50 ms | 2,000 ms |
| `atc doctor` cold (starts the daemon) | 2,948 ms | 15,000 ms |
| `atc doctor` warm | 729 ms | 4,000 ms |
| idle daemon RSS | 126 MiB | 256 MiB |

The ceilings are deliberately generous so slower CI hosts and container cold starts do not
produce false failures. They are meant to catch accidental large regressions (for example a
daemon that starts loading a browser at idle), not micro-benchmark noise. The full local
`npm run gate` (build, strict typecheck, 702 tests including the real-Chromium extension
E2E) took about 33 s on 2026-12-23; the same gate runs inside Dagger CI with a real Chromium and
the extension E2E.

## What is not in the automatic guard

- **Full gate duration** is an observation, not a CI assertion, because it depends on the
  runner, Playwright browser install, and network. GitHub Actions reports the Dagger job
  duration for each commit.
- **First-run browser install** (`npx playwright-core install chromium`) is a one-time
  download and is excluded.
- **Screenshot encoding** and managed-browser startup are dominated by Chromium and are
  covered by the real E2E presence checks rather than timing budgets.
