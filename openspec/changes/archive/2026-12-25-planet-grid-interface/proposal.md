# Proposal

## Why

58 modules under `src/` know that a field is a longitude-latitude raster. Each works out wrapping, cell widths, neighbours or interpolation for itself. A planet cannot move to a better grid until that knowledge is in one place, and every feature added in the meantime (sediment, diffuse flow, the preliminary climate, close-zoom water) has added more copies.

This is the second of three changes that put planets on a sphere, after `spherical-regions` and before `spherical-grid`. It prepares the code and changes no world. It should land quickly, because the code it touches changes often.

## What Changes

- **One grid interface.** It gives cell centres, ground areas, neighbours, step lengths, point lookup and interpolation. It has one implementation here, the longitude-latitude raster, with today's arithmetic.
- **Every field carries its grid,** and every stage, the close-zoom detail and the tiles measure and walk fields through it.
- **One copy of each grid operation.** The separate versions of wrapping, bilinear reading and neighbour stepping go.
- **World files can name a field's grid.** A longitude-latitude field names none, so files stay as they are. A file with a grid this build does not know is refused with a clear error, rather than read as a raster of the wrong shape. Having this in place early matters: builds from here on will refuse a planet saved by `spherical-grid`.
- **A test keeps it that way:** no module outside the grid's own may work out wrapping, neighbours or cell widths by hand.
- **No world changes.** Every stage's output is the same to the bit for every preset, planets included.
- **Not in this change:**
  - any other grid;
  - any fix to what the raster gets wrong on a planet, such as reads that clamp at the antimeridian instead of wrapping, or blurs measured in cells. They are kept exactly, and `spherical-grid` removes them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-model`: a saved field may name the grid it lies on, and an unknown grid is refused.

## Impact

- **New code:** `src/lib/world/fields/grid.ts` and `src/lib/world/fields/lonLatGrid.ts`.
- **Changed code,** without a change of behaviour:
  - `fields/scalarField.ts`, `generation/gridGeometry.ts`, `generation/lattice.ts`, `skeleton/domain.ts` (`sampleGrid`, `cellAt`), `detail/bicubic.ts`;
  - the raster kernels: `distanceField.ts`, `vector/smooth.ts`, `skeleton/blur.ts`, `resample.ts`, `regionRaster.ts`, `land.ts`;
  - the routing kernels: `flow/computeFlow.ts`, `flow/mfd.ts`, `height/deposition.ts`, `water/computeWater.ts`;
  - the stages, the skeleton, the preliminary climate, `continentalIslands.ts`, the river code, close-zoom detail, tiles and `rendering/fieldImage.ts`;
  - `serialization/serializer.ts`.
- **Time:** no preset may become more than 3% slower. This is the main risk, because these are the innermost loops (design §2 and §6).
- **Conflicts:** it touches most generation modules, so other generation work should land before it or wait for it.
- **Tests:** the grid on its own, the refused file, the guard, and the hashes of all three presets, inline and on threads.
