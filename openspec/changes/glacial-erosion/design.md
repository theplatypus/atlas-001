# Design

## Context

See proposal.md for the motivation.

**Since stored-erosion,** `computeHeight` builds the terrain, then calls `erodeHeight` (`src/lib/world/generation/height/erosion.ts`):

- routing is fill (seeded from the coast), steepest descent with the flow stage's jitter seed, and per-cell receivers, every third of twelve steps;
- implicit stream power with `m = 0.6`;
- erodibility fading in between 200 and 700 m;
- floors at `min(h₀, 1 m)`, and the sea untouched.

Then region statistics are taken from the result. Measured height stage times: 116 ms on a region and 2.69 s on a planet.

**Lakes** (`computeWater`): a filled basin becomes a lake only if it is at least 3 cells and 8 m deep. An overflowing lake's rim is cut by the sill erosion, `40 m × √(outflow / 100)`. A basin dug by ice must therefore be deeper than that cut to keep a lake: up to about 200 to 300 m below a large glacier's lip.

**The snowline without a climate** (`detail.ts`, `warmestMonth`): `600 + 4600 · cos(lat)^1.5` metres. At the region preset's latitudes, −10° to 70°, it falls from about 5100 m to 1500 m, with about 3300 m at 45°. Today's ranges reach 5 to 6 km.

## Goals / Non-Goals

**Goals:**

- Deepened valleys and basins in ranges above the snowline only, from a few routings more, at the stored scale.
- Troughs with broad floors where glaciers ran, at close zoom.
- The same guarantees as erosion: only lowers, coast fixed, sea untouched, lowlands untouched, summits within a tenth.
- Deterministic, and identical when off or absent.

**Non-Goals:**

- A physical ice-flow model: ice thickness, sliding law or thermal regime.
- Glacier ice as an output, moraines and fjords.
- A snowline from the climate.

## Decisions

### 1. A glacial pass after the rivers', in the same kernel

`computeHeight` calls `glaciateHeight` right after `erodeHeight`, before region statistics. It goes in a new file beside erosion, and shares erosion's routing helpers, which are moved into a small shared module rather than duplicated.

**Why after:** glaciers occupy valleys the rivers made, so their flow follows an already dendritic network, and the troughs are dug into it. In the real order of events, valleys predate the ice ages too.

**Alternative considered:** one combined loop, with ice and water each step. It is more faithful, but the two cannot then be tuned and tested apart, and the cost doubles.

### 2. Ice flux from a mass balance along the routed valleys

Each glacial step:

1. Routes the current ground as erosion does: fill, receivers, flood order.
2. Gives each land cell a mass balance `b = area · clamp((h − ELA) / BALANCE_SCALE, −MELT, 1)`, where `ELA` is the snowline at its latitude. Ground above the snowline gains ice; below it, ice melts.
3. Accumulates ice downstream in reverse flood order, with `q_i = max(0, b_i + Σ q_upstream)`. Ice melts away below the snowline, and a glacier ends where its flux reaches 0.

The flux is in square metres of accumulation-weighted area. It is only a measure of how much ice passes, which is all the carving needs.

**Alternative considered:** shallow-ice flow. It is physically right, but needs ice thickness and many small explicit steps, far over budget.

### 3. Carving: floor lowering that may go below the receiver, then widening

**Floor lowering.** A glacier cell (`q > 0`) is lowered by `GLACIAL_DEPTH · glaciation / steps · √(q / q_ref)` per step, where `q_ref` is the flux of one cell's area fully above the snowline. Unlike the rivers' law, this does not depend on the slope to the receiver. Ice slides and abrades wherever it flows, so where flux peaks near the snowline it digs below its lip: an overdeepening.

- **Bound:** no cell is taken more than `MAX_OVERDEEPEN` (initially 500 m) below its receiver, so ice cannot dig a pit.
- **Lip:** the lip where a glacier ends is not carved, so its basin is closed.

**Widening.** Each cell's carved depth is spread across the valley to a half-width `w = WIDTH_CELLS · √(q / q_ref)`, capped at 3 cells. The profile keeps the full depth up to `0.6 w`, then falls off by smoothstep to 0 at `w`. Each cell takes the largest depth any glacier cell gives it. This makes the flat floor and steep sides of a U, and the trough grows wider with more ice.

**Constraints, as for erosion:**

- the lowering is applied as `h = max(floor, min(h, h − depth))`, never raising a cell;
- sea cells are never touched;
- cells below 200 m as built are never touched (a smoothstep factor from 200 to 700 m, as for the rivers).

**Calibration in apply:** `GLACIAL_DEPTH`, `BALANCE_SCALE`, `MELT`, `WIDTH_CELLS` and the step count (4 to start), against the spec scenarios: troughs, lakes, plains and summits.

**Alternatives considered:**

- _Carving only along the flow line:_ leaves a V one cell wide, the problem.
- _Diffusing the ground across glaciers:_ rounds the trough without a floor, and raises some cells.

### 3b. What apply found: the trough belongs to close zoom

The first calibration showed that stored valleys are narrower than a cell. The ground one cell across a valley stands nearly as high as two cells across: about 900 m against 950 m above the floor.

- A U measured at the stored scale would need a flat floor three cells, about 80 km, wide. Real troughs are 2 to 5 km wide.
- Likewise, a stored lake covers at least three cells, so the basins ice digs hold great piedmont lakes, not cirque tarns. They lie at 150 to 800 m: Geneva is at 372 m, Como at 198 m and Garda at 65 m.

**So:**

- the stored pass lowers floors and digs basins, and keeps its widening only as a modest side lowering;
- the trough's cross-section is drawn by close-zoom detail (decision 7);
- the stored-scale scenarios measure deepening and the count of lakes, not a U-index or lakes above 1000 m.

### 4. Snowline from latitude, in one place

The snowline formula moves to a shared helper, used by the detail model's climate fallback and by glaciation. Its constants are unchanged: 600 m and 4600 m.

**Why:** the height stage runs before the climate. A world-specific snowline would need either a cycle or a second climate pass.

### 5. The "Glaciation" parameter

- `glaciation`, from 0 to 3, default 1, with help text.
- Absent means 0 in the kernel.
- The serializer's load migration sets `glaciation: 0` when it is missing, as it does for `erosion`.

### 7. Troughs at close zoom, from the stored elevation and the snowline

The detail model already carves valleys along the stored rivers (`valleys.ts`):

- half-width `cell · (0.06 + 0.05 · order)`;
- V-shaped up to order 2;
- a flat floor of up to 45% of the half-width for bigger rivers.

**Each river segment gets a glacial weight** at construction: `g = glaciation > 0 ? smoothstep(ELA − 1500, ELA − 700, h_floor) : 0`. Here `h_floor` is the stored elevation at the segment's middle and `ELA` the latitude snowline there. Valleys whose floor is within 700 m of the snowline, or above it, are fully glacial, and those more than 1500 m below it are not.

**With weight `g`:**

- **Half-width:** grows by `1 + TROUGH_WIDENING · g`, with `TROUGH_WIDENING` at 0.8 to start, so a glaciated valley is at least half as wide again.
- **Floor share:** rises towards `TROUGH_FLOOR`, 0.6 to start.
- **Walls:** steepen. The cross-profile blends the river shape with `1 − u^4` (a U) by `g`.

Depth and the floor calm (`near`) are unchanged, and the 30% floor cap still applies. The weight is a function of stored data and the latitude only, so every tile and thread agrees.

**The detail snapshot** gains the glaciation strength (from the height step's parameters, as `lapseRate` comes from the climate's).

**Alternative considered:** deciding glacial reaches from where the stored pass actually carved. It is more exact, but needs a saved field of ice, or the pass re-run in detail, which is not tileable.

### 6. Tests

**Unit tests (terrain):**

- glaciation on against 0: only lowers, above sea, sea identical;
- 0 or absent gives the erosion-only field exactly;
- a world with its peaks capped below the snowline (`maxElevation` low) is unchanged;
- valley cells (draining ≥ 5 cells) whose floor lies above the snowline are lowered by a median of at least 200 m. The first form, 20 cells within 700 m below the snowline, found only 3 such cells on one world, and took in polar lowlands where the ice had melted on a planet;
- more lakes with glaciation than at 0, at least one of them in a basin the ice lowered, on the region seeds used by the erosion tests, and on a planet;
- no cell below 200 m changes, and the highest peak is within 10% of `maxElevation` of the unworn terrain;
- region statistics from the final field.

**Unit tests (zoomDetail):**

- across a glaciated river valley at level 4 or deeper, the valley is at least 1.5 times the river half-width, and the rise at a third of it is at most 15% of the rise at its edge;
- with glaciation 0, valleys are as today.

**Existing suites** re-run, with any test that pinned a value glaciation moves on purpose updated and named.

**Screenshots:** relief and lakes before and after, at zooms 5, 7 and 9, and in 3D, on a region and a planet.

## Risks / Trade-offs

- **[Glacial weight from the floor's height is a proxy]** A long glacier reaching far below the snowline gets no trough past 1500 m below it, and a high valley off any glacier gets one → Accepted for a view: tune the band by eye.
- **[Basins too shallow to survive the sill cut, so no lakes]** → Calibrate the overdeepening against the sill cut (Context). If lakes are still missing, the bound and the lip rule are the levers, not the water stage's rules.
- **[Lakes too many or too big: a range turned into a lake district]** → Check the count and area by eye. If needed, the bound on overdeepening and `GLACIAL_DEPTH` limit them.
- **[Widening at 26 km cells makes troughs three cells, about 80 km, wide]** → The cap is 3 cells. This is the scale the stored grid can show. Narrower troughs are the close-zoom detail's.
- **[The latitude snowline ignores climate]** → Accepted and stated in the README: a dry continental range is glaciated like a wet one.
- **[Detail noise hides the trough floors at zooms 7 to 11]** → Out of scope here: `erosion-noise` calms valley floors. Check by eye at zoom 5 to 7 that troughs read.
- **[Time]** → Budget: 300 ms added on a region and 3 s on a planet. Measure in apply. If over: fewer steps, or routing once.

## Calibration and measures (apply)

**Constants:**

| Constant          | Value  |
| ----------------- | ------ |
| `GLACIAL_DEPTH`   | 320 m  |
| `WIDTH_CELLS`     | 1.2    |
| `MAX_WIDTH_CELLS` | 3      |
| `FLOOR_SHARE`     | 0.6    |
| `BALANCE_SCALE`   | 1000 m |
| `MELT`            | 1      |
| `MAX_OVERDEEPEN`  | 500 m  |
| Steps             | 4      |

In detail: `TROUGH_WIDENING` 0.8, `TROUGH_FLOOR` 0.6, walls `1 − u⁴`, glacial band from 700 to 1500 m below the snowline.

**Scenarios on the region seeds `zoom-detail-range`, `bench`, `terrain`, and on a planet:**

| Measure                                           | Results                           | Required             |
| ------------------------------------------------- | --------------------------------- | -------------------- |
| Valley floors above the snowline, median lowering | 854, 628, 748 and 974 m           | ≥ 200 m              |
| Lakes (without → with glaciation)                 | 3 → 8, 3 → 4, 8 → 10 and 48 → 145 | more with glaciation |
| Of which in basins the ice lowered                | 6, 2, 3 and 102                   | at least 1           |
| Cells below 200 m changed                         | none                              | none                 |
| Peaks lowered (erosion and glaciation)            | 479, 652, 614 and 522 m           | ≤ 700 m              |

`GLACIAL_DEPTH` at 150 m also passed, but showed nothing by eye; at 400 m, `bench`'s peaks lost 732 m.

**Height stage time, without → with glaciation:** 82–106 → 150–263 ms on a region, and 2.37 → 4.11 s on a planet (+1.74 s). Both within budget.

**By eye:**

- At zoom 5 on a region, valleys reach further into the massifs, which read more dissected.
- At zooms 7 to 9, and on the planet's summit view, the detail noise dominates and the difference is slight.
- Troughs at close zoom are few. Stored rivers rarely reach the highest valleys: 39 of 1180 river points lie within 1500 m of the snowline on the best seed.

The visible gain at those zooms is left to `erosion-noise`, as agreed with the user.

## Migration Plan

- Worlds saved before this change load with `glaciation: 0` and regenerate as they were.
- New worlds use 1.
- Rollback: set glaciation to 0.

## Open Questions

- The calibrated constants (`GLACIAL_DEPTH`, `BALANCE_SCALE`, `MELT`, `WIDTH_CELLS`, steps) are found in apply. They change neither the specs nor the tasks.
