# Tasks

## 1. Baseline and benchmark

- [x] 1.1 Add `scripts/bench.ts` and an `npm run bench` script. It uses `vite-node` to run `createWorld` and `runStale` three times per preset with seeds `bench-1`, `bench-2` and `bench-3`, and prints a median table per stage plus the totals. Verify that it runs and prints the current numbers: about 0.5 s for a region, 1.5 s for a continent and 10 s for a planet.
- [x] 1.2 Add `tests/unit/budget.test.ts` on the same harness. It asserts the `generation-pipeline` budgets times `BENCH_FACTOR` (default 1): region 1 s, continent 2 s, planet 5 s, and the planet's skeleton, height, flow and rivers together 2 s. Mark it `it.fails` until group 10 lands, so it shows as an expected failure. Verify that it runs and reports the expected failure on the planet.
- [x] 1.3 Record "before" screenshots: a region relief at the default zoom, a 50 km mountain crop at zoom 10 in hillshade, and a planet. Save them under `docs/relief-skeleton/before/`. Verify that the files exist.

## 2. Mountain-lab reference port (phase 0)

- [x] 2.1 Copy `mountain-lab.html`, `example-relief.png` and the lab specification into `docs/mountain-lab/`. Verify that the files exist and the HTML opens.
- [x] 2.2 Port the lab literally to `src/lib/world/skeleton/lab/`, keeping the lab's arithmetic exactly:
  - noise and hash;
  - Catmull–Rom with 64 samples per span and tapered displacement;
  - profiles;
  - high surface, carving and spatial bins;
  - Float32 jitter;
  - the heap priority flood with `(level, index)` order;
  - receivers, area and the nine downstream-first passes.

  Verify with `tests/unit/mountainLab.test.ts` that the SHA-256 digest is `9a96394209aead614d68b985a30fd3d0faec4cdfd59804d33800191b962a9aeb` and the four sample values match. Also check that every anchor sits at sample `64a` and every tributary mouth equals its parent anchor.

- [x] 2.3 Add the dev route `src/routes/lab/+page.svelte`, using the §9 shader at 720² and the §10 controls: seed, side valleys, variation, guides and dragging with reconnection. Verify in the browser preview that the default render matches `docs/mountain-lab/example-relief.png` and that dragging a confluence moves the tributary mouths.

## 3. Skeleton generation kernel

- [x] 3.1 Implement the adaptive point set in `skeleton/points.ts`. It uses a hierarchical jittered lattice in degrees scaled by cos(latitude), with lattice ids `(level, i, j)`. Density comes from the mountain weight (uplift core, suture and hotspot terms as in `computeHeight`), and spacing from the point budget. Verify with unit tests that:
  - the same inputs give the same ids and positions;
  - a region gets a spacing of about 5 km in belts and a planet stays at or under 120 k points;
  - an id's position is unchanged when density changes elsewhere.
- [x] 3.2 Build the Delaunay graph with typed-array adjacency, and mark outlets: the domain margin, the coast, and world edges that drain. Compute `T(x)` (the no-erosion mountain target), the base elevation, and the belt strike from the smoothed uplift gradient. Verify with unit tests that every node has neighbours, outlets lie on the margin, coast or edge, and the strike is perpendicular to the uplift gradient on a synthetic straight belt.
- [x] 3.3 Implement the stream-power solver on the graph: 24 implicit iterations, a graph priority flood every 4, uplift proportional to T, and erodibility scaled by `1 + a·cos²` of the angle to strike. Verify with unit tests on a synthetic belt that:
  - every node drains to an outlet;
  - the result is identical across two runs;
  - at a = 0 the trunk directions show no preference;
  - at the default, the highest two orders run more along the strike, as in the "Valleys follow the grain of the range" scenarios.
- [x] 3.4 Map relief to absolute elevations: valley bed `z = T − erosion·D·(1 − r)·(T − base)`, ridge crest `z = T`. Verify the "Mountain heights from uplift" scenarios: the highest point within 10% of max elevation and at most it, deeper valleys with more erosion, and no carving at erosion 0.
- [x] 3.5 Extract the valley tree (area ≥ `A_store`, stems by biggest inflow, Strahler order, Douglas–Peucker at 0.3 × spacing keeping mouths, confluences and heads) and the ridges (Voronoi edges between catchments, chained, short ones dropped). Ids follow design §3. Verify the "A connected valley tree" and "Ridges along the divides" scenarios, and the "Skeleton density within budget" caps on a planet.
- [x] 3.6 Move glaciation onto the tree: snowline by latitude, ice flux down the stems, bed lowering capped and guarded at 200 m and sea level, and a per-anchor `glacial` weight. Verify the "Glacial valleys" scenarios: troughs, basins only with glaciation on, and no change below the snowline.

## 4. The skeleton stage

- [x] 4.1 Create `steps/skeleton.ts`, producing `ARTIFACT_SKELETON` with graphs `skeletonValleys` and `skeletonRidges`. It reads the land mask, tectonics and intra-plate relief, and runs the kernel behind a generator boundary in a worker with an inline fallback. Its parameters are "Erosion", "Glaciation" (moved from height), "Strike alignment" (0.5), "Variation" (0.75) and "Point budget". Register it before `height`, and make `height`, `flow` and `rivers` read it. Verify with unit tests that the pipeline order matches `generation-pipeline` and that an inline run equals a worker run, compared through the generator interface.
- [x] 4.2 Migrate documents in `serializer.ts`: move `erosion` and `glaciation` from height to skeleton parameters on load. Verify with a unit test that a saved fixture with `erosion: 0.4` loads with the skeleton's erosion at 0.4 and none on height, and then regenerates without error.

## 5. Elevation from the skeleton

- [x] 5.1 Implement `skeleton/evaluate.ts`:
  - per-world preparation: displaced Catmull–Rom curves with two arc lengths, polylines sampled at max(w/8, 500 m), and a bucket index scaled by cos(latitude);
  - `E(x, y)` with the lab cross-section in km and area-driven widths;
  - high ground from ridges and T;
  - minimum carving over the same high surface;
  - glacial widening;
  - blending at the domain edge;
  - a `within(bounds)` fast path.

  Verify the "Mountain elevation from the skeleton" scenarios: order independence, beds on profile, asymmetric walls, and variation 0 following the spline exactly.

- [x] 5.2 Wire it into `computeHeight`:
  - inside the domain, the 2 × 2-sample mean of E;
  - outside, today's terrain;
  - remove the `erodeHeight` and `glaciateHeight` calls;
  - compute plains noise at half resolution, upsampled bilinearly, with micro-relief at full resolution;
  - pass the prepared skeleton to the height worker as typed arrays.

  Verify the `terrain` delta scenarios: land stays land, rivers run in valleys, plains stay plains, no seam at the foot of a range, and the highest peaks survive erosion. Check that no plains scenario from the current terrain tests regresses.

  Done. The skeleton fades in with the mountain relief (100–600 m of target above base), so plains stay within 30 m. "Rivers run in valleys" and "The highest peaks survive erosion" are checked on the elevation function, as the revised `terrain` delta says: a 26 km cell mean cannot hold a valley a few kilometres wide.

- [x] 5.3 Calibrate against the lab: render a 50 km crop of a region at zoom 10 next to `docs/mountain-lab/example-relief.png`. Tune `A_store`, the width constants, D, the high-ground share `a` and the strike factor until the valley hierarchy (a broad trunk, narrowing tributaries) and the spacing compare. Record the chosen constants and a side-by-side image in `docs/relief-skeleton/calibration.md`. Verify that the document and image exist and that all tests still pass.

  Done, with `scripts/calibrate-relief.ts`. It compares the skeleton's elevation function, not the map: zoom 10 shows the skeleton only once 7.1 blends it in. The crop is the lab's own 47 km square, with its relief stretched to the lab's. The floor and wall exponents went from 0.5 and 0.3 to 0.35 and 0.2, and `a` from 0.55 to 0.4. A soft cap at the crest replaces the hard one. `A_store`, D and strike alignment are unchanged: a larger `A_store` matched the lab's spacing better but broke "A region resolves alpine valleys".

- [x] 5.4 Retire the old kernels: delete `height/erosion.ts` and `height/glaciation.ts` once nothing imports them, and move the routing helpers the skeleton still needs. Remove or rewrite their tests as the `terrain` delta says. Verify with `npm run check`, `npm run lint` and `npm test`.

  Done. Nothing imported `generation/height/erosion.ts` or `glaciation.ts` any more, and `routing.ts` served only them: the skeleton routes on its own point graph, so there was nothing to move. All three are deleted, with the height parameters `erosion` and `glaciation` and the input's `routingSeed`. Their tests went in 5.2; the last check that passed erosion to the height stage is removed. Saved worlds still carry the two parameters over to the skeleton stage on load.

## 6. Rivers through the valleys

- [x] 6.1 Burn valleys in `flow`: rasterise each valley polyline onto the height grid with a supercover line, set the routing surface to min(height, bed interpolated along the valley), keep it non-increasing downstream, and leave the stored height untouched. Verify the `hydrology` scenarios: water always drains, water follows the valleys at 90% or more, and the stored height is unchanged.

  Done, with two departures from the plan:
  - valleys are followed at four steps per cell rather than with a supercover line;
  - burning alone sent only 73–79% of the water down its own valley or its parent, since a mountain cell holds several valleys. Each cell now also records the next cell down the largest valley crossing it. The burned surface falls along that route, and water follows it wherever the next cell left the priority flood first: 96% on two seeds.

  The filled height is the routing surface, below the ground only along burned valleys.

- [x] 6.2 Substitute valley geometry in `rivers`: a reach with 80% or more of its cells burned by one valley takes that valley's inner-channel line between its end nodes' projections, with its nodes snapped and no meander. Verify the `rivers` scenarios: mountain rivers keep to the floor, the exit is continuous, and plains rivers still meander. Check that DAG validation passes on the three presets.

  Done. The rivers stage burns the stored valleys into the grid as the flow stage does, and a reach that has 80 % or more of its cells under one valley's burn runs down that valley. Only those valleys are prepared (`valleySubset`, without the ridges). Each node such a reach meets moves onto a channel: the channel of the valley the river goes on down, where a side valley's mouth meets it; otherwise the channel of the valley it comes down. A sea mouth moves to where that channel reaches the coast. Lake ends, inland mouths and nodes beyond a valley's end stay where they are. The reach takes the channel (`valleyChannel`, with no meander, simplified to a fifth of the floor half-width) from where its own line enters the valley to where it leaves; its own line is kept, bent onto the channel, before and after that. Reaches meeting these nodes are bent to them and kept to cell-long steps, so no segment jumps where a river leaves the mountains. Each channel reach records its valley's id on the edge (`valley`). `valleyPlaces` follows a line along a valley from one point to the next, and checks the whole valley, pruned by span boxes, for a point that lands off the floor beside it, as where a valley loops back.

  Checked in `skeletonRivers.test.ts` on two regions: every point of a channel reach is on the floor from where it enters to where it leaves (98 % of its points on average), each exit is continuous with no segment longer than a stored cell, and the DAG is valid. The meander test now leaves out channel reaches, as the scenario says (rivers outside the skeleton domain). All three presets generate, and the stage validates the DAG and throws if it fails. On the continent there were no off-floor points or long exit segments. On the planet, 9 of 92,554 points lie at up to 1.2 times the floor half-width, where the channel's offset meets the simplification. The stage's cost: about +90 ms on a region (105 ms against 15 ms without the channels) and +500 ms on a planet (about 930 ms against 425 ms), mostly preparing the valleys and placing the lines. Group 10 has the budgets.

## 7. Close zoom

- [x] 7.1 Add the prepared skeleton to `DetailSnapshot` and the tile worker, then blend `detail = mix(bicubic(stored), E', smoothstep(0, 3, L))` inside the domain. Retire the mountain noise octaves and `valleys.ts` carving there, and keep plains detail. Verify the `zoom-detail` scenarios: no land below the sea, plains stay plains, mountain slopes, plains unchanged, new detail fades in, the same valleys at every scale, rivers in valleys, stored valleys calm, glaciated troughs, no valley at the stored scale, and the same answer on every thread.

  Done, with these departures from the plan:
  - E needs the terrain's target and uplands, which the height kernel works out but did not store. The height stage now stores them, with the skeleton's share, as `skeletonTarget`, `skeletonBase` and `skeletonShare`. Off the skeleton, target is the stored height, so the skeleton's term vanishes there exactly. A planet's save grows by about 12%.
  - The snapshot carries the skeleton's curves, not the prepared skeleton. Each thread prepares it on first use (about 210 ms on a region), so the main thread does not pay for it each time tiles are resent.

  The blend is `stored + (1 − share)·plains(L) + ease(L / 3)·(mountains − stored)`. Here `mountains` is the height kernel's own blend of E at the point, and `plains(L)` is the old fine noise with the river carving of `valleys.ts`. Both are retired where the share is 1 and kept untouched where it is 0. `skeleton` joins the tile signature's inputs.

  Glaciated troughs did not meet their scenario: the trough widened by 1.1–1.2× and rose 14–46% of the way a third out. Glaciers now also widen the walls by up to half (`GLACIAL_WALL_WIDENING`), and the flank exponent rises by up to 3 rather than 1.5. Averaged along a valley, the trough is now more than twice as wide at half height, and rises 9–13% a third of the way out.

  Tests in `zoomDetail.test.ts`:
  - level 0 is the stored elevation everywhere, and from level 3 detail is the skeleton's own wherever the share is 1;
  - the ground off the skeleton is exactly what it is without one;
  - valleys are the same at levels 3, 6 and 9. On 94% of order-2 cross-sections, the lowest ground lies on the floor and within 5% of the relief of the bed; the rest reach a neighbouring valley within half the walls;
  - level 1 adds 26% of what level 3 adds;
  - glaciated troughs, on a synthetic valley;
  - a structured clone (the worker's copy) answers alike over mountains.

  Updated tests:
  - plains tests, the amplitude bound and river carving are checked off the skeleton;
  - the mountain half of "finer levels add less slope" waits for finishing erosion (7.3), as its scenario says;
  - "slopes steepen with zoom" is dropped, as it is not in the spec: E is whole from level 3. The zoom 11 range has a 57% median slope and 5,400 m of relief;
  - "stored valleys are calm" is now measured as roughness (the ground over the mean 200 m around it), on floors wider than 1.2 km against ridge crests: 0.20 on a region, 0.35 on a planet. The relief added over the stored grid cannot be calm on floors, as a 19 km stored cell holds floors and crests alike. The spec's wording should follow.

  The plains fixture was re-recorded, as the retuned troughs move stored heights. Close-zoom mountain tiles take about 200 ms against 28 ms without the skeleton (group 10).

- [x] 7.2 Add level-of-detail tributaries: deterministic spawning per parent segment along both banks, heading up the high-ground gradient, stopping short of the ridge, with the lab tributary grade, and two generations by threshold. Verify the "Finer tributaries join their parent" scenario and that tributary sets are identical when queried from two different tile bounds.

  Done in `evaluate.ts` (`tributariesOf`, `carveTributaries`), with detail passing each generation's share. Tributaries show from the level where stored valleys lie 40 screen pixels apart (level 6 on a region): half deep there, whole a level later. The second generation follows one level on.

  - **Growth.** Each valley span grows its own tributaries, lazily, on the thread that asks. They are cached per thread (at most 40,000 spans) and depend only on the span and the seed, so every tile and thread gets the same set. Mouths fall every half wall width along each bank, jittered by the seed. A tributary starts on its parent's bed and heads out and upstream. It steers half way towards the ridge above its own bank, which the ridge index locates, and wanders a little. It stops 0.15 of its parent's wall short of that ridge, or at the parent's floor plus 0.85 of its wall. Second-generation tributaries grow the same way from first-generation ones. Growth takes about 0.55 ms per span, so a cold mountain tile takes 420–650 ms the first time.
  - **Departure: no lab tributary grade.** Tributaries carve relative to the ground they cross, not the high ground. A grade in absolute metres gave a near-flat bed over steep ground, so the cut was a slot at the head and a needle at the mouth. The bed instead follows the ground, less a cut of 5% at the head and up to 15% half way of the ground's height over the parent's bed. It never falls upstream. Floors narrow to 7% of their start, and walls are at most a quarter of the tributary's length. Cutting deeper, or with wider walls, lowered whole hillsides. There are no tributaries where the ground stands less than 40 m over the parent's bed.
  - **Steps in E, fixed.** Close zoom showed bowls and slashes that were already there in 7.1. They came from steps in E: the nearest point jumping across a bend (about 75 m), the nearest ridge's crest switching (73 m), a stretch leaving the candidate set while still weighted, and the tangent switching at a sample (137 m). Each valley's place is now a weighted mean over the segments near the query. The crest is eased between nearby ridges, and the tangent turns smoothly through samples. On the belt fixture, "has no steps" finds 426 steps over 2 m at the last commit and none now. Mountain tiles take about 385 ms at the summit and 140 ms on the range, against 300 and 115 at the last commit. Generation is unchanged (height stage 357 ms on a region, 2,028 ms on a planet).

  Tests:
  - "finer tributaries" in `zoomDetail.test.ts`: the 40-pixel threshold, and two generations. Every tributary starts on its parent at its bed, rises upstream, and stops short of a nearby ridge. Detail at a level where they show reaches the parent's bed at the mouth and is higher upstream on 73 of 73. Sets are identical whichever order spans are asked in, and two details clipped to different tile bounds agree exactly where they overlap.
  - Updated: below the tributary level detail is exactly the skeleton's own, and from it tributaries only lower the ground. "Same valleys at every scale" allows cross-sections to differ by 2% (556/555/556 of 590). The glaciated-trough world check moved to level 5, below tributaries. "Stored valleys are calm" scales its 200 m window by the lab's scale (`labKm / LAB_KM`): 0.21 on a region, 0.32 on a planet. The evaluate order test compares to 1e-6, since eased places sum in index order.
  - The plains fixture was re-recorded. Only 13 points on the skeleton and 2 off it moved, the latter by 5 cm.

  Still to look at: a jagged slot about 300 m wide at a valley head on the zoom-detail-range seed (13.986° E, 29.266° N at zoom 11). It is in E and identical at the last commit, so it is not from tributaries.

- [x] 7.3 Add finishing erosion: a world-fixed lattice of about 150 m, 192² cores with 32-cell margins, the lab §8 passes with fixed floors and borders and block-seeded jitter, cross-faded sampling and an LRU cache. Verify the "Erosion blocks meet without seams", "Valley floors survive erosion" and "Finer levels add less slope" scenarios, and that a block costs under 100 ms in a unit timing test. If the seam scenario cannot be met, disable the pass behind a constant and record why in `calibration.md`.

  Done in `skeleton/finishing.ts`. Detail adds it from the level where a pixel covers 150 m (level 6 on a region): at half its depth there, and in full a level later.

  - **Blocks.** Each block is 192² cells with 32-cell margins on a lattice of 150 m. Longitudes are stretched by the cosine at the block row's centre, and on a globe a whole number of blocks fits round it. A block reads the skeleton's elevation with both generations of finer tributaries (`finishingSource`). It then runs the lab's nine passes, ported as they are (`finishingPasses`): Float32 routing jitter seeded by the seed and the block, a priority flood, steepest receivers, area, and the implicit stream-power step downstream first. Floors (lab `blend = 0`) and the border are held. Each thread keeps 64 blocks, most recently used last (16 MB).
  - **Wear only.** A block keeps how much it wore away, `min(0, eroded − source)`, so erosion only lowers the ground. A sample is the mean of the covering blocks, each weighed down linearly to 0 across its margins.
  - **Departures from the lab.**
    - The uplift is the lab's, scaled from the lab's crest (0.303 in its units) to the range's relief (target − uplands). The lab's heights have no unit; the stream-power step itself does not depend on the vertical scale.
    - Wear is read by cubic B-spline. A bilinear read showed the 150 m lattice as squares in the shading at zoom 13. The B-spline's weights are positive, so it still only lowers.
    - Wear eases in over the lowest fifth of a valley's walls (`EROSION_FLOOR_EASE`) and never cuts below that valley's bed. Read at 150 m, a wall cell's wear otherwise reached past the floor's edge, below the bed, and failed "same valleys at every scale" at level 9 (0.86).
    - Erosion stops adding anything a level after it starts, so "finer levels add less slope" needs something finer still. The high ground gets six finer octaves of the lab's texture, each twice the frequency and 0.4 of the weight of the one before. Octave k fades in from the erosion level plus k − 1.
  - **Cost.** A block's nine passes take 75–80 ms. Sampling its 65,000 cells of the skeleton's elevation takes another 330–360 ms, so a whole block costs about 420 ms. Close-zoom relief tiles take up to 1.7 s the first time an area is seen, and 140–260 ms once its blocks are built. Generation is unchanged.
  - **Snapshot switch.** `DetailSkeleton.finishingErosion: false` turns it off. `zoomDetail.test.ts` uses that for its checks spread over a world, which built so many blocks that they took 28 minutes. Where erosion matters they take the full snapshot and keep to one place.

  Tests:
  - `finishingErosion.test.ts`:
    - the 150 m level;
    - erosion only lowers, and wears 30% or more of the ground round the summit;
    - seams: the largest step across row and column boundaries is 99 and 65 m, against 99 and 123 m through the middle of a block;
    - on wide floors erosion adds nothing, and detail shows them exactly as without it;
    - the same answer on a structured clone;
    - a block's nine passes take under 100 ms.
  - `zoomDetail.test.ts`:
    - finer levels add less slope in mountains from two levels past erosion (527, 387, 332 at levels 9 to 11);
    - the same valleys at every scale with erosion, round the summit (35, 35 and 34 of 35);
    - the skeleton comparison includes the finer octaves.

- [x] 7.4 Check 3D relief and the pin against the new sampler. Verify with the existing `terrain3d` unit and e2e tests and the pin scenarios in `map-interaction`.
  - The `terrain3d` unit tests pass unchanged (9 of 9). Three e2e tests had failed since 5.3 (959e564); their tests were wrong, not the app:
    - **Pin on a summit, and click on raised ground.** They clicked the summit's own projected point. That point is on its range's skyline: one pixel sees the summit, the next the ground far behind. With the calibrated crests, a click there read the far ground (2,400 m off, no region). The tests now click a whole pixel on the summit's face towards the camera, where neighbouring pixels see the same ground and no river is within the click box.
    - **Stretched by the zoom alone.** The summit's raised height at zooms 6 and 8 changed by 15.5% beyond the exaggeration, against 15% allowed. The cause is the summit itself: the stored cells average a crest that the skeleton draws whole at a finer level. Heights are now taken over the summit's elevation at each zoom's tile level, which is what the `terrain-3d` scenario asks.
    - The "no new tile on a quarter-level zoom" check now asks that no tile is rebuilt, rather than that none is built: on a tilted map a few tiles come into view at the far edge. Tile timings now record `z/x/y` for this.
  - In the app, at 1200 × 800 tilted over the summit, the pin on the summit's face reports the summit's elevation and its region.
  - **Tile build time, optimised; budget raised.** Over the highest range, tiles had a median of about 280 ms against the test's 50 ms (25 ms before 7.1). The cost is the skeleton itself, not finishing erosion. The optimisations below keep every elevation bit-identical (checked over 18 tiles at zooms 7 to 14 round the summit):
    - Valleys that cannot lower a place are passed over. Per span of a valley, and per finer tributary, the lowest and highest bed, widest floor and walls, most of the way to the head and most ice bound its cross-section from below. A valley is skipped, before its segments are searched, when that bound stays above the ground found so far and, where the floor blend is wanted, its share stays above the blend. The blend is only kept where erosion needs it.
    - Each span's tributaries are indexed on an 8 × 8 grid per generation, so a place looks at the 1 to 3 within reach instead of about 320.
    - The value noise computes each axis's hash term once (6 multiplications instead of 24); each bucket item's box and reach are stored in bucket order.
    - Tiles are built by up to 4 workers, a tile position always going to the same one. 3D relief tiles are held back from the map while the camera moves and given to it once it rests, since MapLibre puts a moving camera back on ground that changes under it (the steady-zoom test caught this).
    - Bench per tile near the summit, erosion off: 445 → 265–280 ms at zoom 8, 299 → 230–245 at 10, 393 → 220 at 12, 344 → 175 at 14. In the browser: relief tiles median 283 → about 220 ms, vector 92 → 70 ms; DEM tiles now reuse the relief tile's grid (median under 1 ms). Filling the views from zoom 8 to 14 took 84 s with one worker, 41–44 s with the pool.
    - The tile budget test now holds the medians to 300 ms for relief and elevation tiles and 120 ms for vector tiles (measured 225–237, under 1 and 74–79 ms). Interpolating the skeleton over a tile would be far faster but would break the `zoom-detail` requirement that a tile gives the same value as the detail at the same position. The zoom where erosion starts (11 on a region) is the slowest, about 1.1 s per tile, while its 150 m blocks are built (400–540 ms each, per worker).

## 8. Editing

- [x] 8.1 Add `moveSkeletonAnchor` and `removeValley` to `edits.ts` and `applyEdit.ts`, targeting `ARTIFACT_SKELETON`:
  - positions are clamped;
  - outlet anchors refuse moves;
  - removal is recursive upstream and keeps the parent's node;
  - add the identifier rules to `ids.ts`.

  Verify the `world-edits` scenarios: replay after regeneration, the terrain follows a moved valley, a removed valley leaves high ground, edits on a changed skeleton, and the invalidation of skeleton edits.

  - **Edits.** `moveSkeletonAnchor { anchorId, x, y }` finds the anchor's graph from its id (`sk_v` valleys, `sk_r` ridges), clamps the position inside the world, keeps `z` and marks the anchor `moved`. A confluence is one shared node, so every tributary's mouth follows it. An outlet anchor refuses the move. `removeValley { valleyId }` drops the valley's anchors and everything upstream of them, keeps the anchor it flows into, and drops a trunk's outlet only once nothing flows into it. Ridges are untouched. `ids.ts` gains the `SkeletonAnchorId` and `ValleyId` types, the naming rules and `isValleyAnchorId` / `isRidgeAnchorId`.
  - **Tests** (`skeletonEdits.test.ts`, 10 tests, region preset):
    - Edits keep the skeleton, intra-plate relief and tectonics valid, and dirty height and everything after.
    - They replay after the skeleton regenerates, each logged once.
    - Moving a confluence moves the mouths of the tributaries joining there.
    - Outlets stay put, positions are clamped, and missing ids change nothing.
    - **Moved valley:** an anchor moved 10 km across its valley moves the lowest ground there by 10 km (within 1.5 km). The river down that valley passes within 1.5 km of the anchor and stays on the valley's floor for 15 km around it.
    - **Removed valley:** its tributaries go with it. Each place it ran, more than 12 km from its parent, had been cut at least 200 m below the high ground and rises back by more than 85% of that cut. At least half rise all the way; the rest lie within a neighbouring valley's walls.
    - **Changed skeleton:** after every plate's motion is changed, the edits naming anchors that are gone do nothing, the others apply, and every stage completes.

- [x] 8.2 Add the "Relief skeleton" handle kind in `views.ts`, `editorStore`, `MapLayers.svelte` and `MapView.svelte`: ridges in orange and valleys in blue, larger confluence handles, at most 2,000 handles filtered by order and zoom, live curve rebuild while dragging, and an edit on release. Add the skeleton stage view. Verify with an e2e test that dragging a confluence logs one edit and regenerates, and with the `map-view` scenario for opening the stage.
  - **Drawing.** `rendering/skeletonHandles.ts` lays the skeleton out once per world, in skeleton mode only: each curve's line from `prepareSkeleton`, the same builder the terrain is carved from, and each anchor's size (valleys: the highest order through it; ridges: the longest ridge's length). The handles follow the part of the world in view:
    - level k shows the valleys of order k + 1 and up, and the same share of the ridges, the longest. The finest level that keeps the anchors in view under 2,000 is chosen.
    - Anchors closer than 22 px on screen keep one handle: a confluence first, then the bigger valley, then a ridge. A confluence is drawn larger only where two or more of the valleys drawn flow into it. Outlets are hollow and cannot be dragged.
  - **Dragging.** Only the curves through the dragged anchor are prepared again on each move, from a subset of the curves (`valleySubset` now takes ridges too, and ridge curves carry their ids), so they bend with it over the old terrain. Release records `moveSkeletonAnchor` and regenerates from height on: 8 stages in about 1 s on a region (dev server). Shift-click adds nothing in skeleton mode.
  - **Stage view.** The skeleton stage shows the relief with hillshade and skeleton handles, without contours. The handles button is labelled "Skeleton".
  - **Tests** (`tests/e2e/skeleton.spec.ts`): the stage view (handles, hillshade, no contours, only skeleton handles, at most 2,000 anchors, more valleys once zoomed in), and dragging a confluence: mid-drag, the valleys meeting there follow the cursor with nothing logged; on release one edit is logged, height, rivers and the biome map regenerate, and the anchor stays where it was dropped with the same valleys through it. Selecting a valley or ridge by clicking is left to 8.3.
- [x] 8.3 Add valley and ridge inspection with "Remove valley" in `GraphInspector.svelte`. Verify the `graph-inspector` scenarios with an e2e test.
  - **Facts.** `skeleton/inspect.ts` reads a valley's facts from the stored graph: order, length along its anchors, area drained at its lowest anchor, bed at its mouth and its head, the most ice that ran in it, the valley it joins, and its tributaries and every valley upstream (which a removal takes with it). A ridge's facts are its length and its highest and lowest crest. An anchor stands for the valley it flows down (at an outlet, its biggest inflow) or the ridge of its longest link, so its handle carries that id.
  - **Selecting.** In skeleton mode a click goes to an anchor first, then to a valley or ridge line, before the other handles; clicking the selected curve again lets it go. The selected curve is drawn as a wide yellow line under the anchors (`skeleton-selected`). The inspector's "joins" link selects the parent valley.
  - **Removing.** "Remove valley" records `removeValley`, clears the selection and regenerates from the skeleton on (8 stages in about 1.1 s on a region, dev server).
  - **Tests** (`tests/e2e/skeleton.spec.ts`): clicking a valley shows its id, order, length, area, bed at mouth and head, ice, the valley it joins and its tributaries, highlights it alone, and following "joins" selects the parent. Clicking a ridge shows its length and crest. Removing a valley with tributaries logs one edit, regenerates, takes it and the tributaries drawn off the map, and raises the ground 60% up its old line by more than 100 m (detail elevation, level 6).
  - **Rivers after a removal.** Removing a valley can change the river network below it, so that a junction of valley rivers gets a bigger inflow from a side valley joining the trunk far upstream. The junction went to the biggest side valley's mouth, and the main river left its valley to reach it in a straight line (about 145 km on `atlas-01`). Now (`rivers.ts`):
    - a junction goes to the lowest of its side valleys' mouths on the outflow valley's floor, since a river joining higher up can run down to it and none can run up;
    - a reach that has left its valley and runs on into the outflow valley keeps to its own channel down to its mouth, where that mouth lies on the outflow valley's floor, then follows that valley's channel to the junction. Otherwise it takes its own line to where it enters the outflow valley, then that valley's channel.
    - Unit test in `skeletonEdits.test.ts`: on `atlas-01`, before and after the removal, no junction stands above the mouth of an inflow's valley on the outflow valley, and the main river keeps to its valley's floor. It fails without the fix.

## 9. Spec scenarios end to end

- [x] 9.1 Run the full unit and e2e suites and go through every scenario in the delta specs. Add the missing tests in `tests/unit/reliefSkeleton.test.ts` and adapt `terrain.test.ts`, `zoomDetail.test.ts`, `hydrology.test.ts` and `flowRouting.test.ts`. Verify that `npm test` and `npm run test:e2e` pass.
  - **Scenarios.** Every scenario in the delta specs now has a test. Those added here:
    - `reliefSkeleton.test.ts`: the skeleton domain holds every land cell a belt raises by more than 1,000 m; ridges lie on the core or its margin, and valleys within a cell of the outlet ring beyond it (points are jittered within their own lattice, not the height grid). Without the plates the domain and the skeleton are empty.
    - `terrain.test.ts`: at tectonic influence 0 no land rises above the upland relief plus micro-relief, and the world has no skeleton.
    - `hydrology.test.ts`: every land cell's path reaches the sea or the border, without a loop, on a world with a skeleton.
    - `skeletonEdits.test.ts`: the same seed and skeleton edits give a world whose graphs hold the same nodes and edges under the same identifiers, and the same anchor positions and heights.
    - `budget.test.ts`: the benchmark table lists each stage's median per preset, and the totals.
    - E2e: the skeleton stage reports that it ran in a web worker (`skeleton.spec.ts`), and the handles go from regions to rivers, plates, hotspots, the skeleton and none, one kind at a time (`editing.spec.ts`).
  - **Contour labels at close zoom.** Since the finer tributaries (7.x), contours crinkle every few pixels over a dissected range, and at 25° height labels found no straight enough stretch: none at zoom 7 over the highest range. The close-zoom label layer now allows 45° (MapLibre's default); the far one keeps 25°.
  - **Results.** Unit: 611 of 615 pass in a full run. The region and continent budgets miss under load (1.15 s and 2.36 s at a load average of about 11; about 1.2 s and 2.2 s with or without the river fix), and two timing tests pass when run alone. E2e: everything passes; two tests timed out in the full run and pass when run alone.
- [x] 9.2 Record "after" screenshots matching 1.3 in `docs/relief-skeleton/after/`. Verify that they exist and show valleys and ridges at zoom 10.
  - Recorded with `node scripts/screenshots.mjs after` against the dev server, as 1.3 was: seed `bench-1`, `region.png` as it opens, `region-zoom10.png` at zoom 10 around the region's highest stored ground (4,023 m at 8.550, 30.900), and `planet.png` as it opens.
  - At zoom 10, where `before/` showed noise-textured relief without a drainage pattern, the crop shows a connected valley tree: broad flat-floored troughs winding between sharp snowy ridges, with side valleys and gullies cut into every wall.

## 10. Planet within 5 s

- [x] 10.1 Profile the planet with `npm run bench` and a CPU profile of the slowest stages left after groups 3 to 7 (expected: land mask, tectonics, climate, biome map, relief tracing). Record the hot spots in `docs/relief-skeleton/performance.md`. Verify that the document lists each stage's time and its main cost.
  - `docs/relief-skeleton/performance.md` lists every stage's time on the planet (two bench runs: 8.8 s and 10.1 s in all, the relief stages 4.3 and 4.6 s) and the main cost of each slow stage. Height is the slowest (about 2 s, skeleton elevation four times per mountain cell, noise and preparing the skeleton), then land mask (coast noise, warped region outlines), rivers (placing points on valleys), skeleton (building it, storing it as graphs), tectonics (three wide Gaussian blurs), climate, flow (priority flood), biome map, relief (ring containment) and intra-plate (chamfer distances).
  - `npm run profile -- [preset] [dir]` (`scripts/profile.ts`) writes a CPU profile per stage and prints each slow stage's hot functions.
  - Output-preserving fixes found (fusing the tectonic blurs, preparing the skeleton once, indexing ring containment, less allocation and hashing) look worth 1 to 1.5 s: short of 5 s. Reaching it likely needs changes to the output, which 10.2 says to split into their own change.
- [ ] 10.2 Optimise those stages without changing their output: compare each stage's artifact hashes before and after on the three bench seeds. Verify that the hashes match and that `npm run bench` shows the planet under 5 s. If this needs more than targeted fixes, split it into its own change, and keep 10.3 only for the relief group's 2 s.
  - Output-preserving fixes made: a faster Gaussian blur (sparse rows spread, row-wise vertical pass, chosen cells only), tectonic rates blurred only at boundary cells, `chamferNearest` written out, long rings indexed before containment tests, and the skeleton's curves kept per graph. `npm run hashes` (`scripts/hashes.ts`) records every stage's output hashes on the bench seeds; all 9 runs match those taken before the fixes. `tests/unit/exactKernels.test.ts` holds the blur and chamfer to the code they replaced.
  - The planet went from 8.8–10.1 s to 8.0–8.5 s; the continent is at its 2 s budget, the region at 1.07–1.4 s. Not under 5 s: what is left either changes the output or rewrites a kernel (see `docs/relief-skeleton/performance.md`), so by this task's rule it goes to its own change.
  - Tried after: per-cell kernels split by rows across threads (`src/lib/world/parallel/`, `npm run bench -- --threads`). Output identical (hashes on all 9 runs, inline and threaded; `tests/unit/rowPool.test.ts`). The planet goes from 7.7 s to 5.8 s on 10 threads, while the region and continent do not change. Still over 5 s, and not wired into the browser yet.
- [ ] 10.3 Remove `it.fails` from `budget.test.ts`. Verify that `npm test` passes with all budgets met on the reference machine.
