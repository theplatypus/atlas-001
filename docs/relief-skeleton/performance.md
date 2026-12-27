# Planet generation: where the time goes

Task 10.1 of `relief-skeleton`. The planet takes 9 to 10 s against its 5 s budget, and its relief and river stages 4.3 to 4.6 s against 2 s. This note gives each stage's time and what it spends it on, to choose what to optimise in 10.2.

## How it was measured

- **Machine:** Apple M3 Pro, the reference machine, with a load average of 3 to 5 from other programs. Timings vary by about 15% from run to run under that load.
- **Durations:** `npm run bench` and `npm run bench -- planet`. Each gives the median over seeds `bench-1` to `bench-3`, in Node, with every kernel inline: no workers.
- **Profiles:** `npm run profile -- planet <dir>` (`scripts/profile.ts`). It warms the JIT on `bench-2`, then generates `bench-1` with the V8 sampling profiler (200 µs) started and stopped around each stage. It writes one `<stage>.cpuprofile` per stage and prints each slow stage's functions by self and inclusive time. Profiling slows the run by about 20%, so the shares below come from the profiles and the durations from the bench.
- **The planet:** 1536 × 725 cells for every field (1.11 million cells), 3,508 regions, 39,084 valley and 17,522 ridge anchors, 11,610 river reaches.

## Stage durations

Median per stage, in ms, from two runs of the bench: the full bench, then the planet alone.

| Stage                                          |    Run 1 |     Run 2 | Share of run 2 |
| ---------------------------------------------- | -------: | --------: | -------------: |
| height                                         |     1858 |      2040 |            20% |
| landMask                                       |      951 |      1351 |            13% |
| rivers                                         |      931 |       984 |            10% |
| skeleton                                       |      876 |       933 |             9% |
| tectonics                                      |      937 |       916 |             9% |
| climate                                        |      609 |       649 |             6% |
| flow                                           |      657 |       631 |             6% |
| biomeMap                                       |      516 |       541 |             5% |
| relief                                         |      358 |       372 |             4% |
| intraplate                                     |      299 |       284 |             3% |
| biomes                                         |      124 |       129 |             1% |
| water                                          |      125 |       117 |             1% |
| regions                                        |       95 |       118 |             1% |
| coastline                                      |       87 |       115 |             1% |
| controlPoints                                  |       18 |        18 |             0% |
| plates                                         |       10 |        19 |             0% |
| hotspots                                       |        0 |         0 |             0% |
| **total**                                      | **8820** | **10135** |                |
| relief stages (skeleton, height, flow, rivers) |     4322 |      4587 |            45% |

The design expected the land mask, tectonics, climate, biome map and relief tracing to be the slowest stages left. They are slow, but the four relief stages now weigh more than all five together: height alone is a fifth of the planet.

## What each stage spends its time on

Shares are of the stage's samples. "Inclusive" counts a function with everything it calls.

### height: about 1.9 to 2.0 s

- **Skeleton elevation, 37% inclusive.** `skeletonElevation` runs four times per mountain cell: the stored grid holds the mean of four samples of the elevation function.
  - `carve` (25%, 17% self) lowers the high ground by every valley near the point.
  - `highGround` (11%), with `nearestRidge` (8% self), finds the crest above it.
- **Land terrain noise, about 15%.** `fbm`, `accumulate` and the simplex kernel in `noise.ts` (13% self) evaluate the base terrain and micro-relief at every land cell.
- **Preparing the skeleton, 13.5%.** `prepareSkeleton` and `samplePolylines` (13% inclusive) sample every valley and ridge curve and index them, once per run of the stage.
- **The rest:** the Delaunay site lookup (`find`, 3%), garbage collection (5%), and the per-cell loop of `computeHeight` itself (5% self).

### landMask: about 1.0 to 1.4 s

- **Coast noise, 54% inclusive.** Several octaves of simplex noise per cell (`fbm`, `accumulate`, the kernel at 40% self) for the coast's capes and bays and the continent bias.
- **Region outlines, 33%.** `warpedSources` and `rasterizeRegions` warp each cell's position and find its region, to bend the borders.
- **Smoothing the outlines, 2%.** `gaussianBlur`.

### rivers: about 0.9 to 1.0 s

- **Placing points on the valleys, 23% inclusive.** `valleyPlaces` and `valleyPlace` find where along its valley each river point and node lies, through `segmentDistance` and `placeAt`.
  - This is the work that keeps mountain rivers on their valley floor.
  - The river fix made after 8.3 added to this work, but timing the region and continent with and without it showed no measurable change.
- **Preparing the skeleton again, 10%.** `prepareSkeleton` and `samplePolylines`, for the valleys that host rivers. Reading the curves from the graphs (`skeletonCurves`, 5%) is repeated as well.
- **Building reaches, 12.5%.** `addReach` builds each reach's line.
- **Meanders, 6%.**
- **Storage, about 10%.** Simplifying and storing the lines (`simplifyPolyline`, graph serialisation), and garbage collection (6%).

### skeleton: about 0.9 s

- **Building the skeleton, 69% inclusive.** `buildSkeleton` in the kernel.
  - `pointFields` (22%) evaluates the land terrain at every skeleton point (`land`, 11%).
  - `solveStreamPower` (11%) balances uplift and erosion.
  - `buildGraph` (9%) links the points.
  - The rest is the lattice points and their density (`latticePoints`, `sumFor`), and the domain's `boxBlur`.
- **Storing the result as graphs, about 11%.** The stage writes graphology graphs (`addEdge`, `EdgeData.attach`): 56,000 nodes and their edges.
- **Hashing, about 10%.** Digesting the stage's inputs and the new graphs (`digest.ts`).

### tectonics: about 0.9 s

- **Gaussian blur, 50% self.** Three fields (the seed mask, closing and shear) are blurred at σ ≈ 8.7 cells, half a region spacing. That is a 45-tap kernel in two passes over 1.1 million cells, three times; the uplift blur at σ = 1.5 is small beside it.
- **Distance to the boundaries, 16%.** `chamferNearest` and `relax`.
- **Boundary noise, 12%.** `fbm`.

### climate: about 0.6 s

- **The per-cell loop, 43% self.** `computeClimate`: temperature, moisture and the growing season for every cell and month.
- **Noise, 16%.** The simplex kernel.
- **Smoothing, 8%.** `blurRows`.
- **Local relief, 5%.** `localRelief`.

### flow: about 0.6 s

- **Filling depressions, 47% inclusive.** `priorityFlood` fills the depressions with its priority queue.
- **Choosing directions, 17.5%.** `steepestDescent` picks each cell's downhill neighbour.
- **Reading the skeleton's curves, 11%.** `skeletonCurves`, reading the curves out of the graphs before burning the valleys in. The same work is done again in rivers.

### biomeMap: about 0.5 s

- **Gaussian blur, 33% self.** One blur per biome's membership, to trace smooth outlines.
- **Tracing the outlines, 24%.** `traceCropped` and `traceAreaLevels`.
- **Garbage collection, 15%.** From the per-biome arrays.
- **The land mask with islands, 9%.** `signedLandWithIslands`.

### relief: about 0.37 s

- **Assembling the traced bands, 64% inclusive.** Finding which ring holds which (`contains`) dominates through `pointInRing` (28% self).
- **Marching squares, 27%.** `traceLattice`.
- **Simplifying the lines, 9%.** `simplifyPolyline`.

### intraplate: about 0.29 s

- **Distance to the sutures and plate edges, 82%.** `chamferNearest` (54% inclusive) and `relax` (28%).

## Across the stages

- **Hashing.** Before and after each stage the pipeline digests its inputs and outputs (`hashArtifact`, `digestField`, `digestGraph`). That is about 6% of the profiled time in all, and up to a third of the small stages such as biomes and water.
- **The skeleton is read and prepared three times.** Height, flow and rivers each read the skeleton's curves out of its graphs. Height and rivers each also prepare them for evaluation.
- **Simplex noise everywhere.** The noise kernel is a top self-time entry in height, landMask, climate, tectonics and skeleton. Close to 1 s of the planet is spent in it.

## What this means for 10.2

10.2 must leave every artifact's hash unchanged, so only optimisations that do the same arithmetic in the same order qualify:

- **Fuse the three tectonic blurs** into one pass over the grid. The sums stay the same, but they now share the kernel loop and the reads.
- **Prepare the skeleton once per world** and share it between height, flow and rivers. The preparation is deterministic, so a cache keyed on the skeleton's hash returns identical results.
- **Index ring containment in relief** with a bounding-box test before `pointInRing`.
- **Cut the allocation churn** in biomeMap and rivers.
- **Hash less**, for example by reusing the digest of an artifact that a stage has just produced instead of computing it again from the data.

Together these are likely worth 1 to 1.5 s on the planet: well short of the 4 to 5 s needed. The rest sits in per-cell work that is already tight loops: noise in the land mask, skeleton elevation in height, and the flood fill. Reaching 5 s will likely take changes that alter the output, such as fewer elevation samples per cell, cheaper noise for the coast, or running independent stages at the same time in the browser. By 10.2's own rule, that belongs in its own change, with 10.3 kept for the relief group's 2 s. That group is at 4.3 to 4.6 s, so it needs halving too.

## What 10.2 changed

Every change below leaves the output identical. `npm run hashes` records every stage's output hashes on the three bench seeds of each preset, and `npm run hashes -- --diff <file>` compares a run with an earlier one. After all the changes, all 9 runs (3 presets × 3 seeds) match the hashes taken before them, stage by stage. `tests/unit/exactKernels.test.ts` also holds the rewritten blur and chamfer to the code they replaced, kept in the test.

| Change                                                                                                                                                                                                                                                                         | Stage                                | Planet, before → after |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | ---------------------: |
| **Gaussian blur.** Sparse rows are spread from their few non-zero cells, the vertical pass reads whole rows instead of striding down the columns, and a caller can ask for only the cells it reads. Each cell still adds its taps in the same order, so the sums are the same. | tectonics, biomeMap, landMask, water | biomeMap 530 → 435–505 |
| **Tectonic rates blurred only at boundary cells,** the only cells they are read at. The test for a cell on a plate boundary no longer builds an array per cell.                                                                                                                | tectonics                            |      920–940 → 380–410 |
| **`chamferNearest` written out** instead of two closures and a `Math.hypot` per cell. It weighs the neighbours in the same order.                                                                                                                                              | tectonics, intraplate                |   intraplate 290 → 177 |
| **Long rings indexed by latitude band** before they are asked what they hold. Only the edges in the probe's band are tested, exactly as `pointInRing` tests them.                                                                                                              | relief, biomeMap, water              |      360–370 → 270–290 |
| **The skeleton's curves kept per graph** until the graph changes. Height, flow and rivers read them once between them, each getting its own copy.                                                                                                                              | flow, rivers                         |      630–660 → 520–610 |

The planet now takes **8.0 to 8.5 s** (three runs, with a load average of 4 to 15), against 8.8 to 10.1 s before. The relief stages take 4.2 to 4.4 s. The continent takes 2.04 to 2.09 s against its 2 s budget, and passed its budget test when run on its own. The region takes 1.07 to 1.4 s against 1 s.

### Tried and left out

- **Speeding up the noise kernels.** Writing `fbm` out on the sphere and replacing `Math.floor` with an integer floor in the simplex kernel changed nothing measurable: V8 already inlines both. The kernel itself is about 40 ns a call, and the land mask alone makes some 15 million calls.
- **Faster digests.** Skipping the key sort for objects whose keys are already sorted, and reading a number's bits through a typed array instead of a `DataView`, changed nothing measurable. Hashing between stages costs about 460 ms on the planet, mostly in walking the skeleton and river graphs.
- **Flooding land only in the flow stage.** It was not faster, and it changed which of two equally low cells the flood pops first. That moved 386 flow directions on the planet.
- **Skipping the skeleton where its share is zero.** Only 2% of the skeleton's cells have a zero share.
- **Preparing the skeleton faster.** It takes about 300 ms on both the region and the planet. A line-level profile spreads that over sampling the curves, bending them, their per-sample attributes and the bucket index, with no single hot spot. Working out the log areas once per anchor gained nothing.

### What is left

The remaining 3 s are not in any one place:

- Height's skeleton elevation (about 750 ms), and preparing the skeleton (300 ms, done again in part by rivers).
- The skeleton stage itself (about 900 ms).
- The noise in the land mask, the flood fill and the climate loop.

Any further cut there either changes the output or is a rewrite of a kernel. The options:

- **Fewer mountain samples.** Two skeleton samples per mountain cell instead of four would save about 0.35 s. Narrow valleys would alias a little more.
- **Half-resolution land mask noise.** The continent noise and the border warp read at half resolution and interpolated would save about 0.35 s. Coasts and region borders would move by up to a cell in places.
- **`Math.hypot` replaced by `sqrt(x² + y²)`** in the skeleton's per-sample loops: it is ten times faster. The two differ in the last bit in about 38% of calls.
- **Running the kernels elsewhere.** Independent stages could run at once in workers, or the kernels could be ported to WebAssembly. Neither shows in the Node bench as it is measured.

## Trying parallel rows

After 10.2, the per-cell kernels were split by bands of rows across threads, to see whether parallelism alone brings the planet under 5 s. It does not, but it takes a quarter off.

### How it works

- **Row kernels** (`src/lib/world/parallel/rows.ts`). A kernel computes rows `from` to `to - 1` of a grid from a plain, cloneable value, and reads nothing from other rows' results. A stage with several passes (climate: the wind's walk, the eddies' blur across rows, then cooling and seasons) is written once as a generator that yields each pass of rows. `runInline` runs it whole on the calling thread; `runOnPool` runs each pass by bands on a pool.
- **The pool** (`src/lib/world/parallel/pool.ts`). The pool sends each job's shared value once to every thread, then hands out bands (six per thread) as threads finish theirs, so mountain rows do not hold the job up. Typed arrays go through `SharedArrayBuffer`: one copy, read by every thread. Each thread keeps its own scratch: the skeleton's query buffers are written by every query, so `forThread` gives each thread fresh ones.
- **The kernels split so far** (`src/lib/world/parallel/kernels.ts`):
  - height: its half-resolution land and its per-cell loop;
  - the land mask's continent noise, border warp and coast detail;
  - climate's two passes.
    The region of each cell is found in the bands. Per-region sums are still added on the calling thread, in row-major order as before, since a different order would change the last bits.
- **Threads under Node** (`scripts/nodeRowPool.ts`). The scripts start Node threads, with the thread's entry bundled by esbuild first: `npm run bench -- --threads [N]` and `npm run hashes -- --threads [N]`. Without the flag, and in the tests and the browser, everything runs inline as before.

### Output

The output is identical. `npm run hashes` matches the baseline on all 9 runs, both inline and on 8 and 10 threads. `tests/unit/rowPool.test.ts` generates a region through the real pool protocol, with three pretend threads that clone every message, and requires every stage's hashes to equal the inline run's. Removing a kernel from the registry makes it fail.

### Timings

Planet, median of the three bench seeds, 10 threads on the M3 Pro (5 performance and 6 efficiency cores), with other programs loading the machine:

| Stage     |                                Inline |                                    10 threads |
| --------- | ------------------------------------: | --------------------------------------------: |
| height    |                                  2100 |                                      840–1000 |
| landMask  |                                  1430 |                                       300–390 |
| climate   |                                   660 |                                       170–250 |
| **total** | **7680** (load 5), **8980** (load 11) | **5780** (load 5), **6620–6850** (load 11–14) |

The region (about 1.08 s) and the continent (1.93–2.0 s) do not change. Their time is in the skeleton and in preparing it for height, both sequential at that size.

### What is left on the planet, at about 5.8 s

- **Sequential by nature:**
  - the flood fill in flow (about 0.3 s);
  - building and storing graphs in skeleton and rivers;
  - hashing between stages (about 0.46 s);
  - preparing the skeleton for height (about 0.3 s).
- **Parallel, but not split yet:**
  - the skeleton stage's terrain grid (about 0.14 s);
  - placing river points on their valleys (about 0.25 s, called from inside the rivers stage's sequential loop);
  - biomeMap's per-biome blurs (about 0.15 s).

  Together they would bring the planet to about 5.3–5.5 s on a quiet machine: still not under 5 s.

- **Not wired at the time:** threads in the browser (they are now, see below). The pool would need Web Workers started inside the stage workers. It would also need the page served cross-origin isolated (COOP and COEP headers) to share memory; without that, every thread gets its own copy.

## Generation in the browser

Done during `physical-processes`, whose sediment made the height slower. All of it leaves every world identical to the bit: `npm run hashes` matches on the nine bench worlds, with saved-world settings and with new-world ones, inline and on 6 threads.

### What changed

- **The build keeps private class fields** (`build.target` in `vite.config.ts`). Vite's default target rewrote `#field` as a `WeakMap` lookup. The flood's heap and the hashing use them in their inner loops, so the built app was far slower than Node, and the bench could not show it. Flow on a planet went from 2.28 s to 0.27 s.
- **The row kernels run on threads in the browser** (`parallel/browserPool.ts`). The page starts up to 8 and lends them to the stage workers. Light work on grids under 700,000 cells stays inline, since sending it out took longer. If a thread fails, the kernel runs where it was called.
- **Two more kernels take rows:** sampling the skeleton's curves, and the climate run before the relief.
- **`hypot` for two arguments** (`geometry/hypot.ts`) gives `Math.hypot`'s result to the last bit in a third of the time.
- **Graphs handed over as they are.** The skeleton stage no longer exports its graphs for the world to rebuild them.
- **Work no longer repeated:** the distance to raised islands is measured once for the four stages that ask for it, and a row's step lengths once per row.
- **Plain arrays** in the skeleton's points, graph, curves and ridges in place of maps and growing lists.

### Timings

The built app in Chrome on the M3 Pro, median of three, in ms. Other programs loaded the machine, and single runs varied by up to 45%. "Before" is `934b3ed`, without sediment or any of this.

| World             | Stages before | Stages now | Ready map before | Ready map now |
| ----------------- | ------------: | ---------: | ---------------: | ------------: |
| region bench-1    |          1768 |       1122 |             3191 |          1687 |
| region bench-2    |          1681 |       1291 |             3045 |          1566 |
| region bench-3    |          1695 |       1210 |             3079 |          1473 |
| continent bench-1 |          2685 |       2010 |             4359 |          2474 |
| continent bench-2 |          2527 |       2012 |             4153 |          2403 |
| continent bench-3 |          2913 |       1865 |             4905 |          2298 |
| planet bench-1    |          9739 |       5150 |            14140 |          7003 |

`npm run bench` runs on one thread: 1.5 s, 2.2 s and 8.6 s.

### Budgets and goals

The goals stay 1 s for a region, 2 s for a continent and 5 s for a planet, 2 s of it for its relief and rivers. On threads the continent meets its goal, at about 1.8 s; the region, at 1.3 s, and the planet, at 5.8 s, do not. Since `run-checks-in-ci`, `npm run budget` checks other limits, on threads: 1.5, 2.2 and 6.5 s, and 3.2 s for a planet's relief and rivers. They sit just above today's times, so that a change that makes generation slower fails. Lower them when it gets faster.

### What is left

On a region, the skeleton takes about 0.45 s for some 100,000 points and the height 0.35 to 0.45 s, much of it preparing that skeleton. Fewer points would bring it well within budget, and change every region: with a point budget of 60,000 instead of 120,000, a region took 0.6 to 0.7 s on 8 threads against 1.0 to 1.4 s, its points 6.4 to 9 km apart instead of 4.5 to 6.4.
