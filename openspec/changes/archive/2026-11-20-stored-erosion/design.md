# Design

## Context

See proposal.md for the motivation.

**How elevation is made today** (`computeHeight` in `src/lib/world/generation/height/computeHeight.ts`): one pass over the grid builds, per cell:

- the base relief from noise;
- micro-relief on plains;
- mountains from the tectonic uplift field;
- the sea floor.

The same pass accumulates region statistics, attributing each cell to its nearest site. It runs in the height worker, or inline in tests, behind a plain-data boundary.

**How water is routed** (`computeFlow` in `src/lib/world/generation/flow/computeFlow.ts`), in the flow stage:

- a priority-flood fill, with an epsilon gradient, from the ocean and optionally the world border;
- D8 steepest descent per unit distance on the filled surface, with deterministic per-cell jitter ("wander");
- accumulation of upstream cell counts, replaying the flood order backwards.

Its defaults are `fillEpsilon` 0.01, `drainAtBorder` true and `wander` 1.

**Grids:**

| World  | Grid       | Cells             | Cell size            |
| ------ | ---------- | ----------------- | -------------------- |
| Region | 256 × 171  | about 44,000      | 0.234° (about 26 km) |
| Planet | 1536 × 726 | about 1.1 million | 0.234° (about 26 km) |

Cell width shrinks with latitude, and columns wrap on a planet.

**What is saved:** every stored field is saved in the document, the height field among them.

## Goals / Non-Goals

**Goals:**

- Valleys cut by drained water into the stored field, branching into ranges, with rivers at their floors.
- Erosion that only lowers land, never moves the coast, and leaves plains and summits nearly as they are.
- Erosion 0, or absent, reproduces today's field exactly.
- The same physical erosion at any resolution: rates in metres and square metres, not cells.
- Deterministic: the same field in the worker and inline.

**Non-Goals:**

- Sediment deposition, hillslope diffusion, and erosion driven by climate rainfall.
- Uplift during erosion (landscape evolution to a steady state).
- Any change to the flow stage's outputs or parameters.

## Decisions

### 1. Erosion runs inside the height kernel, after the terrain is built

`computeHeight` builds the uneroded field as today, then erodes it in place, and only then computes region statistics. That second pass over the grid takes its site attribution from the first pass, kept in an array of site indices.

**Why:** the eroded field is the only one anyone needs, so it can replace `FIELD_HEIGHT` without a second saved field (proposal, "Nothing new is saved"). It also runs in the height worker, off the main thread, and the pipeline's stages and artifacts stay as they are.

**Alternative considered:** a separate erosion stage between height and flow. It would show in the pipeline panel with its own parameters, but would need the uneroded field as its own saved artifact, doubling the elevation the document holds.

### 2. Stream power, solved implicitly (Braun and Willett, 2013)

Each land cell is lowered by `dh/dt = −K · A^m · S^n`, with `m = 0.6` and `n = 1`:

- `A` is the area drained through the cell, in square metres;
- `S` is the slope towards the cell its water goes to.

With `n = 1`, one implicit step has an exact solution per cell, provided its receiver `r` is updated first:

```
F   = K · Δt · A_i^m / L_ir
h_i = (h_i + F · h_r) / (1 + F)
```

where `L_ir` is the distance to the receiver in metres. This is unconditionally stable, so a few large steps do the work of many small ones.

Lowering only applies where the cell stands above its receiver: in a filled depression, a lake floor stays as it is.

**Exponent, tuned in apply.** `m = 0.6` rather than the textbook 0.5. At 0.5 no erodibility both cut valleys three times deeper than divides and laid 80% of a planet's rivers in valleys. 0.6 does both, with margin: a ratio of 4.4 to 6 and 86 to 94% of rivers.

**Lowlands are not cut.** Erodibility fades in between 200 and 700 m of the ground as built (smoothstep). Without it, the largest rivers, which drain thousands of cells, cut their whole course down towards sea level, lowering coastal plains by up to 180 m. On real lowlands, rivers lay down what they carry rather than cut, and deposition is out of scope, so lowlands are left as they are. Cells that started high keep their erodibility as they are cut down.

**Why:** it is the standard way to carve drainage networks into a height field, it is O(cells) per step, and it needs exactly what the flow kernel already computes: a receiver per cell and an order in which receivers come first.

**Alternatives considered:**

- _Particle (droplet) erosion:_ organic at fine scale, but it needs millions of droplets for a planet. It is also hard to make deterministic and independent of resolution, and its valleys are only as wide as a droplet's brush.
- _Explicit stream power:_ needs tiny steps where the drained area is large.
- _Thermal or diffusion erosion only:_ rounds everything without cutting valleys.

### 3. Routing shared with the flow kernel, by area

Each erosion step re-routes the current surface:

1. priority-flood fill;
2. D8 with the flow stage's own wander jitter and seed;
3. accumulation, replaying the flood order backwards.

This uses the flow kernel's code, refactored into exported functions: fill, steepest descent, receivers, step lengths, and accumulation with per-cell weights. `computeFlow` keeps its outputs bit for bit, which a test checks against a copy of the kernel from before the refactor.

**Faster for erosion, measured in apply.** On a planet, one routing cost about 550 ms (fill 200, steepest descent 155, accumulation 200), so twelve were 7.7 s. Three changes bring the whole run to 1.5 s:

- **Coast-only seeding.** The fill takes a `landOnly` option: only ocean cells touching land seed the heap, and the open sea stays out of the heap and the order. What land drains to is the same.
- **Arrays built once per routing.** Erosion stores each cell's receiver and its erosion factor `A^m · √a / L` once per routing, and accumulates over those arrays, rather than decoding D8 codes cell by cell.
- **Routing every third step.** Water is re-routed every third step, not every step. In between, receivers stay valid, since the implicit solution never takes a cell below its receiver.

- **Weights:** erosion accumulates cell **areas** in square metres (cell width for its row × cell height, in metres), so a planet's polar cells drain no more than they cover.
- **Outlets:** the same as the flow stage's: the ocean, and the border when it drains.
- **Same routing as the rivers:** erosion carves along the same jittered paths the flow stage will later trace, so rivers find the valleys made for them.

**Alternative considered:** routing once and reusing it for every step. It is cheaper, but valleys deepened by early steps could not capture flow in later ones. Routing every third step keeps that capture at a third of the cost.

### 4. One parameter, in physical units

"Erosion" (`erosion`, 0 to 3, default 1) scales `K · Δt`, the total erosion time split into `N` steps (`N` = 12 to start).

- `K · Δt` per step is `0.5 · erosion / N`, calibrated in apply so that the default meets the spec scenarios: valley lowering, peaks within 10%, plains within 30 m. Here 0.5 is how far, over the whole run, a cell draining only itself moves towards a receiver one cell away.
- Because `A` and `L` are in metres, a region and a planet with the same cell size erode alike, and so do worlds at other resolutions.
- **Absent is 0:** `params.erosion ?? 0`, as `microRelief` does for worlds saved before it existed.
- **New worlds:** the step's default parameter is 1.

### 5. Guarantees enforced, not hoped for

After every step, for each land cell:

- the cell never rises: `h ≤ h_before`;
- the cell stays above the sea: `h ≥ min(h_uneroded, 1 m)`.

Sea cells are never touched. The land mask, resampled to the height grid as `computeHeight` already does, decides which cells are land. The coast is therefore unchanged, and so is the land mask downstream.

### 6. Tests

**Unit tests (terrain):**

- every cell is at most its uneroded height and land stays above 0; sea cells are identical;
- erosion 0 and an absent parameter give exactly the uneroded field;
- the median lowering of cells draining ≥ 50 cells, on mountainous ground (above 1000 m before erosion), is at least three times that of cells draining one;
- river cells of ≥ 20 draining cells above 1000 m lie below the ground two cells away on both sides across their flow, at least 80% of them, and more than without erosion;
- no lowland plain cell (below 200 m, away from ranges) is lowered by more than 30 m;
- the highest peak is within 10% of the maximum elevation;
- region statistics come from the eroded field;
- worker and inline give identical fields;
- a saved document holds the same field ids with erosion on.

**Existing suites:** hydrology, pipeline, rivers, zoom detail and e2e, re-run unchanged, except where a test pinned a number that erosion moves on purpose. Such tests are named in the task that updates them.

**Screenshots:** relief before and after, at zooms 5, 7 and 9, and in 3D, on a region and a planet.

## Risks / Trade-offs

- **[Planet time: twelve floods of 1.1 million cells]** → Budget: 400 ms added on a region and 6 s on a planet. Measured in apply, after the changes in decision 3, as height stage time without and with erosion:

  | World  | Without erosion | With erosion | Added  |
  | ------ | --------------- | ------------ | ------ |
  | Region | 37 ms           | 116 ms       | +79 ms |
  | Planet | 1.17 s          | 2.69 s       | +1.5 s |

  In the browser, a planet's whole pipeline takes 10.1 s instead of 7.1 s.

- **[Valleys one cell wide look like grooves at the stored scale]** → The detail model smooths the stored field (bicubic) and adds its own valley carving along rivers. Check by eye at zooms 5 to 9. If grooves show, apply a light 3×3 smoothing of the lowering, not of the field, which keeps the guarantees.
- **[Erosion moves numbers other stages and tests rely on]**, such as river placement, lake counts or detail relief amplitudes (which follow local relief) → Re-run all suites. Where a test pinned a value erosion changes on purpose, update it with the reason, and list such tests in the apply summary.
- **[Close-zoom mountain field]** The mountain field's prominence is measured above the lowest ground within four cells. Deeper valleys raise prominence near them → Check the zoom-detail mountain scenarios. They measure slopes and relief, which should only grow.
- **[Flats in filled basins]** Lake floors do not erode, and their outlets wear down as the rim's receiver chain lowers. The water stage's sill erosion still applies on top → Accepted. No change to lakes logic.

## Migration Plan

Nothing to migrate:

- worlds saved before this change keep their saved field until regenerated, and then regenerate identically, since an absent `erosion` means none;
- new worlds and regenerations with the default are eroded.

Rollback: set erosion to 0.
