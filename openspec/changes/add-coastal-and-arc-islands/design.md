# Design

## Context

See `proposal.md` for the motivation and `specs/` for the behaviour. The current state that shapes the approach:

- **Islands already have a path.** The height kernel (`height/computeHeight.ts`) marks sea cells that a hotspot volcano raises above the sea in an `islands` array. `keepIslands` turns components under two cells back into shoals, and the height stage stores the array as `FIELD_ISLANDS`. `generation/land.ts` merges it into the land seen by the coastline, flow, climate, water, rivers, biomes, biome map and close-zoom detail. Every reader tests `>= 0.5`.
- **The sea floor is cheap.** In `heightRows`, a sea cell is one basin fBm, the shelf ramp `smoothstep(0, shelfWidth, -distance)`, the uplift's shallowing or trenching, and the hotspot relief. The expensive land relief (`landTerrain.ts`, `compute`) runs on a half-resolution grid (`halfLandRows`), only for blocks within a cell of land, and is read back bilinearly.
- **Province and relief live in `compute`.** The province comes from the province noise and the uplift. The relief is the rolling fBm blended towards ridged crests by the province. A coastal ramp (`inland`) takes it to zero at the shore.
- **Arcs exist only as uplift.** `tectonics.ts` `boundaryProfile` gives the overriding oceanic side a bump at 0.6 belt widths. The height kernel then only shallows the sea with it ("Ridges and island arcs shallow the sea without breaking it").
- **Cones exist in the intra-plate stage.** `intraplate.ts` has `Lattice.splat` (a Gaussian cone on the lon/lat grid, max-combined), `placeVolcanoes` (irregular gaps of 0.8 to 1.6 cone radii) and `CONE_RADIUS = 0.35` region spacings.
- **Shelf and units.** `shelfWidth` defaults to 5 world units (degrees). The region spacing is about the same in every world size, because the control-point count follows the area.

## Goals / Non-Goals

**Goals:**

- Islands near rugged coasts and along ocean-ocean arcs, stored and treated like the existing volcanic islands.
- Islands that look like islands: scattered peaks with sea around them, not a fringe hugging the shore or a wall along a boundary.
- Generation time within the existing budgets (`bench/benchmark.ts` `BUDGETS`).

**Non-Goals:**

- Any change to regions, the land mask, plates or the uplift field.
- Islands that exist only in close-zoom detail.
- Parameter backfill for saved worlds: they take the new defaults (see Migration).

## Decisions

### 1. Coastal islands are the peaks of the drowned relief, not the relief itself

Continuing the land relief under the sea as it is would make every cell next to the shore emerge. The shore would get a continuous fringe that the channel rule then cuts into a strip parallel to the coast. Only the **peaks** of the relief emerge instead:

- `r`, the relief at the cell as on land: rolling fBm blended towards ridged crests by the province, with the persistence the province gives it. There is no coastal ramp, terracing, micro-relief or mountains. Two differences from the land:
  - Its amplitude is left whole. On land a calm province keeps little of it (`× roughness`), which would leave `r` below 0.3 on calm coasts and below about 0.7 on the roughest, where no threshold could pick peaks out. The province still acts, through the threshold and through the persistence, which strips fine detail from calm coasts.
  - Its two coarsest octaves are left out (`DROWNED_SKIP = 2`). With them, the peaks are swells several degrees across, wider than the depth of water an island can beat. Only the strip of them next to the shore then emerges, and the islands come out as slivers along the coast. Without them, the peaks are the coast's hills, a few cells across, scattered over the band. They are still the same noise channels, so the islands continue the hills on the shore.
- `θ = 1 − mix(0.55, 1, amount) · mix(PEAK_CALM, PEAK_ROUGH, province)`, a threshold that falls as the amount and the province's roughness rise. `r` is roughly normal about 0.5, so the share above `θ` doubles about every 0.06 that `θ` falls. The amount therefore only moves `θ` over the upper part of its range, so that the number of islands grows roughly in step with it rather than by a factor of fifty from 0.5 to 1.
- `peak = max(0, (r − θ) / (1 − θ))`, from 0 to 1, and non-zero only on the highest part of the relief.
- `fade = 1 − smoothstep(band / 2, band, offshore distance)`, with `band = shelfWidth / 2`. It is whole over the inner half of the band, where the floor's own deepening decides how far out islands reach, and falls to nothing at its outer edge.
- Drowned relief added to the sea floor: `ISLAND_HEIGHT · baseRelief · peak · fade`.

The cell is a coastal island where the floor plus this rises above 0. On rough coasts the ridged crests weigh more in `r`, so islands come out longer and narrower. On calm coasts `θ` stays near 0.8 and few cells rise.

The constants were tuned with `scripts/islands.ts` on the bench seeds (images in `docs/islands/`): `PEAK_CALM = 0.25`, `PEAK_ROUGH = 0.55`, `ISLAND_HEIGHT = 3`. The starting values (`θ = 1 − amount · mix(0.25, 0.6, province)`, `ISLAND_HEIGHT = 1`, every octave, a fade from the shore) gave no coastal island at all at the default of 0.5, and slivers along the shore at 1. With the tuned values, a continent at height resolution 512 has about 500 to 800 coastal island cells at the default, and none on long calm coasts.

_Alternatives:_

- Raising the land potential in the land mask stage. Rejected: that stage runs before the plates and the province, so islands would be spread evenly along every coast.
- A separate island noise. Rejected: the islands would not match the ground of the coast they belong to.

### 2. Where the drowned relief is evaluated

- **The province** comes from the half-resolution grid. `halfLandRows` reads blocks within the island band, as well as those within a cell of land, when "Coastal islands" is above 0. It records the province there, and the value field stays 0 at sea.
- **The relief `r`** is evaluated per cell at full resolution, inside the band only. Islands two cells across need the finest octaves, which bilinear reading from half resolution would blur away.
- **An early exit skips most of the band.** `peak ≤ 1`, so a cell where `ISLAND_HEIGHT · baseRelief · fade` is below the floor's depth cannot emerge and is skipped before any relief noise is taken. Only the inner part of the band, and only where the floor is shallow, pays for the noise.

This logic lives in `landTerrain.ts` as a `drowned(x, y, province, offshore)` function next to `compute`, so it shares the noise channels and the warp.

### 3. The channel to the mainland is cut after the rows, before `keepIslands`

In `finishHeight`, any island candidate of coastal origin that is one of the eight neighbours of a mask land cell is set back below sea level, to `SHOAL_DEPTH`. `keepIslands` then runs as today and drops what is left under two cells.

_Alternative:_ dropping a whole component that touches the mask. Rejected: it would delete the largest islands, which are the ones nearest the coast. A one-cell channel matches the spec and keeps them.

The channel needs neighbours, which the row kernel cannot see. That is why the cut happens in `finishHeight`, which has the whole grid and the mask (`prepared.mask`). On a bounded world, candidates on the frame rows and columns are set back in the same pass, so no island draws the frame as coast. The height stage does not know the land mask's "Closed edges" switch, so this applies to every bounded world: where edges are open the land runs off the frame anyway, and losing islands on it changes nothing.

### 4. Arc volcanoes are placed by the tectonics stage

The tectonics stage already knows, at every cell near a boundary, the regions on each side, their crust, which plate is denser, the distance to the boundary and the smoothed closing rate. Arc placement adds this:

1. **Axis cells:** both sides are oceanic, this side is not the denser one, `converging > ARC_MIN` (from the same smoothstep of the closing rate), and the distance to the boundary is within half a cell of `0.6 · belt`. Each axis cell keeps its `converging`.
2. **Volcanoes:** the axis cells are visited in an order shuffled by `context.rng.forStep('tectonics::arcs')`. A cell is accepted when it lies farther from every accepted volcano than that volcano's gap, drawn from 2 to 3.5 cone radii. A spatial hash in degrees, wrapping round the antimeridian, makes the check O(1). The result is irregular spacing along the axis with no wall. Gaps of at least 2 radii put the saddle between two cones at no more than `e^-1` of the higher one, so the saddle stays under the sea when the cones break it. The 0.8 to 1.6 radii of hotspot tracks would merge them into a ridge.
3. **Cones:** each volcano is splatted as a cone of radius `max(0.25 · spacing, 1.5 cells)` and peak `converging · random(0.7, 1)` into `FIELD_ARC_RELIEF`, max-combined. `Lattice.splat` gains a `keep` predicate so that a cone only raises cells of its own plate and never spills over the trench onto the sinking one.

`Lattice` moves from `intraplate.ts` to a shared `generation/lattice.ts`, so both stages splat the same cones. `arc()` already lives in `plates.ts`, which both stages import. `FIELD_ARC_RELIEF` joins the tectonics artifact's contents and is stored at the uplift field's resolution.

_Alternatives:_

- **The intra-plate stage.** It has the cones, but it would have to rebuild the crust, density and boundary distance that tectonics already has. Arcs are also not intra-plate.
- **A new arcs stage.** Rejected as one more stage, one more artifact and a pipeline spec change for a field the tectonics stage can make in one more pass.
- **Gating the uplift by noise along the boundary in the height kernel.** Rejected: the spacing would follow noise rather than discrete cones, and the height kernel does not know which side sinks.

### 5. The height kernel sets arc volcanoes like hotspot volcanoes

The height input gains the arc relief, resampled bilinearly to the height grid as the hotspot relief is. In the sea branch, under the same `islandsOn` ordering as hotspots (floor capped below the sea, then the cone added), the kernel adds `arcVolcanoes · rangeShare · arc · offshore`. With the switch off, the cone is added and the cap applied after, so arcs stay seamounts.

`arcVolcanoes` defaults to 2,500 m. Over a floor of about 2 km behind an arc, after the uplift's shallowing, the larger cones emerge and the smaller ones stay seamounts. That gives a chain of islands with gaps, which the tasks check visually and tune.

### 6. The islands field stores an origin code

- **The codes:** the `islands` array holds a code instead of 1: 1 for hotspot, 2 for arc, 3 for coastal. `FIELD_ISLANDS` stores them as floats, so every existing reader (`>= 0.5`) is unchanged.
- **Choosing the code:** in the row kernel, a sea cell that rises above 0 takes the code of the largest of the three additions at that cell: hotspot, arc or drowned.
- **Reading it back:** `land.ts` gains `islandOriginAt(world, x, y)`. The graph inspector uses it, so a hotspot's island is one of hotspot origin.
- **Resampling:** nearest-neighbour resampling keeps the codes intact.

_Alternative:_ one field per origin. Rejected because it triples the stored fields and touches every reader, for a distinction only the inspector uses today.

### 7. Parameters

Height stage:

- "Coastal islands", `coastalIslands`: 0 to 1, step 0.05, default 0.5.
- "Arc volcanoes", `arcVolcanoes`: 0 to 6,000 m, step 100, default 2,500.

Each gets help text. The tectonics stage gets no new parameter: arcs follow "Belt width".

## Risks / Trade-offs

- **[A fringe of islets still hugs some coasts.]** On rough coasts with a shallow inner shelf, peaks next to the shore are common. → The channel cut and the two-cell minimum remove the worst of it. The comparison script renders rough, calm and arc coasts at two resolutions, and the tasks tune `PEAK_*` against it.
- **[Islands take rain from the coast behind them.]** Climate carries moisture along the wind, and an island raises the air like any range: it rains out, and the narrow channel behind it gives the air back only part of what it lost. Off a rugged coast with many islands upwind, the continent gets drier. On `atlas-01`, the default coastal islands take its moisture down by 3.5% and its river discharge by 10%, with 190 river edges instead of 216. This is a real rain shadow, which the hotspot islands already cast. → Left as it is. If it reads too strongly on the map, lower `ISLAND_HEIGHT`, which sets how high the islands stand, before touching the climate.
- **[Generation time.]** Relief noise in the band is the costliest addition. → Province from the half grid, full noise only inside the band, and the early exit on `ISLAND_HEIGHT · fade` versus the floor's depth. The budget test (`tests/unit/budget.test.ts`) stays green. Stage timings before and after are recorded in the tasks.
- **[Islands are resolution-dependent at the margin.]** Drowned relief is defined in world units, but the octaves the grid cannot hold are dropped, and the two-cell minimum depends on the cell size. → The spec only asks that most islands at 256 are still there at 512, and the test checks exactly that.
- **[Arcs where a region border zigzags.]** The axis comes from a chamfer distance to boundary cells. A jagged boundary gives a jagged axis. → Cones are about 0.35 region spacings across, wider than the jaggedness, and the closing rate is already smoothed along the boundary.
- **[Default worlds change.]** Every new and regenerated world gains islands. Tests that pin values from default worlds (land cell counts, coastline polygon counts, region statistics) will move. → Update the expected values deliberately, and check each one is a consequence of islands and not a regression.
- **[Collision with `physical-processes`.]** That change plans a `deltaLand` field fed through the same `land.ts` functions. → Keep island logic in `land.ts` keyed on "any of these fields". Whichever change lands second adds its field to that list.

## Migration Plan

None. Backward compatibility is not a goal for this change. A saved world takes the defaults of the new parameters (`pipeline.ts` merges `defaultParams` under the saved ones) and gets islands when it regenerates. `serializer.ts` is not changed. Rollback is reverting the change. A world saved by the new build keeps two height parameters an older build ignores.
