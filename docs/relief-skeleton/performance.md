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
