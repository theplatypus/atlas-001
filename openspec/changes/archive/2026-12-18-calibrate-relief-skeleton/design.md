# Design

## Context

See proposal.md for the motivation. What the code does today, and what was measured while drafting this change:

- **Calibration so far.** `scripts/calibrate-relief.ts` renders the skeleton's elevation function `E` (`skeletonElevation` in `skeleton/evaluate.ts`) over 47 km crops centred on the eight highest stored anchors draining 1,000–4,000 km². It stretches each crop vertically, about 5×, until its relief matches the lab's, and then compares slope, flat ground and valley spacing with the lab. `docs/relief-skeleton/calibration.md` records the result. Its section "What still differs" leaves gullies to finishing erosion, finer valleys to the level-of-detail tributaries, and absolute relief uncompared.
- **Constants now** (from that calibration):

  | Constant                                    | Value                 | Where                                     |
  | ------------------------------------------- | --------------------- | ----------------------------------------- |
  | `FLOOR_EXPONENT`, `WALL_EXPONENT`           | 0.35, 0.2             | `skeleton/evaluate.ts`                    |
  | Floor half-width and wall at 2,000 km²      | 1 km, 9 km            | `skeleton/evaluate.ts`                    |
  | `HIGH_SHARE` (a), `CREST_KNEE`              | 0.4, 0.8              | `skeleton/evaluate.ts`                    |
  | `STORE_POINTS` (`A_store` in finest points) | 1                     | `skeleton/generate.ts`                    |
  | `DEPTH_SHARE` (D)                           | 0.95                  | `skeleton/relief.ts`                      |
  | Strike alignment default, `MAX_ANISOTROPY`  | 0.5, 3                | `skeleton/types.ts`, `skeleton/solver.ts` |
  | `TRIBUTARY_SPACING`, `TRIBUTARY_DEPTH`      | 0.5 of the wall, 0.15 | `skeleton/evaluate.ts`                    |

- **Finer tributaries now.** `tributariesOf(prepared, s)` grows both generations for span `s` at once and caches them, at most 40,000 spans per thread (`TRIBUTARY_CACHE`). `spawnSecond` grows the second generation from the walls of the first. The tributaries' bucket grid and the carving loop in `skeletonElevation` hard-code two generations: `b = (j * columns + i) * 2 + generation - 1`, and `for (generation = 1; generation <= 2; …)`. In `detail/detail.ts`, `tributaryLevel` is the first level at which `spacingKm`, the skeleton's finest point spacing, spans 40 pixels (`TRIBUTARY_FROM_PX`). The second generation starts one level later, and each fades in over 2 levels (`TRIBUTARY_FADE_LEVELS`).
- **Measured on `bench-1` while drafting** (Node, scripts in a scratch folder, not committed):

  | Measure                                                          | Region            | Continent         |
  | ---------------------------------------------------------------- | ----------------- | ----------------- |
  | Skeleton spacing (`spacingKm`)                                   | 4.5 km            | 9 km              |
  | Stored valley anchors                                            | 36,664            | 30,911            |
  | Zoom of the first and second tributary generations               | 10, 11            | 9, 10             |
  | Hack exponent, anchors draining 1,000–100,000 km², along anchors | 0.63              | 0.69              |
  | Valley length per km² of drained area: stored, + gen 1, + gen 2  | 0.054, 0.19, 0.34 | 0.026, 0.10, 0.17 |
  | Mean length of a gen 1 and a gen 2 tributary                     | 5.9, 1.4 km       | 9.1, 2.2 km       |
  | Mean slope of `E` at 131 m, unstretched, in the eight crops      | 19.4°             | 14.7°             |
  | Ground flatter than 5°, same crops                               | 14 %              | 20 %              |
  | Relief within 5 km of crop points (median)                       | 2,119 m           | 1,686 m           |
  | (mean − min) / (max − min) in those circles (median)             | 0.41              | 0.52              |

  The valley densities are taken over the whole area the outlets drain, margins included, so the core's density is higher. The Hack fit uses straight lines between anchors, so the lengths are short by the curves' bends. Both are first readings, which the harness replaces.

- **Budgets.**
  - Generation, from `generation-pipeline`: region 1 s, continent 2 s, planet 5 s, with the planet's relief stages 2 s. The planet fails today at about 9–10 s (`docs/relief-skeleton/performance.md`), and that is left to a later change.
  - Close-zoom tiles: `tests/e2e/terrain3d.spec.ts` checks median tile times from zoom 8 to 14 over the highest range. The budgets are 300 ms for relief and elevation tiles and 120 ms for vector tiles. Commit `b1b00a8` raised them from 50 ms, because the exact skeleton cannot be interpolated over a tile. Today's medians are about 210 ms and 70 ms.

## Goals / Non-Goals

**Goals:**

- Every target in the specs is measured on generated worlds by one script, in real units, with a band and a source.
- Constants are chosen by the measures, not by eye, and the choice is recorded.
- The number of finer tributary generations follows from a rule tied to a physical scale, the hillslope length, instead of a fixed count.
- The budgets that hold today still hold.

**Non-Goals:**

- Bundling or downloading real elevation data. Published values are enough to set bands, and a DEM comparison can come later.
- New editor parameters. Strike alignment stays the only calibration lever exposed.
- Changing the skeleton's structure: the solver, the extraction and the elevation model stay as they are, and only constants and the generation count move. If a band cannot be met that way, it is reported, not forced (see Risks).
- The planet budget, and calibrating the planet. The planet is not among the calibration worlds, because one run would take about 10 s per seed.

## Decisions

### 1. Reference values and bands

Each band is a published range for real mountains, widened where generated worlds and the measuring method cannot match real ones exactly. Task 1.2 checked each against its source and changed three bands: relief within 5 km (1,000–2,000 m, not 1,200–2,500 m), floor width (exponent 0.25–0.45 and 0.2–2.5 km at 1,000 km², not 0.3–0.5 and 0.5–2.5 km), and the valley density's upper edge, now marked as a limit of resolution rather than of nature. `docs/relief-skeleton/calibration.md` records the sources, pages and what each was measured on.

| Measure (spec scenario)           | Reference                                                                                                                                                       | Band                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Hack exponent h, L ∝ A^h          | Hack 1957, h ≈ 0.6; Rigon et al. 1996, 0.57 ± 0.03; Montgomery & Dietrich 1992, about 0.5 for large basins                                                      | 0.5–0.62                                      |
| Bifurcation ratio                 | Horton 1945; Strahler 1957: 3–5 in natural networks                                                                                                             | median 3–5, each 2–7                          |
| Half-width / outlet spacing       | Hovius 1996: 1.91–2.23 over eleven linear belts; Talling et al. 1997 for fault blocks                                                                           | 1.6–2.6                                       |
| Relief within 5 km                | Montgomery & Brandon 2002: mean local relief in a 10 km-diameter circle levels off at 1–2 km in active ranges; Ahnert 1970 for inactive ones                    | 1,000–2,000 m                                 |
| (mean − min) / (max − min)        | Strahler 1952 hypsometric integral; Pike & Wilson 1971 show the ratio equals it                                                                                 | 0.35–0.6                                      |
| Floor width ∝ A^b                 | Clubb et al. 2022: 0.3 ± 0.06; Brocard & van der Beek 2006 (Alps): 0.3–0.4; Langston & Temme 2019: 0.10–0.42; W(1,000 km²) about 0.13–2.5 km                    | b 0.25–0.45; 0.2–2.5 km at 1,000 km²          |
| Mean slope at 90 m                | Burbank et al. 1996; Montgomery 2001; Larsen & Montgomery 2012: threshold hillslopes, 25–35° in active ranges at 90 m                                           | 22–35°, ≤ 10 % above 45°, ≤ 12 % below 5°     |
| Valley density at zoom 14         | Perron et al. 2009: valley spacing 30–321 m at five sites; Roering et al. 2007: hillslopes about 50–250 m, so Dd ≈ 1 / (2 × hillslope length) reaches 2–10 km⁻¹ | 1.2–5 km⁻¹, the upper edge a resolution limit |
| Spacing at which generations stop | Twice a hillslope of about 200 m                                                                                                                                | 0.4 km                                        |

Two kinds of measure are kept apart:

- **Gated measures** are the spec scenarios. The script fails when one is out of band.
- **Reported measures** have no scenario: the lab comparison, slopes at 30 m and 1 km, Hack's coefficient, Horton's length ratio, and per-seed spread. They are printed for judgement only.

_Alternative: calibrate against DEM tiles (SRTM 90 m) of the Alps or the Southern Alps._ This would be more faithful, but it needs data the repository does not hold, and every measure here already has a published range.

### 2. The harness

- **Measuring code.** `src/lib/world/skeleton/geomorphometry.ts` holds pure functions on plain data, with no rendering:
  - `calibrationWindows(world)`;
  - `hackFit(curves)`, with lengths along the prepared polylines (`prepared.valleys.along`), so curve bends count;
  - `bifurcationRatios(curves.order)`;
  - `outletSpacing(skeleton, divide, front)`;
  - `windowRelief` and `hypsometry(sample)`;
  - `floorWidths(sample, valleys)`;
  - `valleyDensity(detail, windows, zoom)`, counting valleys along straight lines in four directions and multiplying the crossings per km by π/2, the line-intercept estimate of a line density;
  - `slopeStats(detail, windows, level, stepM)`.

  It lives in `src/` so the tests and the script import the same code. It is tree-shaken from the app.

- **The script.**
  - `scripts/calibrate.ts`, run by `npm run calibrate` through `vite-node` like `bench` and `profile`, generates the six calibration worlds.
  - It prints one Markdown table per preset: measure, value per seed, median, band, source, and in or out.
  - It exits with code 1 when a gated median is out of band.
  - It then runs the existing lab panel (`calibrate-relief.ts`, kept) as the reference section.
  - `CAL_PARAMS` still overrides skeleton parameters. Constants are changed in the code and the script rerun: exposing every constant as an override would add plumbing that outlives the tuning.
- **Outlet spacing** is measured on the straight-belt fixture (`beltInput` in `tests/unit/helpers/skeletonFixtures.ts`): an east–west Gaussian belt with a known crest line, which is the main divide. The mountain front is the edge of the skeleton domain. Generated worlds have curved, branching belts with no clean front, so the Hovius ratio is not defined on them.
- **Speed.** Each continent costs about 1.5–3 s to generate. Its density and slope measures at zooms 9–14 take a few hundred thousand detailed-elevation samples, so a full run should take a few minutes. The test subset, region `bench-1` only, measures the stored tree, relief, hypsometry and one slope square, plus the belt fixture. It must stay under 10 s.

### 3. Tuning order and levers

The constants are tuned in dependency order, one lever at a time, with the script rerun after each change:

1. **The tree** (skeleton stage output):
   - The Hack exponent is high, 0.63–0.69. Long trunks along the strike elongate the large basins, which raises h.
   - The levers are strike alignment (default and `MAX_ANISOTROPY`) and `STORE_POINTS`.
   - The constraint is "Valleys follow the grain of the range": at 0.5, more length must still lie along the belt than at 0.
   - The bifurcation ratio and outlet spacing move with the same levers.
2. **The elevation function**:
   - relief and hypsometry move with D and `a` (and `CREST_KNEE`);
   - floor widths move with `FLOOR_EXPONENT` and `FLOOR_HALF_WIDTH`.

   These settle relief-skeleton's open question on D, `a` and the width exponents.

3. **Close zoom**:
   - slopes at 90 m move with `WALL_EXPONENT` and `WALL_WIDTH`, the tributary depth (`TRIBUTARY_DEPTH`, `TRIBUTARY_HEAD_DEPTH`), the fine texture (`FINE_GAIN`) and finishing erosion;
   - valley density moves with the generation rule (decision 4) and `TRIBUTARY_SPACING`.

`A_store` keeps a hard constraint: "A region resolves alpine valleys" (median first-order spacing at most 8 km), which ruled out 2 in the first calibration, and the 60,000-anchor cap.

The lab panel is still printed. A real-world band wins over the lab when the two disagree, since the lab has no units.

### 4. Generations by level

This settles relief-skeleton's second open question. The rule is in the `zoom-detail` delta: generation g is added from the level at which the spacing of the stored valleys plus generations 1 to g − 1 spans 40 pixels, and no generation is added that would bring that spacing below 0.4 km.

- **Spacing.** The spacing is the mountain ground's area divided by valley length, where mountain ground means the skeleton share is 1 and the target is above base. It is computed once per world in `prepareSkeleton`:
  - the stored valleys' spacing from their polylines;
  - each generation's added length from a fixed sample of spans, every k-th span by index, up to 256 spans, grown to that generation.

  Both are deterministic, so every thread derives the same levels. The stored spacing replaces `spacingKm` in `tributaryLevel`. That may move the first generation by a level; task 4.3 records it.

- **Growing on demand.**
  - `tributariesOf(prepared, s, depth)` grows a span's generations up to `depth` and keeps them, adding deeper ones when asked.
  - A generation's curves depend only on the generation before, so asking for depth 2 then 4 gives the same curves as asking for 4 at once.
  - `spawnSecond` becomes `spawnNext(generation)`, using the same `TRIBUTARY_FLOOR` and `TRIBUTARY_WALL` ratios at every step.
  - The bucket index becomes `b = (j * columns + i) * G + g − 1`, with G the world's generation count.
  - The cache limit counts curves instead of spans, because a deep span holds about 4.5 times as many curves per generation.
- **Shares.** `skeletonElevation` takes a short array of per-generation shares instead of `first` and `second`. `detail.ts` fills it from each generation's start level, with the same 2-level fade.
- **As built.** Applying group 4 settled these points the plan left open:
  - _Measured lazily, a generation at a time._ `prepareSkeleton` also serves the height stage, rivers and the editor, which never need the spacings. So `generationSpacings` measures them on first use instead, up to the generation asked for. Each generation is measured on a quarter as many spans as the one before (256, 64, 16, then at least 4), since each span holds about four times as many curves. On region `bench-1` all eight take about 0.15 s per thread, against 3.7 s for 256 spans at every depth.
  - _The stored spacing is not `spacingKm`._ Measured as area over length, the stored valleys of region `bench-1` lie 9.7 km apart, not the 4.5 km of the skeleton's point spacing. So the first generation now shows one level earlier than before.
  - _Deeper generations stalled._ Growth turned down every tributary whose head stood less than 40 m above its parent's bed. From the third generation on, tributaries are a few hundred metres long (6.1, 1.4, 0.38, 0.14 km on average for generations 1 to 4), and most failed that test. So on region `bench-1` the spacing went 9.72, 2.81, 1.40, 0.90, 0.86 km and then hardly moved: it never reached the 0.4 km floor.
  - _Short tributaries rise as steeply as long ones._ A tributary now needs to rise 40 m or 100 m per km of its length, whichever is less (`TRIBUTARY_MIN_RISE`). With it, region `bench-1` reaches 0.47 km after five generations and continent `bench-1` 0.50 km after six (spacings 9.72, 2.81, 1.40, 0.85, 0.64, 0.47 km and 17.46, 4.75, 2.37, 1.60, 1.05, 0.72, 0.50 km).
  - _Deep generations grow locally._ Grown span by span, the curves a span holds grow about fourfold per generation (13, 70, 400 and 1,360 at depths 2 to 5), and growing a span costs about 1 ms at depth 2 but 57 ms at depth 5. So from the third generation on (`LOCAL_FROM`), carving grows a curve's children only when the query falls within its family's reach: the farthest its descendants down to the deepest generation carved can reach, bounded from its floor and wall widths (`familyMargin`). The curves are the same as grown span by span, through the same `spawnNext`; a unit test compares the ground both ways (`growWholeSpans`). On a 256 × 256 zoom-12 tile at depth 5, the first pass costs 0.7–0.8 s instead of 2.1 s, and a warm one 0.5 s against 0.3 s at depth 2; at zoom 14, 0.47 s cold and 0.37 s warm. The e2e tile medians stay within budget: 252.7 ms relief, 73.8 ms vector, 0.5 ms elevation (288.2, 88.5 and 1.1 ms before).
  - _Generations by level._ On region `bench-1` the generations show from levels 5, 7, 8, 9 and 9 (zooms 9, 11, 12, 13, 13), on continent `bench-1` from 4, 6, 7, 8, 8 and 9 (zooms 8, 10, 11, 12, 12, 13). The first generation moved one zoom earlier on both (from 10 and 9), because the stored valleys lie farther apart than `spacingKm`.
  - _Finer levels add less slope, once the generations are in._ Each generation's valleys are about as deep for their width as their parent's, so a level where generations start adds about as much slope as the one before, or more: on the zoom-detail test world, levels 8, 9 and 10 add 1,746, 3,048 and 3,066, then 326 and 212 once the last generation is in. The zoom-detail delta now checks that scenario from the level after the last generation's start plus one.
  - _Depth 2 is unchanged._ With the old relief rule, the refactored code grows exactly the old curves at depth 2: 2,170 curves over 300 spans of region `bench-1`, compared as sets, with every z equal to the bit. Basin shapes are recomputed from each curve's salt for the next generation, because the packed set keeps them rounded to 32 bits.
- **As tuned.** Group 5 settled the constants in the order of §3, with `npm run calibrate` and three-window probes between steps:
  - _The tree._ Strike alignment drives the belt's outlets: 32 at 0, 20 at 0.2 (ratio 1.84), 4 at 0.35 and none at 0.5, where every valley drains along strike. The default is now 0.2; the belt still runs its long valleys along strike ("Long valleys run along the belt" and the rest of `reliefSkeleton.test.ts` pass). Neither alignment nor `STORE_POINTS` brings the continent's Hack exponent down: alignment leaves it at 0.62–0.74, and storing fewer valleys raises it. It comes from resolution: a continent point drains 162 km², so a 1,000 km² basin spans six points, and a chain of a few points grows in length with its area almost one for one (h = 0.70–0.83 for 1,000–10,000 km² there, against 0.57–0.66 above). The fit now starts at 25 times the smallest stored area as well as at 1,000 km² (`HACK_POINTS`): 1,000 km² on the region, 4,000 on the continent. The spec's scenario says so. `MAX_ANISOTROPY` and `STORE_POINTS` keep 3 and 1.
  - _The elevation function._ Neither `HIGH_SHARE` nor `CREST_KNEE` moved hypsometry at first (0.26 region, 0.30 continent). A calibration window reaches 5 km from its trunk valley, so it holds the floor and the walls, and the lab's flank, `(1 − (1 − a)²)^e` with e from 0.63 (0.7 at a trunk), keeps the lower walls low: a quarter of each window lay within 6–14 % of its lowest point. Two routes raise it:
    - Narrower walls (4 km at 2,000 km², against 9) bring the high ground into the window. Tried first; it brought every band in, but it broke three existing scenarios. Neighbouring walls no longer met: the crests turned into rounded high ground, so "Stored valleys are calm" failed (ridges 9 m rough against 23 m, a ratio of 0.97). Round the highest summit the small valleys' walls left flat ground, so "Mountains have mountain slopes" failed (median 13 % against at least 20 %). Flattening the wall exponent to 0 fixed the summit but not the crests. Existing scenarios win, so this route was dropped.
    - A fuller flank, rising sooner from the floor and easing towards the crest. Lowering the flank's exponent (to 0.2, and 0.3 at a trunk) did it, but it made the foot of every wall nearly vertical: half the wall within 90 m of the floor, which "has no steps" caught at 25 m. Raising the inner power instead, `(1 − (1 − a)^6)^e` against the lab's square (`FLANK_POWER`), fills the middle of the wall and keeps the lab's exponents at the foot. The walls keep their 9 km and the lab's narrowing (`WALL_EXPONENT` 0.2), so they still meet at sharp crests. Kept. Glaciers take the power back to the square, or "Glaciated valleys are troughs" fails: at full power a trough's ground a third of the way out had risen 57 % of the way, against at most 15 %.
  - With the fuller flank, `HIGH_SHARE` at 0.65 (the lab's 0.4 leaves a fifth of the ground flatter than 5°) lifts hypsometry to 0.39 and 0.43. Floors half as wide as before (0.45 km half-width at 2,000 km²) and `DEPTH_SHARE` at 0.67 bring the flat share and relief in: 1,570 and 1,951 m. `CREST_KNEE` keeps 0.8. The fuller foot widens the floors measured across valleys more on large ones, so `FLOOR_EXPONENT` goes from 0.35 to 0.22, for a measured exponent of 0.39 and 0.41.
  - _Close zoom: the steep share was finishing erosion._ At zoom 13, 12–31 % of the ground read steeper than 45°. Tributary depth and the fine texture hardly change it; switching finishing erosion off brings it from 37.7 % to 6.7 % on continent `bench-2`. Its stream-power passes cut channels down towards their receivers with nothing holding the ground beside them, so on a 150 m lattice neighbouring cells end up hundreds of metres apart. Each pass now lets ground fail to a threshold slope of 45° towards its receiver (`FAILURE_ANGLE`, `skeleton/finishing.ts`), as real hillslopes do past their threshold: the same sources as the slope band. Erosion still only lowers the ground. At 50° the continent's steep share went back to 14 %; at 40° the region's mean slope fell under 22°.
  - _Close zoom: unchanged._ `TRIBUTARY_DEPTH`, `TRIBUTARY_HEAD_DEPTH`, `FINE_GAIN` and `TRIBUTARY_SPACING` keep their values: none moved a measure out of band once the flanks and erosion were set.
  - _Existing tests that only sampled the old widths_ now pick their samples by rule rather than by fixed numbers: floors three times the roughness stencil wide ("Stored valleys are calm"), floors searched within 150 km rather than 40 ("Valley floors survive erosion"), the quick slope check taken as the median of three windows' squares rather than one, the trunk's widths, and the count of carved samples. Two edit tests named a valley and a river by id, or chose an anchor without checking that its river reached it; they now choose by rule, and check the same invariants. The plains fixture was re-recorded, since the stored heights change on purpose.
  - _Nearest their band's edge_: continent relief, 1,951 m against 2,000, and region hypsometry, 0.39 against 0.35. They are the measures most likely to slip out with other seeds.
- _Alternative: a fixed third generation at zoom 14._ This is simpler, but it is tied to one world size, since the continent's skeleton is twice as coarse, and it has no physical stopping point.
- _Alternative: no more generations, with density from finishing erosion alone._ Erosion runs on a 150 m lattice in 47 km-equivalent blocks, and only from about zoom 10. It makes gullies, not valleys with floors and walls that join their parent at its bed. It is kept for what lies below 0.4 km.

### 5. Budgets

- **Generation.** Only constants change in the skeleton and height stages. Wider walls or more stored anchors raise the cost of `carve` in the height stage. `npm run bench` is recorded before and after:
  - `tests/unit/budget.test.ts` must still pass for the region and the continent;
  - the planet, expected to keep failing, must not slow by more than 5 %.
- **As measured.** The baseline already missed the region and continent budgets (1,323 and 2,561 ms). After the tuning they stay within run-to-run noise of it (1,321–1,429 and 2,168–2,342 ms), and the planet is 2.7 % faster. Bringing the region and the continent back under budget is deferred to the performance work planned after the larger changes, by decision of the change's owner; this change only must not make them slower.
- **Tiles.**
  - Deeper generations show only from about zoom 12, where a 512 px tile covers about 10 km and touches few spans, and each span's growth is cached.
  - The e2e tile budget test (300 / 300 / 120 ms) must still pass, and the medians are recorded before and after.
  - If a deep generation breaks the budget, growth is made cheaper first: fewer `TRIBUTARY_STEPS` for deep generations, or a coarser ground read. The 0.4 km floor is not raised silently. Raising it would change the spec, and needs a recorded reason.

## Risks / Trade-offs

- **[A band conflicts with an existing scenario]** For example, lowering the Hack exponent by weakening strike alignment may break "Long valleys run along the belt". → Existing scenarios win. The band's measure is reported as out, and the spec band is revisited with a recorded reason in `calibration.md`. Nothing is tuned against the existing tests.
- **[Recalled reference values are off]** → Task 1.2 checks every source before tuning and adjusts the bands and the spec delta first.
- **[Overfitting three seeds]** → Medians are gated, but per-seed values are printed. Task 6.2 runs two other seeds and reports any that fall out of band.
- **[The measuring method decides the number]** Valley counts depend on the 10 m depth threshold and the 4-pixel spacing, and floor width on the 5 % rule. → The method is fixed in the specs and the code. A change to it is a spec change.
- **["Finer levels add less slope"]** A deep generation fading in at level 8–10 may add more slope than the level before, against that scenario. → Each generation's depth already scales with the ground above its parent's bed (`TRIBUTARY_DEPTH`), so deeper generations cut less. If the scenario fails, deeper generations' depth share is reduced until it passes.
- **[Steeper mountains change other views]** Steeper close-zoom mountains change the 3D auto-exaggeration and the contour labels. → Before and after screenshots at zooms 10, 12 and 14 in 2D and 3D, and the e2e suite.
- **[Mountain rivers move]** Rivers follow the valleys' inner channels, and changed widths move them. → `tests/unit/skeletonRivers.test.ts` stays green.

## Migration Plan

- No document change. Worlds regenerate with the new constants, as for any relief change.
- If `STORE_POINTS` changes, valley ids change and saved `moveSkeletonAnchor` and `removeValley` edits may no longer find their targets. They then do nothing, as after any regeneration.
- Rollback is reverting the change.

## Open Questions

- Whether slopes at 30 m and 1 km should become gated scenarios once the 90 m band is met. For now they are reported only. The tasks do not depend on it.
- Whether glaciated ranges should get bands of their own, since U-shaped troughs shift the hypsometry and widen floors. The bands above are for ranges in general. Splitting them can come with more seeds.
- Whether the planet should join the calibration worlds once the performance change brings it under budget.
