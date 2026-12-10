# Design

## Context

See proposal.md for the motivation. What the code does today, and the constraints it sets:

- **Scale.** The height grid has about 0.234° per cell at every preset (`defaultResolutionFor`, capped at 1536), which is about 26 km. A planet is 1536 × 725 ≈ 1.1 M cells.
- **Mountains.** `computeHeight` adds `mountainRange · rangeShare · core^1.5 · (0.55 + 0.45 · ridged) · steep` on uplift belts. Hotspot and suture fields add their own heights. `erodeHeight` (stream power, 12 implicit steps, rerouted every 3) and `glaciateHeight` then wear the grid.
- **Close zoom.** `detail/detail.ts` interpolates the stored field and adds noise octaves; on mountains they lean towards ridges and are calmed in stored valleys. `detail/valleys.ts` carves V or U valleys along stored river polylines. Detail must be a pure function of world, position and level, identical on every thread.
- **Rivers.** The `flow` stage routes on the stored grid: priority flood, then jittered D8. `rivers` extracts a DAG from discharge, straightens the staircase, corner-cuts and adds meanders.
- **Edits.** Edits are semantic, target an artifact, and are replayed after the stage producing it; stages never read the log (hotspots are the latest example). Every field, graph and geometry is saved.
- **Measured time** (Node, M3 Pro, seed `bench-1`, full pipeline):

  | Preset    |  Total |
  | --------- | -----: |
  | Region    | 0.54 s |
  | Continent | 1.46 s |
  | Planet    | 10.1 s |

  The planet's height step costs 4.1–4.8 s: base noise 1.7 s, erosion 1.5 s, glaciation 1.6 s. Its flow costs 0.45–0.84 s and its rivers 0.5–0.6 s. The other stages total about 4.6 s, led by:

  | Stage          | Planet time |
  | -------------- | ----------: |
  | Land mask      |      0.95 s |
  | Tectonics      |      0.86 s |
  | Climate        |      0.61 s |
  | Biome map      |      0.56 s |
  | Relief tracing |      0.45 s |

- **The lab** works on a 360² unit square, about 50 km across if its trunk floor (0.044 of the map) is an alpine floor of about 2 km. It is therefore two stored cells wide, and the lab's whole structure lies below the stored resolution.

## Goals / Non-Goals

**Goals:**

- One elevation model for mountains, used for the stored field, close zoom and 3D, driven by data the user can edit.
- Mountain drainage that is identical in the skeleton, the stored routing and the drawn rivers.
- Generation within the budgets in `generation-pipeline`, with the planet's relief and river stages at most 2 s.

**Non-Goals:**

- A skeleton for plains. Their noise relief, micro-relief and grid drainage already work and are cheap.
- Matching the lab bit for bit in the world. Only the reference port is exact. The world model uses segment projection, world units and area-driven widths.
- Incremental regeneration after an edit. The height step and everything downstream rerun, as for hotspots.

## Decisions

### 1. A stored skeleton plus a pure elevation function, not a finer grid

The skeleton (curves with anchors) is the source of truth for mountains. Elevation is a function `E(x, y)` of it.

- _Alternative: raise the stored resolution to about 4 km._ A planet would need about 45 M cells, roughly forty times today's 4 s height step, and close zoom would still need structure below 4 km.
- _Alternative: close-zoom-only valleys along today's rivers (`add-alpine-valley-detail`)._ The lab's own notes say this gives a different result: the structure has to shape the whole range before drainage is solved. That change is superseded.
- _Alternative: river-first procedural terrain (Génevaux et al. 2013) without uplift._ It is harder to tie to plates and to the existing height targets.

### 2. Skeleton generation: stream power on an adaptive point graph

This is a single kernel, `skeleton/generate.ts`, run in the height worker.

- **Points.** Jittered points on a hierarchical lattice in degrees, scaled by cos(latitude). The density comes from a mountain weight: the same uplift, suture and hotspot terms `computeHeight` uses, through the same resampling. Spacing is about 4–5 km where the weight is full, coarsening to about 4 stored cells at the domain margin. A point's id comes from its lattice cell `(level, i, j)`, not its array index, so ids survive changes to density elsewhere. Spacing is derived from a point budget: the mountain area is estimated first, then spacing = max(4.5 km, √(area / budget)), with a budget of about 120 k points. A region then gets about 5 km, and a planet about 10–12 km.
- **Graph.** A Delaunay triangulation, with `d3-delaunay` already a dependency, gives the neighbours. Its convex-hull and domain-margin nodes, plus coastal nodes, are outlets held at the base elevation, which is the uplands noise.
- **Solver.** The implicit stream-power update from `erosion.ts` (Braun & Willett 2013), with m = 0.5 and n = 1, on the graph. It runs a fixed 24 iterations, rerouting by graph priority flood every 4, the same scheme as today with a larger step. Uplift U is proportional to the target height `T(x)`: today's no-erosion mountain formula (belt core, crests, hotspot and suture heights).
- **Strike alignment.** The belt's strike is taken from the gradient of the smoothed uplift field. An edge's erodibility is scaled by `1 + a · cos²(angle to strike)`, with a ∈ [0, 3] mapped from "Strike alignment". Edges along the belt erode faster, so trunks take them and tributaries cut across.
- **Absolute heights.** The solver gives structure and relative relief: `r = h / h_ridge(local)` ∈ [0, 1]. Absolute heights come from the existing targets:
  - bed z = `T − erosion · D · (1 − r) · (T − base)`, where D is the default depth share, calibrated so a trunk lies 0.5–0.7 of the way down;
  - crest z = `T` at the ridge anchor.

  This keeps the "max elevation at the hardest collision, ceiling, within 10%" rules without a separate calibration pass, and erosion 0 means beds at T, which carves nothing.

- _Alternative: grow trees procedurally inside each catchment without a solver._ It is cheaper, but divides and valley spacing do not emerge from uplift, and the arrangement is the thing the lab warns about.

### 3. Extraction and storage

- **Valleys.** Valleys are the tree edges whose drained area is at least `A_store`. It is chosen so the anchors stored stay under the cap, at most 60 k, after simplification. Stems are formed by following the biggest inflow, and each has a Strahler order. Chains are simplified with Douglas–Peucker at 0.3 × local spacing, always keeping mouths, confluences and heads.
- **Ridges.** Ridges are the Voronoi edges between points whose catchments, meaning their nearest stored-valley ancestor, differ. Each ridge anchor sits at the midpoint of the Delaunay edge it crosses. Edges are chained into polylines, ridges shorter than 2 spacings are dropped, and chains are simplified the same way.
- **Graphs.** The artifact `skeleton` holds two graphs:
  - `skeletonValleys`, directed from each anchor to the anchor downstream. Nodes carry `{x, y, z, area, glacial, outlet?}`, and edges carry `valleyId`.
  - `skeletonRidges`, undirected. Nodes carry `{x, y, z}`, and edges carry `ridgeId`.

  A confluence is one node with several in-edges. Per-valley character (the lab's `basin`) is hashed from the seed and valley id, not stored.

- **Ids.**
  - `sk_v<level>_<i>_<j>` for valley anchors;
  - `sk_r<pointA>_<pointB>` for ridge anchors, the two ids sorted;
  - `vl_<first anchor above the mouth>`;
  - `rd_<first anchor>`.
- **Size.** At about 60 bytes per anchor in JSON, a region (around 15–25 k anchors) adds about 1–1.5 MB and the cap about 3.6 MB. One planet field is already about 6 MB.

### 4. The elevation function

`skeleton/evaluate.ts` prepares the skeleton once per world into typed arrays and a bucket index. It then answers `E(x, y)`, used by the height kernel, the detail sampler and the tile worker.

- **Curves.** As the lab §4:
  - uniform Catmull–Rom through the anchors;
  - seeded normal displacement `V · sin²(πt) · min(c, span) · bend(s)`, with lab frequencies rescaled to world km;
  - anchors fixed;
  - two arc lengths.

  Curves are sampled into polylines at 1/8 of the local floor width or 500 m, whichever is larger. Segment projection replaces the lab's nearest-sample rule.

- **Cross-section.** As lab §7, with widths from hydraulic geometry: floor half-width `w = w0 · (A / A0)^0.5 · taper(u)`, and wall width `W = W0 · (A / A0)^0.3`. The constants are calibrated so a trunk draining about 2,000 km² has about a 1 km floor half-width and a 9 km wall, the lab's trunk in km. Tributary taper, flank exponent from `basin`, asymmetric wall noise, spur phase and the inner channel follow the lab formulas, with lengths in km.
- **High ground.** `high = T(x) · (a + (1 − a) · exp(−r² / (b · breadth)))`, where:
  - `r` is the distance to the nearest ridge;
  - the crest value near a ridge is the ridge's interpolated stored z rather than T, so a moved ridge carries its crest;
  - `a` is about 0.55, calibrated against the lab's base-to-crest ratio.
- **Carving.** `E = min over valleys(bed + f · (high − bed))`, every valley carving the same `high`. Glacial weight g, stored per anchor, widens the floor by `1 + 0.8g` and raises the flank exponent towards a U shape.
- **Domain edge.** `E` is blended into the non-skeleton terrain by the mountain weight's smoothstep over the margin.
- **Stored field.** In the height kernel, each cell's elevation is the mean of 2 × 2 samples of `E`, inside the domain only. Outside, today's noise, micro-relief and rifts stay, and the erosion and glaciation calls are removed.
- **Cost.** The planet's 1.1 M-cell base-noise loop, 1.7 s today, is the other half of the height budget. Plains noise is computed at half resolution and upsampled bilinearly, with micro-relief kept at full resolution. A test checks that this keeps the "plains stay plains" and micro-relief scenarios.

### 5. Glaciers on the tree

`glaciation.ts`'s mass balance (snowline by latitude, accumulation above it, melt below) is moved onto the valley tree:

- ice flux accumulates down the stems;
- the bed is lowered by `GLACIAL_DEPTH · √(flux / scale)`, capped at `MAX_OVERDEEPEN`, never below the 200 m guard or sea level;
- `glacial = smoothstep` of the flux is stored per anchor.

Basins appear where a lowered bed falls below the bed downstream. The stored grid sees them through the averaged `E`, and lakes form where they are big enough.

### 6. Rivers through the valleys

- **Flow.** `steps/flow.ts` reads the skeleton. Each valley polyline is rasterised onto the height grid with a supercover line. The routing surface is `min(height, bed z interpolated along the valley)`, kept non-increasing downstream along each valley. The stored height is untouched. Burning happens before the priority flood, so D8 follows the valleys.
- **Rivers.** `steps/rivers.ts` identifies, for each reach, the valley whose burned cells cover at least 80% of its cells. Such a reach's geometry becomes that valley's inner-channel polyline between the projections of its end nodes, and the nodes snap to it. Meanders are skipped there, and stem smoothing still applies outside. The DAG and node ids still come from cells, so validation is unchanged.

### 7. Close zoom

- **Snapshot.** `DetailSnapshot` gains the prepared skeleton, as typed arrays posted once per world. Detail and tiles build `E` with a `within(bounds)` fast path, as `valleys.ts` does today.
- **Blend.** Inside the domain, `detail(L) = mix(bicubic(stored), E', smoothstep(0, 3, L))`. Here `E'` is `E` plus level-of-detail tributaries, plus finishing erosion where active, plus the lab's fine texture octaves. Level 0 is therefore exactly stored. Plains detail is unchanged, and the mountain noise octaves and `valleys.ts` carving are retired inside the domain.
- **Level-of-detail tributaries.** They are spawned per parent segment: segment id plus seed gives deterministic mouths along each bank, spaced about `W / 2` with jitter. Each heads up the high-ground gradient, towards the nearest ridge, and stops `0.15 W` short of it. Its bed starts at the parent's bed and rises with the lab's tributary grade `(0.4 + 2u²)`. They are carved with the same cross-section, with widths from a nominal area of 1/8 of the parent's. A second generation is spawned from first-generation walls at the next threshold. Bucket keys make them findable from any point.
- **Finishing erosion.** It works on a world-fixed lattice of about 150 m in degrees, scaled by cos(latitude) of each block's centre row. Blocks have 192² cores with a 32-cell margin each side. The lab §8 algorithm is applied:
  - nine passes;
  - Float32 jitter seeded by `seed ^ hash(block)`;
  - floors (lab `blend = 0`) and block borders fixed;
  - uplift term.

  A sample is the weighted mean of the covering blocks, with weights falling linearly to 0 across the margins. Blocks are cached in an LRU, about 64 blocks of 256², or 16 MB, in each thread. A block costs one 65 k-cell, nine-pass run, estimated at 50–90 ms in a worker.
  - _Alternative: per-tile erosion._ It gives different answers by tile and breaks "same answer everywhere".
  - _Alternative: no finishing erosion._ This is the fallback if the seam scenario cannot be met: the spur waves alone still give gullies.

### 8. Editing

The edits are `moveSkeletonAnchor { anchorId, x, y }` and `removeValley { valleyId }`, both targeting `ARTIFACT_SKELETON` and replayed after the skeleton stage.

- **Moves.** A move changes only the node's position. A confluence is a shared node, so tributary mouths follow automatically. An outlet anchor (`outlet: true`) refuses the move.
- **Removals.** A removal deletes the stem's edges and nodes and, recursively, every stem draining into it. The parent's confluence node remains.
- **Handles.** They are drawn from the graphs, filtered by the valley order and ridge length visible at the zoom, with at most 2,000 handles. During a drag, only the dragged node's incident curves are rebuilt and drawn, using the evaluate module's curve builder, over the old terrain.
- **Release.** Release records the edit, and the height step and everything downstream regenerate: about 0.3–0.6 s on a region.

### 9. The lab port and the benchmark

- **Lab port.**
  - `src/lib/world/skeleton/lab/` is a literal port of `mountain-lab.html`: Float64 for heights, Float32 for jitter and distances, the same heap order and tie rules.
  - `tests/unit/mountainLab.test.ts` checks the SHA-256 digest, using `node:crypto`, and the four sample values.
  - `src/routes/lab/+page.svelte` renders it with the §9 shader and the §10 controls.
  - The original HTML and its specification are copied to `docs/mountain-lab/` for reference.
- **Benchmark.**
  - `scripts/bench.ts`, through `vite-node`, runs `createWorld` plus `runStale` three times per preset with fixed seeds, and prints a per-stage median table; `npm run bench` runs it.
  - `tests/unit/budget.test.ts` runs the same harness and asserts the budgets, multiplied by `BENCH_FACTOR` (default 1).

## Risks / Trade-offs

- **[Arrangement does not look like the lab]** Scattered curves give a different landscape. → Strike-aligned erodibility. A calibration task renders a 50 km crop of a region at zoom 10 next to the lab image, and tunes `a`, `A_store` and the width constants until valley hierarchy and spacing compare.
- **[Point graph too slow for the planet]** → A fixed point budget, a fixed iteration count, reflooding only every 4 iterations, and typed-array graph adjacency. The budget test catches regressions, and the point budget is the lever.
- **[Evaluating `E` is too slow on 1.1 M cells or on tiles]** → Evaluate only inside the domain, about 15% of planet land. Bucket index, segment projection and 2 × 2 supersampling. If needed, evaluate a quarter-resolution grid and refine near valleys.
- **[Erosion block seams]** → Overlapping blocks with cross-fades and fixed valley floors keep most drainage inside blocks. The seam scenario gates the feature, and the fallback disables finishing erosion.
- **[Rivers lose valley geometry at confluences or lakes]** → Geometry substitution is per reach, with end nodes snapped to the curve. Lake reaches keep cell geometry, and the DAG validation is unchanged.
- **[Planet budget depends on unrelated stages]** About 4.6 s sits in other stages today. → A dedicated task group profiles and optimises them. If it grows beyond a few targeted fixes, it is split into its own change, and the relief group still has to meet its 2 s.
- **[Orphaned edits]** Upstream changes can move the skeleton's points. → Lattice-based ids keep most anchors. Edits naming missing anchors do nothing, as with hotspots.
- **[Bigger documents]** → The anchor cap is 60 k. Per-valley character is derived, not stored.

## Migration Plan

- **Old worlds.**
  - `serializer.ts` moves `erosion` and `glaciation` from `stepParams.height` to `stepParams.skeleton` on load and drops them from height.
  - The skeleton artifact is missing on load, so it and everything downstream regenerate.
  - Existing `moveRiverNode` edits on mountain rivers may no longer find their node and do nothing, as they do today after any regeneration.
- **No compatibility switch.** Breaking changes are accepted, so terrain-equivalence tests against the old height (erosion and glaciation scenarios) are removed or rewritten as the delta specs state.
- **Rollback.** Rollback is reverting the change. Documents saved by the new version carry a skeleton graph and skeleton parameters that an older build ignores.

## Open Questions

- Exact calibration constants: `A_store`, width exponents, the depth share D, the high-ground share `a`. They are settled during calibration against the lab render and do not change the specs.
- Whether two generations of level-of-detail tributaries are enough at zoom 14 and beyond. More can be added without changing the model.
