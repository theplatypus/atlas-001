# Design

## Context

See proposal.md for the motivation. What the code does today, and the constraints it sets:

- **Stage order.** `pipeline/registry.ts` runs skeleton → height → coastline → relief → flow → climate → water → rivers → biomes → biome map. The skeleton reads the height stage's parameters through `paramInputs`. The climate reads the height and the regions, and nothing from flow. Land is the ground above the sea for every stage after the height. So nothing upstream of the climate can see a temperature or a rainfall.
- **Skeleton erosion.** `solveStreamPower` (`skeleton/solver.ts`) runs implicit stream power (Braun & Willett, m = 0.5, n = 1) on about 120 k lattice points for 24 iterations. The power of each edge is `erodibility · TIME_STEP · √area / length`, where `area` is drained km². `bedElevations` (`skeleton/relief.ts`) turns the solver's heights into metres between the target `T` and the base. Nothing is deposited anywhere.
- **Ice.** `glaciate` (`skeleton/relief.ts`) gives each point a gain of `clamp((ground − latitudeSnowline(y)) / 1000, −1, 1) · area`, accumulates ice down the receivers, and lowers beds by `GLACIAL_DEPTH · √flux`. Close zoom (`detail/detail.ts`) uses the same latitude snowline for its glacial weights.
- **Height.** `computeHeight` samples the skeleton's `E(x, y)` (2 × 2 per cell) inside the domain and blends it into the noise terrain. It also outputs the skeleton's target, base and share (`FIELD_SKELETON_TARGET`, `_BASE`, `_SHARE`) and the volcanic islands (`FIELD_ISLANDS`). Its per-cell work runs by bands of rows (`heightSteps`), and the result is the same to the bit on any thread.
- **Flow.** `computeFlow` does a priority flood (Barnes), jittered D8 (`steepestDescent`), and accumulation replayed backwards over the flood order. The skeleton's valleys are burned in first (`burn`, `route`). Water (`computeWater`) walks the D8 `downstream` array. Rivers (`steps/rivers.ts`) extract the DAG from D8 directions and discharge.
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

- _Alternative: change only the rain formula in `climateAir`._ Temperatures (through the lapse rate) and continentality would then move with the switch, so "off is identical" could only be had with a second code path anyway. Recycling also needs a potential evaporation, which needs the seasons, which need continentality from the walk: a second walk breaks the cycle.
- _Alternative: a 2-D advection–diffusion solve._ Meridional transport is a non-goal, and the solve would cost far more than one walk.

### 3. Seasonal potential evaporation (Thornthwaite)

`climate/evaporation.ts` computes, per cell, twelve monthly temperatures `T_m = T̄ + A · cos(2π(m − m_warm)/12)`, with `A = (T_warm − T_cold)/2` and the warmest month at month 6 or 0 by hemisphere. It then sums Thornthwaite's monthly PET, corrected by the mean day length of that month at that latitude, with months at or below 0 °C giving 0. The heat index `I` is taken per cell from its own months, as Thornthwaite defines it.

It is output as `evaporation` in the moisture artifact, and water reads it instead of calling `potentialEvaporation`. "Mean temperature" keeps today's formula as the field's values, so water is unchanged.

- _Alternative: Hargreaves._ It needs the daily temperature range, which the climate does not make.
- _Alternative: Priestley–Taylor from `insolation.ts`._ It is more physical, but needs net radiation and albedo, so it is calibrated against nothing we have. Thornthwaite is known to run low in dry heat. The scenario bounds in the climate spec accept that.

### 4. Lakes feed the climate through an estimate

The climate cannot read the water stage, which reads the climate. So the climate stage now also reads `ARTIFACT_FLOW_DIRECTION` (direction and filled surface), and after its first walk it runs the water kernel's basin fill (`computeWater`, factored so the lake pass can run alone) with the first rainfall and seasonal PET. Lake cells are open water in the second walk. The water stage then computes lakes again from the final climate, which can differ slightly. The design accepts that, and task 1.6 measures it: lake area the climate assumed against lake area the water stage kept, expected within 15%.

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

- _Alternative: a new "palaeoclimate" stage._ It is cleaner in the stage list, but it changes `generation-pipeline`'s stage order and adds an artifact. The kernel needs the skeleton's own prepared grid anyway.
- _Alternative: climate on the skeleton's points._ The wind walk needs rows.

### 6. Mass balance and runoff-weighted erosion

- **Ice.** `skeleton/massBalance.ts` gives, per point at its ground height:
  - accumulation = rainfall × the share of months at or below 0 °C;
  - melt = `DDF · Σ max(0, T_m) · 30.4 days`, with `DDF` about 6 mm w.e. per °C per day.

  `glaciate` takes `gain = clamp((acc − melt) / 1000 mm, −1, 1)` in place of the snowline term. With "Latitude", the old term is kept verbatim. Check at 45° with Earth's defaults: warmest month at sea level about 20 °C, and the balance crosses 0 at about 2.8–3.2 km with 1000 mm, matching the latitude snowline's 3.3 km.

- **Erosion.** In `solveStreamPower`, `area` accumulates `pointArea · w` with `w = clamp((runoff / meanRunoff)^r, 0.1, 3)`, where `r` is "Rain-driven erosion". `grain` keeps using plain area, so strike alignment is unchanged. The factor `√area` therefore becomes `√discharge`. With `r = 0`, `w = 1` exactly, so the output is bit-identical.

### 7. Deposition: transport-limited, on the stored grid, two rounds

`height/deposition.ts` runs as a final, whole-grid pass of `heightSteps`, after the islands:

1. **Routing.** A priority flood (land only) and D8 receivers, with wander 0: deposition must not depend on the flow stage's jitter. Steps use `stepLength`. Filled basins are recorded with their spill elevations.
2. **Supply.** `s_i = deposition · DELIVERY · max(0, T_i − h_i) · area_i` over domain cells, from the target already computed. `DELIVERY` (about 0.05) stands for the share of the eroded rock that is still on land and was not exported or weathered away. It is calibrated so a planet's alluvial cover stays under about 10% of its land.
3. **Water.** `q_i` is drained area weighted by `preclimateRunoff` (bilinear) where it exists, by area alone otherwise.
4. **Capacity.** A cell carries `Q_c = K_t · q^m · S` with m = 0.5. Its graded slope for the flux it holds is `S_g = Q_s / (K_t · q^m)`.
5. **Two rounds**, each made of two sweeps:
   - upstream first, fluxes `Q_s`, less what was settled last round;
   - downstream first, heights: each cell is raised towards `h_receiver + S_g · Δx`, by no more than its incoming flux spread over its area.

   A filled basin traps all the sediment that enters it, filling its lowest cells up to at most its spill elevation, and passes on the rest.

6. **Lobes.** The flux reaching each sea outlet is spread over sea cells no deeper than 120 m, shallowest then nearest first, within 6 cells, raising each to `LOBE_TOP` (about 3 m). This happens only if it covers two cells or more; otherwise it is counted as exported. Lobe cells go to `deltaLand`.
7. **Bookkeeping.** Supplied = settled + lobes + exported, kept in Float64 and checked by the test.

Outputs are `sediment` (m) and `deltaLand` (0/1) in the height artifact. Lobes need no merging into the land: `landFromElevation` in `generation/land.ts` takes any ground above 0 m as land, and `signedLand` raises the coast field over any ground raised out of the sea, so the coastline, flow, climate, water, rivers and biomes see lobes as they see islands. `deltaLand` only records where the lobes are, as the islands field does for islands: the rivers stage starts deltas from it, and the editor shows it.

- _Alternative: ξ–q (Davy & Lague 2009) deposition._ Its deposition length does not depend on slope, so fans do not form at slope breaks without the erosion half. That needs time-stepping.
- _Alternative: SPACE (Shobe et al. 2017)._ Bedrock and sediment layers with many explicit steps: far over budget, and it needs a time axis the world does not have.
- _Alternative: deposition in the skeleton._ The skeleton covers mountains only, and basins and plains are where sediment goes.

### 8. Close zoom keeps the fill

`DetailSnapshot` gains the sediment field. In `detail.ts`, after the mountain or plains detail at a point, where the interpolated sediment `s > 0`:

- the result is `max(detail, alluvial)`, where `alluvial` is the bicubic stored elevation;
- the added octaves are damped by `1 − 0.9 · smoothstep(0, 50 m, s)`.

Inside the skeleton domain, `E'` is clamped from below by the same alluvial surface. Filled troughs and floors are therefore flat, and the skeleton's bed shows only where no sediment was stored. The finishing erosion's fixed floors are unchanged, since it only lowers.

### 9. Diffuse flow: MFD on unchannelled, unfilled, unburned land

In `flow/mfd.ts`, the flow kernel keeps D8 (`direction`) as is. After the fill, it computes accumulation in the flood's reverse order. Each cell `i` holding total `a_i`:

- splits only if it is land, `filled_i == height_i` (not raised by the fill), not burned (`burn_i = +∞`), and `a_i < channelArea / meanCellArea`;
- splitting cells send `a_i · ((1 − d) · [D8] + d · w_j)` to each strictly lower neighbour `j`, where `d` is "Diffuse flow" and `w_j ∝ (slope_j · L_j)^p` (Quinn's contour-length weights). Here `p = 1.1 + 8.9 · smoothstep(0.0005, 0.01, S_max)`: 1.1 below 0.5 m per km, effectively D8 above 10 m per km (Qin et al. 2007);
- every other cell sends `a_i` to its D8 receiver.

Strictly lower neighbours on the filled surface always left the flood earlier, so the reverse order stays topological. A one-byte-per-cell flag of which cells split is output as `flowDiffuse` in the flow-direction artifact. Water recomputes the same weights from `filled` for flagged cells, so discharge splits exactly as accumulation does. Rivers treat a flagged cell as never a river cell, so every river cell is single-direction and the DAG is unchanged in kind.

- _Alternative: D-infinity (Tarboton)._ It splits between two neighbours only, and stays almost as crisp as D8 on a 26 km grid's gentle facets.
- _Alternative: MFD everywhere, with rivers taken from the largest share._ Discharge would fall downstream along a river, and DAG validation and the river spec would need rewriting.

### 10. Parameters and their homes

| Parameter           | Stage    | New world | Saved world | Range                      |
| ------------------- | -------- | --------- | ----------- | -------------------------- |
| Conserve moisture   | climate  | on        | off         | boolean                    |
| Recycling           | climate  | 0.5       | 0.5         | 0–1 (used only when on)    |
| Evaporation model   | climate  | Seasonal  | Mean        | Seasonal, Mean temperature |
| Snowline            | skeleton | Climate   | Latitude    | Climate, Latitude          |
| Rain-driven erosion | skeleton | 1         | 0           | 0–1                        |
| Deposition          | height   | 1         | 0           | 0–3                        |
| Diffuse flow        | flow     | 1         | 0           | 0–1                        |
| Channel area (deg²) | flow     | 0.3       | 0.3         | 0.05–5 (used only when on) |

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

Group 2 adds to the planet's relief stages (skeleton, height, flow, rivers), whose own 2 s budget already fails, and so do groups 3 and 4.

## Risks / Trade-offs

- **[The region and continent budgets fail further]** Both are over their budgets already: about 1.5 s for 1 s and 2.1 to 2.3 s for 2 s on the budget seeds, accepted when the Poisson-disc sampler landed. The whole change adds more. → Each group runs the bench. A group that adds more than decision 11 allows records it and switches its process off by default for that preset's new worlds, or the user pulls the performance change forward (open question 1). The neutral settings keep saved worlds at today's cost.
- **[The conserved climate loses the calibrated look]** The rain formula changes in kind. → The existing calibration tests are the gate, and `orographicDrying` and `dryingPerDegree` are recalibrated in task 1.3. Recycling at 0.5 offsets the drier interiors that exact conservation alone gives.
- **[The preliminary climate disagrees with the final one]** A 100 km grid and target-based ground cannot resolve narrow rain shadows. → The relief-skeleton scenario bounds the ratio away from ranges. Inside ranges, only the ice balance and the erosion weight read it, both clamped.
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

1. Whether to pull the performance change ahead of groups 3 and 4 if group 1 or 2 costs the region or the continent more than decision 11 allows.
2. Settled: `calibrate-relief-skeleton` landed first. Group 2 changes what the skeleton's erosion and ice see, so task 3.5 re-checks its bands. With the Poisson-disc sampler, its three seeds sit just past two of them before this change (`docs/binary-world-format/measurements.md`), so the check uses ten seeds.
3. The order against `spherical-grid`. Deposition, MFD and the climate's row walk are written for the lat-long grid. If the spherical grid comes first, groups 1, 3 and 4 port to it and the estimates change.
4. Whether the skeleton should digest the climate parameters only when the coupling is on, to spare relief regeneration on climate edits in saved worlds.
5. The calibrated constants: `MEAN_SHARE`, `DDF`, `DELIVERY`, `K_t`, `LOBE_TOP`, and the recalibrated `orographicDrying` and `dryingPerDegree`. They are settled in the calibration tasks and do not change the specs.
6. Whether close zoom's own glacial weights (`detail.ts`, latitude snowline) should read the climate's snowline when one exists. Today they matter only for valleys outside the skeleton.
7. Whether the new fields should be artifacts of their own rather than join existing ones, so that recipes saved before this change report no difference.
