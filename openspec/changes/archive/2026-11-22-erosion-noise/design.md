# Design

## Context

See proposal.md for the motivation.

**How mountain relief is built** (`elevationWith` and `fineNoise` in `src/lib/world/detail/detail.ts`):

- detailed elevation is the stored height, interpolated bicubically, plus `amplitude × fineNoise`;
- `amplitude` and the mountain share `m` are fields on the stored grid, sampled by B-spline;
- in mountains, `amplitude` is 0.55 × prominence over the lowland within four cells;
- river valleys and glacial troughs are then carved along stored river lines (`valleys.ts`), as deep as the amplitude allows.

**Scale.** A stored cell is about 26 km. Most stored valleys the erosion cut are one or two cells wide.

**What was tried first.** Gullies were the first plan, kept on `parked/erosion-gullies`: octaves oriented by the analytic slope of the coarser relief, phacelle-style. They were dropped from this change for three reasons:

- **Cost:** mountain samples cost about 4×, so DEM tiles went from a 28 ms to a 97 ms median. Relief tiles were already at 44.7 ms, against a 50 ms budget.
- **Look:** crack-like lines followed valley axes, where the steering direction turns fast.
- **Measure:** the across/along ratio stayed around 1.0 to 1.3.

## Goals / Non-Goals

**Goals:**

- On mountains, calm fine relief on stored valley floors and whole relief on stored ridges. Spec measure: the RMS of the relief added at zoom 9's level is at most half as large in valleys as on ridges, on a high region and on a planet.
- Plains bit-identical to before, and every existing zoom-detail scenario still passing.
- No creases, identical on every tile and thread, and within the tile budget.

**Non-Goals:**

- Gullies or any directional structure in the noise.
- Changing the stored world.

## Decisions

### 1. Stored valleys are found at each point, not per cell

**First attempt.** A per-cell valleyness multiplied into the amplitude field barely changed anything on the region: from 0.64 to 0.62. The amplitude field is sampled by B-spline, which blends each cell with its neighbours, so a valley one cell wide is drowned by the ridges beside it.

**Instead,** two smooth fields are added on the stored grid, both sampled by B-spline:

- `around`, the mean stored height within `VALLEY_REACH` = 2 cells;
- `reach`, how far that mean stands above the lowland, at least 300 m.

At a point, the stored height `h` is the bicubic sample elevation already takes. The valleyness is:

`v = smoothstep(0, VALLEY_DEPTH, (around − h) / reach)`

It follows the stored ground's own shape between cells, and it is C1, since `h` is bicubic and the fields are B-splines.

### 2. Only the fine relief is calmed

The fine relief is multiplied by `1 − smoothstep(0, VALLEY_MOUNTAIN, m) · v · (1 − VALLEY_CALM)`.

- **The amplitude is not touched.** It still sets how rough the ground is and how deep river valleys and troughs cut.
- **Plains stay bit-identical.** The factor is only computed where `m > 0`.
- **Valley floors with little prominence still calm.** A valley floor is the lowland reference for its own neighbourhood, so its `m` is often small. The mountain weight therefore reaches full strength already at `m = VALLEY_MOUNTAIN` = 0.3.
- **The bound holds,** since the factor is at most 1.

### 3. Values

| Parameter           | Value   |
| ------------------- | ------- |
| `VALLEY_DEPTH`      | 0.15    |
| `VALLEY_CALM`       | 0.35    |
| `VALLEY_MOUNTAIN`   | 0.3     |
| `VALLEY_REACH`      | 2 cells |
| `VALLEY_PROMINENCE` | 300 m   |

The valley/ridge RMS ratio at level 5, without and with the calm:

| World                      | Without calm | With calm |
| -------------------------- | ------------ | --------- |
| Region `zoom-detail-range` | 0.62         | 0.27      |
| Planet                     | 0.68         | 0.24      |

With `VALLEY_CALM` = 0.5 the ratios are 0.35 and 0.34.

### 4. Tests

**Unit tests (zoomDetail):**

- **Plains reference.** 300 land points per world with `m = 0`, at levels 1 to 9, on a region and a planet, recorded from the code before this change (`tests/unit/fixtures/plainsDetail.json`). They must be bit-identical.
- **Synthetic narrow range.** The valley between two crests has `v > 0.9` and keeps under 40 % of its relief. The crests keep all of theirs, and plains keep all of theirs.
- **Valley/ridge RMS** on a high region and a planet, as above, river valleys set aside (detail without rivers).
- **Existing scenarios:** creases along cell lines, mountain slopes, plains slopes, finer levels, fade-in, valleys, troughs, the amplitude bound and determinism.

**E2E:**

- the tile budget test;
- before and after screenshots;
- the whole suite.

### 5. Withdrawing downslope-relief

The stash entry `downslope-relief WIP` (`25e2c81`) and `openspec/changes/downslope-relief/` are removed only on the user's yes, since the stash is shared with other worktrees.

## Risks / Trade-offs

- **[Calm valleys read as smooth gutters between rough ridges]** → Mitigation: `VALLEY_CALM` keeps a third of the relief. Judged by eye on the before/after boards.
- **[A valley that is wide but shallow relative to `reach` is barely calmed]** → Accepted. It is ground with little valley to show.
- **[Gullies remain to be done]** → Parked on `parked/erosion-gullies`, with gradient-returning noise, the kernel and their tests, for a change that can afford them (GPU/WASM, or relief tiles at lower resolution).

## Migration Plan

No data migration: saved worlds are unchanged, and detail is recomputed when viewed. Rollback is reverting the change.

## Open Questions

_None._
