# Design

## Context

See proposal.md for the failures. `npm run bench -- --threads` on the reference machine (Apple M3 Pro), load average about 4, median of the three bench seeds, in ms:

|                                            | Region | Continent |                           Planet |
| ------------------------------------------ | -----: | --------: | -------------------------------: |
| One thread, `budget.test.ts` alone         |  1,421 |     2,050 |                     not recorded |
| On threads                                 |  1,324 |     1,868 |                            5,877 |
| of which skeleton, height, flow and rivers |  1,055 |     1,178 |                            2,861 |
| Limit today                                |  1,000 |     2,000 | 5,000 (relief and rivers: 2,000) |
| Limit proposed                             |  1,500 |     2,200 | 6,500 (relief and rivers: 3,200) |

The unit suite adds up to about 2,500 s of tests, run in 284 s on 11 workers. The four files that failed under load each generate worlds, and there were also 13 worker timeouts.

## Goals / Non-Goals

**Goals:**

- A red check always means something broke.
- CI answers within about 15 minutes.

**Non-Goals:**

- A speed check in CI. Shared runners vary too much for limits this tight.
- Raising test timeouts to hide slow tests.

## Decisions

### 1. Budgets leave the unit suite, and hold

The test keeps its code and moves to a config of its own that `npm run budget` runs, alone and on threads. The planet's `it.fails` goes: it is held to a limit it meets.

_Alternative: keep 1, 2 and 5 s and mark them all as expected failures._ A test that is expected to fail cannot catch generation getting slower, which is what a budget is for.

_Alternative: speed generation up first._ `docs/relief-skeleton/performance.md` puts the remaining gains at about 0.5 s on a planet, still over 5 s, or changes every region's points. That is a decision about worlds, not about checks.

The limits are 11 to 18% above the measured medians. Single runs vary by up to 45% on a loaded machine, so the command prints the load average, and says to run again when it is high.

### 2. Fewer workers for the unit suite

Cap Vitest's workers on many-core machines so world-generating files stop starving each other, and pick the number by measurement: the highest that passes three times in a row.

### 3. CI in four kinds of job

- `static`: types, lint, build;
- `unit`: Vitest's `--shard`, in 4 parts;
- `e2e`: Playwright's `--shard`, in 4 parts, on Chromium with software WebGL. The traces of failures are kept;
- `checks`: passes only when the others do, so a branch rule needs one name.

The Playwright web server builds the app itself, so each part builds once. That takes about 5 s, so sharing the build is not worth the wiring.

## Risks / Trade-offs

- [3D and globe tests are slow on software WebGL] → `terrain3d.spec.ts` alone takes 6.6 minutes here. If its part exceeds 15 minutes, split the file, rather than raise the limit.
- [New limits accept today's speed] → The old ones stay in the performance notes as goals, and lowering a limit takes one line.
- [Nobody runs `npm run budget`] → It is a task in every change that touches a generation stage, as `npm run bench` is now, and in the release checklist.
