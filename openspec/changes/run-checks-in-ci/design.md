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
- Using timeouts to check speed.

## Decisions

### 1. Budgets leave the unit suite, and hold

The test keeps its code and moves to a config of its own that `npm run budget` runs, alone and on threads. The planet's `it.fails` goes: it is held to a limit it meets.

_Alternative: keep 1, 2 and 5 s and mark them all as expected failures._ A test that is expected to fail cannot catch generation getting slower, which is what a budget is for.

_Alternative: speed generation up first._ `docs/relief-skeleton/performance.md` puts the remaining gains at about 0.5 s on a planet, still over 5 s, or changes every region's points. That is a decision about worlds, not about checks.

The limits are 11 to 18% above the measured medians. Single runs vary by up to 45% on a loaded machine, so the command prints the load average, and says to run again when it is high.

### 2. Fewer workers for the unit suite

Cap Vitest's workers on many-core machines so world-generating files stop starving each other, and pick the number by measurement: 6, which passed three times in a row in 190 to 194 s, with a load average of about 17. That is also faster than 8, which took 211 to 274 s and failed in three runs of five, mostly on limits since removed. 11 workers took 284 s.

Most failures under load were time limits of 20 to 60 s, on tests that take 5 to 30 s alone. Raising each one would only move the problem, and the spec asks for unit tests that do not depend on the machine's speed. So a test no longer has a limit of its own: one limit of 3 minutes, for all, ends a test that hangs. Speed is checked by `npm run budget`, which also gains the one speed check that was still among the unit tests (finishing erosion's nine passes).

The longest of them, "leaves valley floors as they are", went from 36 s to 7 s by checking the valleys within 75 km of the summit rather than 150 km: 263 places, where it asks for more than 30.

### 3. Tests never send the map back

The end-to-end timeout was not load. Sixteen calls ended in one of the map's setters, which return the map, so Playwright wrote all of it out as text: seconds each time, and a failure when it passed 512 MB. They now return nothing, and a lint rule refuses the pattern. The two longest planet tests are also split in two.

The zoom tests also waited for the wrong thing. After a move they waited until all tiles were loaded, which is still true of the tiles from before the move until the map asks for new ones. They now wait for the map to be idle.

As in the unit tests, single limits are gone: 1 minute for something to appear, 3 for a test (5 on GitHub, where one machine can be half as fast as the next). The one test that measures speed, the tile budget, is marked `@speed` and left out of CI.

### 4. CI in four kinds of job

- `static`: types, lint, build;
- `unit`: Vitest's `--shard`, in 4 parts, on ARM machines;
- `e2e`: Playwright's `--shard`, split by test rather than by file, in 4 parts for the 3D tests, which take most of the time, and 4 for the others, on Chromium with software WebGL. The traces of failures are kept;
- `checks`: passes only when the others do, so a branch rule needs one name.

The Playwright web server builds the app itself, so each part builds once. That takes about 5 s, so sharing the build is not worth the wiring.

The first run, on Intel machines, failed 10 unit tests that compare worlds bit for bit with recorded ones: the processors round some last digits differently (an elevation of 162.92771224332563 m against ...589 m). The README already says so of other browsers. The recordings come from a Mac with Apple silicon, so the unit tests run on Linux with ARM, which differs in one set of tracks of one world. That test allows for it, except on a Mac. The end-to-end tests compare nothing with a recording and stay on Intel, so both kinds are exercised.

_Alternative: run the unit tests on GitHub's Macs._ Tried: two of the four parts waited 15 minutes for a machine and never got one.

It also showed two tests of the clock. One expected the relief never to ease between two clicks of the wheel, which a slow machine leaves far enough apart. And a test that ran for over a minute made Vitest report its own message as timed out, so each test now waits for Vitest's answers before it starts.

### 5. Publishing after the checks

`pages.yml` builds the site for the folder GitHub Pages serves it from and deploys it. `checks.yml` calls it once `checks` passes on a push to `main`, so a commit that fails is never published. It can also be run by hand.

The folder comes from GitHub through `BASE_PATH`, so a domain of its own later needs no change to the code. Without it, as in development and in the tests, the app is served from the root.

Builds are named by their commit. SvelteKit's default is the time, which each command reads for itself: a build made while the type check and the tests ran in the same folder ended with a page and scripts of different names, reported success, and never started.

## Risks / Trade-offs

- [3D and globe tests are slow on software WebGL] → `terrain3d.spec.ts` alone takes 6.6 minutes here, and 11 on GitHub. If a part exceeds 15 minutes, add parts, rather than raise the limit.
- [New limits accept today's speed] → The old ones stay in the performance notes as goals, and lowering a limit takes one line.
- [Nobody runs `npm run budget`] → It is a task in every change that touches a generation stage, as `npm run bench` is now, and in the release checklist.
