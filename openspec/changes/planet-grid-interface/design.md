# Design

## Context

See proposal.md for the motivation. What the code does today, on `main` at `v0.19.0` and later:

- **The container.** `ScalarField` is `width`, `height`, `extent` and a `Float32Array`. `sample` is bilinear and clamps at every edge, the antimeridian included.
- **The geometry.** `gridGeometry` gives `{wrapX, cellWidth per row, cellHeight}` in degrees. Most kernels take it, then work out rows, columns and wrapping themselves.
- **Copies of the same operations:**
  - bilinear reading: `ScalarField.sample`, `sampleGrid` (`skeleton/domain.ts`), `preclimateSampler`, `sampleBilinear` (`detail/bicubic.ts`), the half-resolution reader in `computeHeight.ts`, `resample.ts`. They differ at the edges: some wrap, some clamp;
  - point to cell: `cellAt` (`skeleton/domain.ts`), `Lattice.cellAt`, the ones inline in `rivers.ts` and `detail.ts`;
  - eight neighbours: `computeFlow.ts` (four loops and `receiverOf`), `mfd.ts`, `deposition.ts` (three loops), `continentalIslands.ts`, `computeHeight.ts` (`cutChannels`, `keepIslands`, `halfLandRows`), `rivers.ts`;
  - cell area: `domain.ts` and `deposition.ts`, per row.
- **Threads.** Row kernels and tiles run on workers. What reaches them is copied by `postMessage`, which keeps data and drops methods.
- **Checks.** `npm run hashes` gives every stage's output hash for three presets and three seeds, and `--contents` gives them field by field.

## Goals / Non-Goals

**Goals:**

- A second grid can be added by writing one class, plus the kernels that are truly about latitude rows.
- Bit-identical output, which makes this change checkable without judgement.

**Non-Goals:**

- Making every kernel independent of the grid's shape. Kernels that walk rectangles of rows stay that way, and are handed rectangles (§3).
- Merging the two bilinear edge behaviours. Each caller keeps its own, by name (§4).

## Decisions

### 1. The interface

`FieldGrid`, in `fields/grid.ts`:

| Member                                            | Gives                                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| `spec`                                            | the plain data that describes the grid (§5)                                |
| `columns`, `rows`, `cellCount`                    | the storage layout, in row-major order                                     |
| `lonLatOf(i, out)`                                | a cell's centre                                                            |
| `areaKm2(i)`, `cellSize`                          | a cell's ground area, and the nominal cell in degrees of arc               |
| `neighbour(i, d)`, `step(i, d)`                   | the cell a direction code 1–8 leads to, or −1, and the distance in degrees |
| `cellAt(lon, lat)`, `locate(lon, lat, edge, out)` | the cell holding a place, and the four cells and weights to read it from   |
| `panels(margin)`                                  | the rectangles a row kernel runs over (§3)                                 |

- Direction codes keep their numbers and offsets, because "flow direction" is a stored field.
- Distances stay in degrees of arc, the unit every kernel uses. Areas are in km², as the skeleton and the sediment use them.
- _Alternative: a neighbour graph, with nothing about rows._ It would suit any grid, but blurs and distance sweeps depend on rows for their speed.

### 2. Neighbours are an offset, except along an edge

- For a cell that touches no edge of its panel, the neighbour in direction `d` is `i + offset[d]`, with eight constants for the grid. Kernels test `onEdge(i)` once per cell and use the constants, without a call per neighbour.
- For the others, `edgeNeighbour(i, d)` answers. On this grid it wraps the column or gives −1.
- This holds for a cube face too, where only the cells along the face's edges need a table.
- Step lengths come from a table indexed by `stepClass(i)` and `d`. On this grid the class is the row.
- The loops visit neighbours in today's order, so ties are broken as they are now.

### 3. Row kernels run over panels

- A panel is a rectangle of rows: its width and height, whether its columns wrap, the cell width of each row and the cell height. This grid has one panel, the whole raster, and needs no margin: the argument is there for a grid whose rectangles have neighbours.
- `gaussianBlur`, `boxBlur`, `chamferDistance` and `chamferNearest`, `signedCoastDistance`, `traceLattice` and the sweeps built on them take a panel in place of their separate arguments.
- `parallel/rows.ts` does not change. Its bands are cut over the grid's rows.
- The climate kernel walks parallels, and the Mercator region raster scans them. Both take a `LonLatGrid`, and say so in their types.

### 4. One reader per edge behaviour

- `locate(lon, lat, edge, out)` takes `'wrap'` or `'clamp'` for a planet's antimeridian. Each caller keeps what it does today:
  - `ScalarField.sample` clamps, so rivers and far-zoom images read as they do now;
  - `sampleGrid`, the preliminary climate and close-zoom detail wrap.
- The arithmetic of each is kept in its order, since floating-point sums depend on it. Where two copies differ in the last bit, both stay, side by side in `lonLatGrid.ts`, with a comment.
- _Alternative: make `sample` wrap now._ It is the better behaviour, but it would move rivers near the antimeridian, and "no world changes" would no longer be a yes-or-no check.

### 5. Grids cross threads and files as plain data

- `GridSpec` is `{kind: 'lonlat', width, height, extent}`. `gridOf(spec)` builds the grid and keeps it, so a worker builds each once.
- Shared values for row kernels, `DetailField` and the flow and climate messages carry the spec. The kernel calls `gridOf` on its own thread.
- In a file, a field's entry in the chunk table gains an optional `grid`, and so does a field in the version 1 JSON. It is left out for `lonlat`, so the bytes are the same as before.
- The format version stays at 2. An unknown `kind`, or a size that does not match, throws an error that names the field.

### 6. Moved one kernel at a time, measured as it goes

- Order: the interface and readers, the raster kernels, the routing kernels, the stages, then detail and tiles. After each task the hashes must match on all three presets.
- The routing and height kernels are timed right after they move, against the baseline. One that is more than 3% slower gets its fast path back before the next one moves.
- _Alternative: move only what `spherical-grid` needs, when it needs it._ The two kinds of change would then be mixed, and a wrong hash on a planet could no longer tell a bug from an intended difference.

### 7. A guard against new copies

- A unit test reads the sources and fails if a module outside `fields/` uses `wrapColumn`, `DIRECTION_ROW`, `DIRECTION_COL` or `gridGeometry`, or calls `lonScale` to size a cell. It has a short list of exceptions with a reason for each, such as the climate kernel.
- The project's other lint rules are untouched.

## Risks / Trade-offs

- [Calls in the innermost loops cost time] → Constant offsets for all but edge cells (§2), tables for steps, and a 3% limit checked kernel by kernel (§6).
- [A change in the order of a sum alters the last bit] → The hashes catch it at once. The arithmetic moves as it is, not rewritten.
- [Other work on the same modules conflicts] → One task per group of modules, each committed on its own, so a conflict is confined to one commit.
- [The interface is shaped by one grid and fits the next badly] → Edges, panels and spec were chosen with the cube-sphere of `spherical-grid` in mind, whose first phase tests them before any stage moves.
- [Some hidden copy is missed] → The guard of §7 finds the ones that use the shared helpers. `spherical-grid` finds the rest when a stage first runs on another grid.

## Migration Plan

One branch, one commit per task, merged when every hash matches. No saved world is affected. To go back, revert it.
