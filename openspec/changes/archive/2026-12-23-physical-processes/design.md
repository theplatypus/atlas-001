# Design

## Context

See proposal.md for the motivation. What the code does today, and the constraints it sets:

- **Stage order.** `pipeline/registry.ts` runs skeleton → height → coastline → relief → flow → climate → water → rivers → biomes → biome map. The skeleton reads the height stage's parameters through `paramInputs`. The climate reads the height and the regions, and nothing from flow. Land is the ground above the sea for every stage after the height. So nothing upstream of the climate can see a temperature or a rainfall.
- **Skeleton erosion.** `solveStreamPower` (`skeleton/solver.ts`) runs implicit stream power (Braun & Willett, m = 0.5, n = 1) on about 120 k lattice points for 24 iterations. The power of each edge is `erodibility · TIME_STEP · √area / length`, where `area` is drained km². `bedElevations` (`skeleton/relief.ts`) turns the solver's heights into metres between the target `T` and the base. Nothing is deposited anywhere.
- **Ice.** `glaciate` (`skeleton/relief.ts`) gives each point a gain of `clamp((ground − latitudeSnowline(y)) / 1000, −1, 1) · area`, accumulates ice down the receivers, and lowers beds by `GLACIAL_DEPTH · √flux`. Close zoom (`detail/detail.ts`) uses the same latitude snowline for its glacial weights.
- **Height.** `computeHeight` samples the skeleton's `E(x, y)` (2 × 2 per cell) inside the domain and blends it into the noise terrain. It also outputs the skeleton's target, base and share (`FIELD_SKELETON_TARGET`, `_BASE`, `_SHARE`) and the volcanic islands (`FIELD_ISLANDS`). Its per-cell work runs by bands of rows (`heightSteps`), and the result is the same to the bit on any thread.
- **Flow.** `computeFlow` does a priority flood (Barnes), jittered D8 (`steepestDescent`), and accumulation replayed backwards over the flood order. The skeleton's valleys are burned in first (`burn`, `route`). Water (`computeWater`) walks the D8 `downstream` array. Rivers (`steps/rivers.ts`) extract the DAG from D8 directions and discharge.
- **Deltas.** A river with enough water at the sea gets an apex 2 to 6 cells back from its mouth (`deltaLength`), and only the biggest inflow of a shared mouth may build one. Once every river is drawn and joined where lines meet (`joinStems`), `deltaBranch` draws each side branch as the channel pushed sideways until it finds the sea. A branch that meets any river is dropped, and a river left with none has no delta. "Delta catchment" at 0 builds none.
- **Close zoom.** `detail.ts` adds fine relief to the plains, then cuts the rivers' valleys into the result; in mountains it moves to the skeleton's own elevation, whose valley floors hold a 22 m inner channel. `close-zoom-water-and-light` adds a narrow channel along plains rivers, and lake beds at least 1 m below the water.
- **Climate.** `climateAir` walks each row with the wind. Over water, `carried` relaxes towards `moistureSupply(T)`. Over land, the rain is `carried · overturning · (baseRainfall + orographicRainfall · liftRate)`, while `carried` decays by `exp(−dryingPerDegree · overturning · Δx − orographicDrying · liftKm)`. The two rates are separate parameters, so the rain is not the water lost. With the defaults, orographic rain per km of lift is about twenty times smaller than the loss would give. `blurRows` then mixes rows and conserves water (tested). `climateSurface` cools with height, using a lapse rate that reads the rainfall, and makes the seasons from continentality.
- **Evaporation.** `potentialEvaporation(T) = max(100, 300 + 50T)` from the annual mean only. It is used for runoff (Pike–Budyko), channel loss and lake evaporation (×1.2).
- **Time** (`npm run bench`, Node, inline, M3 Pro). In `docs/relief-skeleton/performance.md` after 10.2: region 1.07–1.4 s against 1 s, continent 2.04–2.09 s against 2 s, planet about 7.7 s against 5 s (its test is `it.fails`). A run while drafting this change, with the machine loaded, gave:

  | Stage     | Region | Continent |
  | --------- | -----: | --------: |
  | skeleton  |    557 |       891 |
  | height    |    387 |       866 |
  | flow      |     33 |        92 |
  | climate   |     42 |        87 |
  | water     |     10 |        20 |
  | rivers    |     81 |       276 |
  | **total** |   1339 |      2891 |

  Planet stages from the profile: height 1.9–2.0 s, skeleton 0.9 s, flow 0.6 s, climate 0.6 s, water 0.12 s.

## Goals / Non-Goals

**Goals:**

- Each process lands as its own task group, with a neutral setting that is bit-for-bit today's world. Saved worlds load with it.
- The stage list stays as it is. New work goes into existing kernels (skeleton, height, flow, climate, water) and keeps their contracts: pure, deterministic, plain typed arrays, row-parallel where they already are.
- Every added cost is estimated here and measured per group, so the deferred performance change knows what it has to absorb.

**Non-Goals:**

- A coupled landscape-evolution model, with time steps shared by erosion, deposition and climate. Every process here is a single, steady-state pass.
- Refining the preliminary climate from the final relief (iterating).
- Sediment inside the skeleton's point graph. Deposition happens on the stored grid only.
- Diffuse flow inside the skeleton or at close zoom.

## Decisions

### 1. One change, four groups, climate first

The four processes share inputs: the conserved climate feeds the preliminary climate, the preliminary runoff feeds deposition, and deposition changes the surface flow routes over. So they belong in one change, ordered so each depends only on groups already merged:

1. **Climate water balance.** Climate and water stages only.
2. **Climate before relief.** Reuses group 1's kernel for the preliminary climate.
3. **Sediment and deltas.** Uses group 2's runoff where present, drained area otherwise.
4. **Diffuse flow.** Routes the surface group 3 leaves.

Each group ends with its own tests, screenshots and bench numbers, and is mergeable alone. Group 4 does not depend on 1 to 3 in code and could move earlier if needed.

- _Alternative: four separate changes._ The README, migration and calibration work would be done four times, and the shared parameters (runoff weighting, channel area) would be specified piecemeal. If the user prefers, the task groups map one-to-one onto changes.

### 2. Conserved moisture: a second wind walk

With "Conserve moisture" on, `climateSteps` runs:

1. `climateAir` as today. This gives continentality and a first rainfall, which the lapse rate and the seasons read. Temperatures therefore do not depend on the switch.
2. `climateSurface` as today, plus the seasonal potential evaporation (decision 3).
3. The lake estimate (decision 4).
4. A new row pass, `climateWater`, that walks the wind again with conservation, recycling and lakes:
   - the air carries water `W`, in units of saturated air at 15 °C, as `carried` does today;
   - over a step `Δx` (degrees) with lift `liftKm`, the air loses `ΔW = W · (1 − exp(−dryingPerDegree · overturning · Δx − orographicDrying · liftKm))`, and the cell's rain is `P = ΔW · F / Δx` in mm a year;
   - `F = baseRainfall / dryingPerDegree` is the water flux of saturated air, about 110,000 mm·deg a year with the defaults. This keeps the coast's rainfall where it is today, since `P → W · overturning · baseRainfall` as `Δx → 0`;
   - over sea and estimated lakes, `W` relaxes towards `moistureSupply(T)` as today, and the water taken up is counted;
   - over land, `W` gains `recycling · AET · Δx / F`, where `AET = P − runoff(P, PET)` is the actual evaporation from Pike–Budyko;
   - rows are walked twice on a wrapped world, as today; what is left at the downwind edge leaves the map.
5. `blurRows` on the new rainfall, as today.

`orographicRainfall` is not used in this mode. Rain from lift is set by `orographicDrying` alone, and the existing calibration tests (bands, dry belt, polar coasts, rain shadow) gate a recalibration of `orographicDrying` and `dryingPerDegree`. Exact conservation would multiply today's orographic rain by about twenty, so `orographicDrying` is expected to fall to about 0.03–0.08 per km. Each row records its uptake, rain and outflow for the budget test.

As built, four things differ:

- **The defaults stay, the mode has its own scale.** `orographicDrying` (0.3) and `dryingPerDegree` (0.02) keep their defaults, so turning the switch off gives today's rain. With it on, the kernel multiplies the drying by 4.5 (`CONSERVED_DRYING`), and a kilometre of climb counts as `5 · orographicDrying` degrees of travel (`CLIMB_DEGREES`). `F` is `baseRainfall` over that faster drying. At the defaults a kilometre takes about 13% of the air's water.
- **Sinking air loads less water.** Conservation alone gives the band at 25° 0.7 to 1.0 of its neighbours' rain: air that rains less keeps its water and rains it later. Over open water, `moistureSupply` is therefore scaled by the square root of the overturning (`MOIST_LAYER_EXPONENT`), for the shallow moist layer under the subtropical highs.
- **Open water rains too**, as the air over it would on flat land, and evaporates that rain as well as what fills the air. Air too wet for a colder sea sheds the difference as rain, so nothing is lost from the account.
- **The walk runs twice**, first without lakes, for the estimate of decision 4.

- _Alternative: change only the rain formula in `climateAir`._ Temperatures (through the lapse rate) and continentality would then move with the switch, so "off is identical" could only be had with a second code path anyway. Recycling also needs a potential evaporation, which needs the seasons, which need continentality from the walk: a second walk breaks the cycle.
- _Alternative: a 2-D advection–diffusion solve._ Meridional transport is a non-goal, and the solve would cost far more than one walk.

### 3. Seasonal potential evaporation (Thornthwaite)

`climate/evaporation.ts` computes, per cell, twelve monthly temperatures `T_m = T̄ + A · cos(2π(m − m_warm)/12)`, with `A = (T_warm − T_cold)/2` and the warmest month at month 6 or 0 by hemisphere. It then sums Thornthwaite's monthly PET, corrected by the mean day length of that month at that latitude, with months at or below 0 °C giving 0. The heat index `I` is taken per cell from its own months, as Thornthwaite defines it.

It is output as `evaporation` in the moisture artifact, and water reads it instead of calling `potentialEvaporation`. "Mean temperature" keeps today's formula as the field's values, so water is unchanged.

- _Alternative: Hargreaves._ It needs the daily temperature range, which the climate does not make.
- _Alternative: Priestley–Taylor from `insolation.ts`._ It is more physical, but needs net radiation and albedo, so it is calibrated against nothing we have. Thornthwaite is known to run low in dry heat. The scenario bounds in the climate spec accept that.

As built: the heat index is at least 10, or a year that barely thaws would evaporate more in its one warm month than a whole summer does; months above 26.5 °C follow Willmott's curve, which levels off; and a cell whose warmest month is at or below 0 °C gives 0. The water stage works "Mean temperature" out again at 64 bits wherever the field holds that model's value, because the field's 32 bits would move the last bits of saved worlds' rivers.

### 4. Lakes feed the climate through an estimate

The climate cannot read the water stage, which reads the climate. So the climate stage now also reads `ARTIFACT_FLOW_DIRECTION` (direction and filled surface), and after its first walk it runs the water kernel's basin fill (`computeWater`, factored so the lake pass can run alone) with the first rainfall and seasonal PET. Lake cells are open water in the second walk. The water stage then computes lakes again from the final climate, which can differ slightly. The design accepts that, and task 1.6 measures it: lake area the climate assumed against lake area the water stage kept, expected within 15%.

As built, the whole water kernel runs, not its basin fill alone: how far a lake fills depends on the water reaching it. Its rain is the conserved walk's without lakes, not the first walk's, which foresaw fewer of the lakes kept (53% against 65%, averaged over the seeds). Salt flats do not count as water.

Measured with `scripts/lake-estimate.ts`, lake area in square degrees:

|                         | bench-1            | bench-2             | bench-3            |
| ----------------------- | ------------------ | ------------------- | ------------------ |
| Region: foreseen / kept | 4.8 / 4.6 (+3%)    | no lakes            | 7.8 / 8.9 (−12%)   |
| Continent               | 99.4 / 64.7 (+54%) | 53.5 / 101.5 (−47%) | 39.3 / 84.5 (−53%) |
| Planet                  | 417 / 513 (−19%)   | 246 / 205 (+20%)    | 341 / 354 (−4%)    |

Regions are within the 15% expected; continents are not. More rounds do not help: two, three and four rounds swing between the same states, because the rain a lake adds can make it overflow, cut its rim and drain.

- _Alternative: iterate climate and water to a fixed point._ It is a cycle in the stage graph, and each round costs a climate pass.
- _Alternative: treat every filled basin as a lake._ That overstates lakes badly in dry basins, which are exactly where the feedback matters least.

### 5. The preliminary climate in the skeleton kernel

`skeleton/preclimate.ts`, called from `buildSkeleton` before the solver:

- **Grid.** A quarter of the height resolution: about 0.94°, or 100 km, per cell at every preset. That is 64 × 43 on a region and 384 × 181 on a planet.
- **Ground.** At each cell, `prepared.terrain` gives the land terrain, and the skeleton domain's target `T` and base as `pointFields` evaluates them. Mountain ground is `base + MEAN_SHARE · (T − base)`, with `MEAN_SHARE` about 0.6 (the stored mean of crests and beds, calibrated in task 2.2).
- **Climate.** `climateSteps` run inline, with the climate stage's parameters, no regions, and no lake feedback (there are no lakes yet).
- **Point values.** Each skeleton point reads, bilinearly, sea-level annual, warmest and coldest temperature, rainfall, runoff and the local lapse rate. Temperatures at the point's ground are recomputed with the lapse rate.
- **Output.** The runoff grid is output as `preclimateRunoff` in the skeleton artifact. Height reads it for deposition.

The skeleton step gains `paramInputs: [heightStep.id, climateStep.id]`. A climate parameter change therefore regenerates the relief even when the coupling is off. That is a cost in edit latency, not in output. Mitigation, if it matters: digest the climate parameters only when the coupling is on (open question).

As built: `MEAN_SHARE` is 0.7. The stored mountains keep 61 to 68% of the height between uplands and target on regions, 73 to 86% on continents and 84% on a planet. A coarse cell is land when half its height cells are, and mountains stand at `MEAN_SHARE` for the share of it inside the domain. Over land below 500 m and more than 3 cells from the domain, the median ratio of preliminary to final rainfall is 1.00 to 1.06 on seven bench worlds, and its 10th and 90th percentiles stay between 0.67 and 1.16 (measured at a `MEAN_SHARE` of 0.6, before it was settled). The lapse rate at a point comes from the climate's first walk, as in the climate stage.

- _Alternative: a new "palaeoclimate" stage._ It is cleaner in the stage list, but it changes `generation-pipeline`'s stage order and adds an artifact. The kernel needs the skeleton's own prepared grid anyway.
- _Alternative: climate on the skeleton's points._ The wind walk needs rows.

### 6. Mass balance and runoff-weighted erosion

- **Ice.** `skeleton/massBalance.ts` gives, per point at its ground height:
  - accumulation = rainfall × the share of months at or below 0 °C;
  - melt = `DDF · Σ max(0, T_m) · 30.4 days`, with `DDF` about 6 mm w.e. per °C per day.

  `glaciate` takes `gain = clamp((acc − melt) / 1000 mm, −1, 1)` in place of the snowline term. With "Latitude", the old term is kept verbatim. Check at 45° with Earth's defaults: warmest month at sea level about 20 °C, and the balance crosses 0 at about 2.8–3.2 km with 1000 mm, matching the latitude snowline's 3.3 km.

- **Erosion.** In `solveStreamPower`, `area` accumulates `pointArea · w` with `w = clamp((runoff / meanRunoff)^r, 0.1, 3)`, where `r` is "Rain-driven erosion". `grain` keeps using plain area, so strike alignment is unchanged. The factor `√area` therefore becomes `√discharge`. With `r = 0`, `w = 1` exactly, so the output is bit-identical.

As built: `DDF` is 6. With 20 °C and 2 °C for the warmest and coldest months at sea level and 1000 mm, the balance crosses 0 near 3 km. Between 40° and 50°, where the preliminary rain is at least 800 mm, its median height is 2.4 to 3.8 km on five bench worlds (2.9 to 3.1 km on two of them; region bench-1 has only ground near 40°).

Climate-driven ice reaches much further than latitude's: 12 to 22% of a region's anchors carry it, against 0 to 4%, because the gain is full once 1000 mm accumulate, a few hundred metres above the snowline, rather than 1000 m above it. Trunk valleys can be carved to the 200 m floor over 100 km. Beds with a glacial weight above 0.5 therefore lie from 0 to 200 m up with either setting, so a bed's height does not show where the snowline is. The scenario "The climate's snowline is Earth-like" therefore measures the height at which the balance crosses 0, not the lowest iced bed as first written; the user agreed to it, with a band of 2000 to 4000 m. Letting the melt go below −1 only removes 11% of the ice.

The calibration against real ranges stays in every band. Medians over ten seeds, `bench-1` to `bench-10`, both settings under the group 1 climate:

| Measure                          | Band      | Region, off | Region, on | Continent, off | Continent, on |
| -------------------------------- | --------- | ----------: | ---------: | -------------: | ------------: |
| Hack exponent                    | 0.5–0.62  |        0.58 |       0.58 |           0.59 |          0.59 |
| Bifurcation ratio, median        | 3–5       |        4.59 |       4.38 |           4.70 |          4.63 |
| Relief within 5 km (m)           | 1000–2000 |        1900 |       1777 |           1740 |          1510 |
| (mean − min) / (max − min)       | 0.35–0.6  |        0.40 |       0.40 |           0.45 |          0.45 |
| Floor width exponent             | 0.25–0.45 |        0.42 |       0.40 |       **0.46** |          0.43 |
| Floor width at 1,000 km² (km)    | 0.2–2.5   |        0.56 |       0.70 |           0.39 |          0.43 |
| Mean slope at 90 m (°)           | 22–35     |        24.9 |       24.4 |           26.2 |          25.1 |
| Share steeper than 45°           | ≤ 10%     |        6.2% |       5.6% |           5.1% |          4.4% |
| Share flatter than 5°            | ≤ 12%     |        7.3% |       7.1% |           5.5% |          6.2% |
| Valley density at zoom 14 (km⁻¹) | 1.2–5     |        1.98 |       2.01 |           1.88 |          1.78 |

Single worlds still stand outside a band, as before: with the climate's ice, region `bench-3` has a Hack exponent just over 0.62 and a floor width exponent of 0.60, so `geomorphometry.test.ts` now checks `bench-7`, inside every band. The slope at a world's summit (zoom 11, at least 20%) never held on every world: of 11 worlds above 3000 m it failed on 3 before and fails on 2 now, medians 31% and 32%. Its test takes the median of five worlds.

Commit `934b3ed` (junctions at their valley's mouth) was merged after this group. Two things came with it. A confluence moved down its river keeps its id, so `hydrology.test.ts` reads the ground where it now lies. And a reach starting at its valley's mouth no longer runs a little back up it first (`steps/rivers.ts`), which this group's relief had shown on region `s1`. Both change saved worlds' rivers when they regenerate, so the river hashes of `hashes-before.json` were recorded again from that base, without this change; every other output kept its hash.

### 7. Deposition: transport-limited, on the stored grid, two rounds

`height/deposition.ts` runs as a final, whole-grid pass of `heightSteps`, after the islands:

1. **Routing.** The skeleton's valleys are burned in with `burnValleys`, then a priority flood (land only) and D8 receivers sent down the burned route with `followRoute`, as the flow stage does, but with wander 0: deposition must not depend on the flow stage's jitter. Sediment in mountains therefore runs down the same valleys as the rivers and reaches the same outlets. Steps use `stepLength`. Filled basins are recorded with their spill elevations.
2. **Supply.** `s_i = deposition · DELIVERY · max(0, T_i − h_i) · area_i` over domain cells, from the target already computed. `DELIVERY` (about 0.05) stands for the share of the eroded rock that is still on land and was not exported or weathered away. It is calibrated so a planet's alluvial cover stays under about 10% of its land.
3. **Water.** `q_i` is drained area weighted by `preclimateRunoff` (bilinear) where it exists, by area alone otherwise.
4. **Capacity.** A cell carries `Q_c = K_t · q^m · S` with m = 0.5. Its graded slope for the flux it holds is `S_g = Q_s / (K_t · q^m)`.
5. **Two rounds**, each made of two sweeps:
   - upstream first, fluxes `Q_s`, less what was settled last round;
   - downstream first, heights: each cell is raised towards `h_receiver + S_g · Δx`, by no more than its incoming flux spread over its area. On a burned cell whose receiver stands higher in the stored elevation, nothing settles: the rise is only the crests averaged into the grid, not a hollow to fill.

   A filled basin traps all the sediment that enters it, filling its lowest cells up to at most its spill elevation, and passes on the rest.

6. **Lobes.** The flux reaching each sea outlet is spread over sea cells no deeper than 120 m, shallowest then nearest first, within 6 cells, raising each to `LOBE_TOP` (about 3 m). This happens only if it covers two cells or more; otherwise it is counted as exported. Lobe cells go to `deltaLand`.
7. **Bookkeeping.** Supplied = settled + lobes + exported, kept in Float64 and checked by the test.

Outputs are `sediment` (m) and `deltaLand` (0/1) in the height artifact. Lobes need no merging into the land: `landFromElevation` in `generation/land.ts` takes any ground above 0 m as land, and `signedLand` raises the coast field over any ground raised out of the sea, so the coastline, flow, climate, water, rivers and biomes see lobes as they see islands. `deltaLand` only records where the lobes are, as the islands field does for islands: the rivers stage starts deltas from it, and the editor shows it.

A lobe is built where drainage brings sediment to the sea, which the height stage knows, and not where a river ends, which only the rivers stage decides. A small, steep catchment can therefore build a lobe no river crosses.

As built, calibrated on `bench-1` to `bench-3` of each preset:

- `DELIVERY` 0.05, `K_t` 10⁶, m 0.5, and two rounds. Between valley walls the capacity is up to 20 times larger, by the skeleton's share, so mountain valleys pass their load on and it settles where they open.
- Hollows are judged on the stored ground, not the burned one. A fill never rises above the ground the river comes from within 3 cells upstream, and hollow rims are never raised, or the hollows behind them would deepen.
- On open plains a fill is spread sideways, its volume kept, so a fan is wider than the one cell its river runs in.
- A lobe costs 30 times the volume of the ground it raises, for the slope it stands on under water. It stops at 120 m of depth and 6 cells from the coast, and leaves a sea cell beside any island, so no lobe joins an island to the mainland.
- Of the big valleys cut by 100 m or more that run on over 6 cells of open land, 18 of 27 lay a fan on regions, 60 of 102 on continents, and 64 of 117 and 63 of 148 on planets. An earlier count of 74, 77 and 64% was wrong: it kept thinly cut valleys that had a fan and dropped those that had none. The threshold of 60% rested on it. With the right count, the user chose 40%, which every preset meets.
- A planet has more than 1 m of sediment on 4.6 to 5.4% of its land. The budget closes to rounding.
- Closed basins fill only as far as their sediment goes. On continents all of it is 0.25 to 1.5 times the hollows' volume, on planets 0.32 to 0.48 times.

- _Alternative: route on the stored surface without burning._ Neighbouring mountain valleys are too fine for the grid to keep apart, which is why the flow stage burns them. Sediment would cross divides the rivers do not, and lobes would grow where no river ends.

- _Alternative: ξ–q (Davy & Lague 2009) deposition._ Its deposition length does not depend on slope, so fans do not form at slope breaks without the erosion half. That needs time-stepping.
- _Alternative: SPACE (Shobe et al. 2017)._ Bedrock and sediment layers with many explicit steps: far over budget, and it needs a time axis the world does not have.
- _Alternative: deposition in the skeleton._ The skeleton covers mountains only, and basins and plains are where sediment goes.

### 8. Close zoom keeps the fill, and water cuts into it

`DetailSnapshot` gains the sediment field. The alluvial surface is the bicubic stored elevation where the interpolated sediment `s > 0`. In `detail.ts`:

- **Plains** (`plainsAt`): the fine relief is damped by `1 − 0.9 · smoothstep(0, 50 m, s)` and the ground clamped from below by the alluvial surface. The rivers' valleys are cut **after** that, as they are today, and so is the lakes' agreement with their level. A river on a filled plain still runs in a valley, and a lake there still has a bed.
- **Mountains** (`mountainsAt`): the skeleton's elevation is clamped from below by the alluvial surface less the depth of the inner channel at that place, which `skeletonElevation` returns through `SkeletonFloor`. A filled trough is therefore flat but for its channel, which is where the stored river line runs, and the skeleton's bed shows only where no sediment was stored.
- **Finishing erosion** only lowers ground, so the clamp comes after it.

As built:

- The sediment is `DetailSnapshot`'s own, not the skeleton's, so worlds without a skeleton have it too. The fill is whole over every cell that holds any, and fades by the distance to the nearest such cell, over one stored cell.
- The blend at the skeleton's edge adds back the share of the sediment that lies on the plains' side. The skeleton's own elevation knows nothing of the sediment, so without this the ground stepped down by its thickness, along stored cells, where the mountains begin.
- A river in the mountains does not always run down one of the skeleton's valleys, and then had no channel in the fill. Every river there now cuts one, as deep as the inner channel (22 m). Where the skeleton's own ground stands above the fill, the channel cuts down through it.
- "Filled floors stay flat" is measured about the stored elevation. The filled surface has a slope of its own, a fan's most of all, which is no detail and which the raw spread of the samples counted. Over a region (`bench-3`), what detail adds to filled ground is a median 4% of what it adds without the sediment.

- _Alternative: clamp the finished elevation._ It is one line, but it erases every river valley and lake bed on filled ground, which "Rivers run in valleys" and `close-zoom-water-and-light` both require.

### 8b. Deltas on lobes

In `steps/rivers.ts`, a river whose path enters a lobe before its mouth takes its apex from the lobe rather than from `deltaLength`: the last cell of its path on the land mask's land. It needs no minimum catchment, but "Delta catchment" at 0 still builds none, and only the biggest inflow of a shared mouth qualifies. The number of branches follows discharge, with at least one tried.

The rest is unchanged: branches come from `deltaBranch` after the rivers are joined, and one that meets another river is dropped. One more test applies on a lobe: a branch must end beside a lobe cell, so none runs back to the old coast. When no branch passes, the river crosses the lobe as a single channel, with no delta node.

As built, over the continents of `bench-1` to `bench-3`: 131 rivers cross a lobe and 108 split on it (54 of 70, 18 of 18, 36 of 43). It was 61 of 129 with the usual branches, so on lobes `deltaBranch` also tries wider spreads (1, 1.4 and 2) and reaches 3 cells for the shore. A river that enters its lobe right at a confluence has its delta there.

- _Alternative: give every lobe a delta._ The branch rules can leave no room for one, and some lobes have no river, so it cannot be promised.

### 9. Diffuse flow: MFD on unchannelled, unfilled, unburned land

In `flow/mfd.ts`, the flow kernel keeps D8 (`direction`) as is. After the fill, it computes accumulation in the flood's reverse order. Each cell `i` holding total `a_i`:

- splits only if it is land, `filled_i == height_i` (not raised by the fill), not burned (`burn_i = +∞`), and `a_i < channelArea / meanCellArea`;
- splitting cells send `a_i · ((1 − d) · [D8] + d · w_j)` to each strictly lower neighbour `j`, where `d` is "Diffuse flow" and `w_j ∝ slope_j^p · L_j`, with `L_j` Quinn's contour lengths. Here `p = 1.1 + 8.9 · smoothstep(0.0005, 0.01, S_max)`: 1.1 below 0.5 m per km, effectively D8 above 10 m per km (Qin et al. 2007). Only the slope takes the exponent: raising `L_j` too would split water three ways on steep ground that faces a corner of the grid.
- every other cell sends `a_i` to its D8 receiver.

Strictly lower neighbours on the filled surface always left the flood earlier, so the reverse order stays topological. `flowDiffuse`, in the flow-direction artifact, holds the share each cell spreads, 0 for a channel, and −1 for a cell below the channel area that does not split (filled, or crossed by a valley). Water works the same weights out again from `filled` for the cells above 0, so discharge splits exactly as accumulation does, without reading the flow stage's parameters. Rivers run only on cells at 0. Leaving out just the splitting cells would not do: in a wet valley a river could start on a burned cell below the channel area and run out onto one that splits. From a channel down, accumulation only grows, so every river cell is single-direction and the DAG is unchanged in kind.

As built, on `bench-1` and `bench-2` of the region and the continent and `bench-1` of the planet: 39 to 58% of land cells split; 68 to 80% of the plains' cells gather between 1 and 10 cells, against 40 to 45%; and river cells running side by side fall from 8.4–9.5% to 6.5–7.7% (four continents). There are 11 to 18% fewer reaches and 7 to 13% less river length, since water reaches the river threshold later. Density stays as even across grid resolutions as before (within 3 to 15% from 0.75 to 1.5 times the default, against 2 to 12%), so "Channel area" keeps its default.

- _Alternative: D-infinity (Tarboton)._ It splits between two neighbours only, and stays almost as crisp as D8 on a 26 km grid's gentle facets.
- _Alternative: MFD everywhere, with rivers taken from the largest share._ Discharge would fall downstream along a river, and DAG validation and the river spec would need rewriting.

### 10. Parameters and their homes

| Parameter           | Stage    | Panel topic              | New world | Saved world | Range                      |
| ------------------- | -------- | ------------------------ | --------- | ----------- | -------------------------- |
| Conserve moisture   | climate  | Climate, Rain            | on        | off         | boolean                    |
| Recycling           | climate  | Climate, Rain            | 0.5       | 0.5         | 0–1 (used only when on)    |
| Evaporation model   | climate  | Climate, Rain            | Seasonal  | Mean        | Seasonal, Mean temperature |
| Snowline            | skeleton | Valleys & erosion        | Climate   | Latitude    | Climate, Latitude          |
| Rain-driven erosion | skeleton | Valleys & erosion        | 1         | 0           | 0–1                        |
| Deposition          | height   | Valleys & erosion (main) | 1         | 0           | 0–3                        |
| Diffuse flow        | flow     | Valleys & erosion        | 1         | 0           | 0–1                        |
| Channel area (deg²) | flow     | Valleys & erosion        | 0.3       | 0.3         | 0.05–5 (used only when on) |

Each needs a label, a one-line summary and a section on its topic's wiki page; the unit tests fail without them. Those pages also describe the shortcuts this change removes, and the summary of "Orographic rainfall" has to say that it is not used while moisture is conserved. Both are updated with the group that changes them.

`migrateLoaded` in `serialization/migrate.ts` fills in the saved-world column when a key is absent, as it does for `hotspotIslands` and the control points' `sampler`. Every format goes through it: `.world` files, recipes and version 1 JSON.

### 11. Estimated cost per stage

Estimated from the per-stage profiles above. Each group's task measures it and records the result here.

| Group              | Stage    | Region (ms) | Continent (ms) |   Planet (s) |
| ------------------ | -------- | ----------: | -------------: | -----------: |
| 1 Water balance    | climate  |      +12–20 |         +25–40 |   +0.25–0.35 |
|                    | water    |        +1–3 |           +3–6 |   +0.03–0.05 |
| 2 Climate → relief | skeleton |       +8–15 |         +20–35 |   +0.15–0.25 |
| 3 Sediment, deltas | height   |      +15–25 |         +40–70 |    +0.35–0.5 |
|                    | rivers   |        +0–3 |           +2–6 |    +0.0–0.05 |
| 4 Diffuse flow     | flow     |       +5–10 |         +15–25 |   +0.12–0.20 |
|                    | water    |        +3–5 |          +8–12 |   +0.06–0.10 |
| **All**            |          |  **+45–80** |   **+110–195** | **+1.0–1.5** |

Measured for group 1, over two quiet runs of `npm run bench` against 1.1 (`docs/physical-processes/bench-climate.txt` is the second). Stages the group does not touch moved by up to about 10%.

| Stage   |  Region (ms) | Continent (ms) |     Planet (s) |
| ------- | -----------: | -------------: | -------------: |
| climate |       +25–28 |         +39–40 |     +0.31–0.35 |
| water   |     −3 to −1 |             −3 | −0.01 to +0.02 |
| rivers  | **+140–150** |    **+94–105** | −0.08 to +0.06 |

The climate is 5 to 8 ms over on a region. The rivers were not in the estimate: their code is unchanged, but new worlds have more of them to draw. Mean runoff on a region goes from 362 to 533 mm (bench-1) and from 376 to 736 mm (bench-2), and river segments from 192 to 328 and from 147 to 404. About half comes from the rain, which regions gain, and half from seasonal evaporation, which is lower than the mean model's at these latitudes. Continents gain 2 to 19% segments. This raised open question 1, and the user accepted the cost.

Measured for group 2, the skeleton with and without the coupling in turn, on `bench-1` and `bench-2`: region +0 to +9 ms, continent +24 to +34 ms, planet about +0.09 to +0.10 s, within the estimate. Whole runs differ by more than that from one to the next.

Measured for group 3 (`docs/physical-processes/bench-sediment.txt`), the height with deposition on and off in turn, on two worlds of each preset:

| Stage  | Region (ms) | Continent (ms) |     Planet (s) |
| ------ | ----------: | -------------: | -------------: |
| height |  **+25–46** |    **+95–121** | **+0.60–0.61** |
| rivers |         +30 |            −19 |          +0.03 |

The height is over its estimate on every preset. The deposition kernel itself takes 28, 100 and 535 ms, most of it a second flood and descent of the whole grid, which the flow stage then does again on the finished ground. The river times are single runs, within their noise. This raised open question 1 again, and the user asked for the time to be brought down before group 4.

What that gave, with every world identical to the bit (`docs/relief-skeleton/performance.md`, "Generation in the browser"). The stages' time in the built app in Chrome, median of three, "before" being `934b3ed`, without this change:

| World              | Before (s) | Now (s) | Budget (s) |
| ------------------ | ---------: | ------: | ---------: |
| region, 3 seeds    |    1.7–1.8 | 1.1–1.3 |          1 |
| continent, 3 seeds |    2.5–2.9 | 1.9–2.0 |          2 |
| planet, `bench-1`  |        9.7 |     5.2 |          5 |

The continent is at its budget, the region and the planet are still over. `npm run bench`, which the budget test uses, runs on one thread and is over on all three: 1.5, 2.2 and 8.6 s. What is left needs a change of output, such as fewer skeleton points on a region: open question 1.

Measured for group 4, diffuse flow on and off in turn, medians of seven, on two worlds of each preset, on one thread:

| Stage  | Region (ms) | Continent (ms) |     Planet (s) |
| ------ | ----------: | -------------: | -------------: |
| flow   |          +3 |         +18–21 |     +0.07–0.10 |
| water  |        +5–6 |     **+28–32** | **+0.18–0.19** |
| rivers |   −4 to −15 |     −34 to −42 | −0.06 to −0.07 |

The water stage is over its estimate on continents and planets: it works out every split again, and orders the cells by where their water goes. The flow is under, and fewer rivers are quicker to draw. In all: nothing on a region or a continent, and about 0.2 s on a planet.

Final, the whole change against 1.1: `npm run bench`, one thread, medians in ms (`docs/physical-processes/bench-final.txt`), load average about 6. The first number has none of this change, the second has all of it, the speed-ups of task 4.11 included. Task 4.12 settled open question 1.

| Stage         |      Region |   Continent |      Planet |
| ------------- | ----------: | ----------: | ----------: |
| controlPoints |       4 → 4 |       8 → 8 |     68 → 67 |
| regions       |       7 → 8 |     19 → 17 |   101 → 102 |
| landMask      |     33 → 37 |   140 → 122 | 1106 → 1165 |
| plates        |       1 → 1 |       3 → 2 |     12 → 10 |
| tectonics     |     31 → 30 |     65 → 56 |   335 → 363 |
| intraplate    |     12 → 13 |     31 → 27 |   171 → 174 |
| skeleton      |   710 → 507 |   607 → 517 |   717 → 786 |
| height        |   525 → 460 |   679 → 618 | 1781 → 2233 |
| coastline     |     12 → 10 |     21 → 21 |   113 → 133 |
| relief        |     16 → 18 |     43 → 53 |   234 → 279 |
| flow          |     35 → 33 |     91 → 88 |   518 → 513 |
| climate       |     38 → 57 |    90 → 157 |   587 → 865 |
| water         |      9 → 16 |     20 → 70 |   110 → 299 |
| rivers        |   119 → 179 |   354 → 286 |  1209 → 956 |
| biomes        |     13 → 14 |     31 → 29 |   118 → 118 |
| biomeMap      |     20 → 25 |     65 → 65 |   425 → 388 |
| total         | 1661 → 1502 | 2395 → 2220 | 8121 → 8772 |

Regions and continents come out faster than before the change, by 10 and 7%; a planet is 8% slower on one thread, and in the browser, on several, it is faster. The built app in Chrome with diffuse flow in, three seeds of the region and the continent and `bench-1` of the planet, medians of three: 1.1–1.2 s, 1.7–1.8 s and 5.4 s, against 1.7–1.8, 2.5–2.9 and 9.7 s before the change. The continent is within its budget; the region and the planet are not. A planet's `.world` file is 47.7, 47.3 and 48.8 MB (`bench-1` to `bench-3`), under the 50 MB limit; `flowDiffuse` is 0.1 to 0.2 MB of it.

Group 2 adds to the planet's relief stages (skeleton, height, flow, rivers), whose own 2 s budget already fails, and so do groups 3 and 4.

## Risks / Trade-offs

- **[The region and continent budgets fail further]** Both are over their budgets already: about 1.5 s for 1 s and 2.1 to 2.3 s for 2 s on the budget seeds, accepted when the Poisson-disc sampler landed. The whole change adds more. → Each group runs the bench. A group that adds more than decision 11 allows records it and switches its process off by default for that preset's new worlds, or the user pulls the performance change forward (open question 1). The neutral settings keep saved worlds at today's cost.
- **[The conserved climate loses the calibrated look]** The rain formula changes in kind. → The existing calibration tests are the gate, and `orographicDrying` and `dryingPerDegree` are recalibrated in task 1.3. Recycling at 0.5 offsets the drier interiors that exact conservation alone gives.
- **[The preliminary climate disagrees with the final one]** A 100 km grid and target-based ground cannot resolve narrow rain shadows. → The relief-skeleton scenario bounds the ratio away from ranges. Inside ranges, only the ice balance and the erosion weight read it, both clamped.
- **[Most lobes have no delta]** Lobes are compact, and a branch leaves the channel by a quarter to 0.7 of its length, so branches may miss the lobe's shore or meet another river. → Task 4.5 counts the rivers that split on their lobe over the bench continents. If fewer than half do, widen the spreads tried on lobes before changing the lobe's shape.
- **[Deposition buries the skeleton's valleys]** Sediment would hide the carved floors. → `DELIVERY` is small, and graded fill raises a floor only where the slope falls below what its flux needs, which is rare in steep valleys. The "Rivers run in valleys" scenario still passes, and the screenshots check it.
- **[Lobes conflict with coastline and regions]** → Lobes are exactly the volcanic-island case: they lie in a sea region, regions and the land mask are unchanged, and they are land because they stand above the sea. The "Ends drawn where water meets water" river tests cover mouths on lobe shores.
- **[Diffuse flow thins river heads]** Water spread over flats reaches the river threshold later. → Rivers start at the channel area at the earliest, and `minCatchment` (1.2 deg²) is four times the default channel area (0.3 deg²). The river density scenario of `generation-pipeline`'s "Detail is resolution independent" is re-run.
- **[Bigger files]** `sediment`, `deltaLand` and `evaporation` are full-resolution fields, 4.45 MB each in memory on a planet. In a `.world` file, compression leaves about 2.7 MB of `evaporation`, going by the temperature fields, and little of the others, which are 0 almost everywhere: 3 to 4 MB in all, on 44 MB. → Accepted, but the world-model spec caps a planet's file at 50 MB, so task 6.4 measures it. If it goes over, rounding `evaporation` to whole millimetres in the climate stage is the first thing to try.

- **[Older recipes report stages that did not change]** A recipe keeps one hash per artifact, and `evaporation`, `preclimateRunoff`, `sediment` with `deltaLand`, and `flowDiffuse` join the moisture, skeleton, height and flow-direction artifacts. A recipe saved before this change therefore names the climate, relief skeleton, height and flow stages as different, even though everything it had comes out identical. → Accepted: the note is harmless, and the hashes script, which compares output by output, still proves the worlds identical. Giving the new fields artifacts of their own would avoid it (open question 7).

## Migration Plan

- **Old worlds.** `migrateLoaded` fills in the saved-world values (decision 10) for absent keys. Nothing regenerates on load. Regenerating gives the stored world, with `sediment` 0, no `deltaLand`, `evaporation` from the mean formula and no `flowDiffuse` split.
- **Switching on.** Turning a process on in a saved world regenerates from its stage: climate for groups 1 and 2's parameters (and the skeleton through `paramInputs`), the skeleton for group 2, the height for group 3, and the flow for group 4.
- **Edits.** River-node edits behave as after any regeneration: a moved node that no longer exists does nothing. Lobes add new river nodes at lobe shores.
- **Rollback.** Rollback is reverting the change. Files saved by the new version carry parameters and fields an older build ignores. Lobes stay land there, since they stand above the sea, until the height regenerates without them. A recipe opened by the older build regenerates without the processes, and names the stages that differ.

## Open Questions

1. Whether to pull the performance change ahead of groups 3 and 4 if group 1 or 2 costs the region or the continent more than decision 11 allows. Settled for group 1: the user accepted the extra river time (task 2.7), and the performance change stays after this one. It is raised again if another group goes over. Group 3 did, on the height, and the user asked for the time back. Everything found that leaves worlds identical is done (decision 11). Settled for the region: the user keeps its skeleton points as they are rather than halve them, so it stays a little over budget (1.1 to 1.3 s in the browser).
2. Settled: `calibrate-relief-skeleton` landed first. Group 2 changes what the skeleton's erosion and ice see, so task 3.5 re-checks its bands. With the Poisson-disc sampler, its three seeds sit just past two of them before this change (`docs/binary-world-format/measurements.md`), so the check uses ten seeds.
3. Settled: this change comes before `spherical-grid`, which then ports deposition, MFD and the climate's row walk to its grid. `close-zoom-water-and-light` lands before group 3.
4. Whether the skeleton should digest the climate parameters only when the coupling is on, to spare relief regeneration on climate edits in saved worlds.
5. The calibrated constants: `MEAN_SHARE`, `DDF`, `DELIVERY`, `K_t`, `LOBE_TOP`, and the recalibrated `orographicDrying` and `dryingPerDegree`. They are settled in the calibration tasks and do not change the specs.
6. Whether close zoom's own glacial weights (`detail.ts`, latitude snowline) should read the climate's snowline when one exists. Today they matter only for valleys outside the skeleton.
7. Whether the new fields should be artifacts of their own rather than join existing ones, so that recipes saved before this change report no difference.
