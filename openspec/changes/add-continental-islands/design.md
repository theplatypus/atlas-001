# Design

## Context

See `proposal.md` for the motivation and `specs/land-and-sea/spec.md` for the behaviour. How the land mask is drawn today (`generation/steps/landMask.ts`):

1. Each region is classified land or sea from the continent field at its site, and closed edges force the frame's regions to sea.
2. The row kernel (`landMaskRows`) computes, per cell, the continent noise, the warped source cell each cell reads its region from (`sources`, which bends borders into headlands and inlets), and the coast detail noise.
3. `regionLand[i]` is 1 where the region at `sources[i]` is land. It is blurred by `REGION_SMOOTHING` (1.5 cells) into `shaped`.
4. `potential = influence · (shaped − 0.5) + (1 − influence) · relief + roughness · 0.3 · detail`, and the mask is `potential > 0`.

A few other facts shape the design:

- **Bent regions are stored.** The region of each cell, as bent, is stored as `FIELD_REGION_CELLS`, and the plates and tectonics stages read it.
- **Overrides stamp polygons.** A hand override (`applyEdit.ts`, `stampLandMask`) stamps the region's own unbent polygon into the mask after the stage runs.
- **Adjacency.** The regions graph has one edge per adjacent pair. An edge's `length` is the distance between centroids, not the shared border's length.

## Goals / Non-Goals

**Goals:**

- Islands detached from the ends of landmasses across straits, as often as "Continental islands" asks, with shores as organic as the rest of the coast.
- Every later stage unchanged: no new field, no new artifact.

**Non-Goals:**

- Any dependence on plates or tectonics, which run after this stage.
- Hand control over which groups are cut.

## Decisions

### 1. Candidates are measured on the bent region raster

A group's **outline** is the number of cell edges between its cells and cells outside it. Its **neck** is the number of those edges whose other cell belongs to another land region. A group is a candidate when `neck ≤ outline / 3`.

Measuring on `sources` (the bent raster) rather than the region polygons matches what the mask draws. A border that the warp bends into a long inlet has a short neck on the raster even when the polygons share a long edge.

_Alternative:_ polygon border lengths through `sharedBorder` in `tectonics.ts`. Rejected: they ignore the warp, and computing them for every land pair costs more than one pass over the raster.

### 2. Groups grow greedily from coastal land regions, then are chosen without overlap

1. **Counting:** one pass over the raster counts, for every ordered pair of adjacent regions, the cell edges they share, plus each region's edges with sea.
2. **Growing a group:** for each land region that touches the sea, start the group with that region alone. Grow it to at most 3 regions by adding the land neighbour that shares the most edges with the group, since that removes the most neck. Keep the smallest group in that sequence that is a candidate.
3. **Landmasses:** these are the connected components of land regions over the adjacency graph. A candidate is kept only if its landmass without it holds more regions than it does.
4. **Choosing candidates:** sort them by neck share, then by their smallest region id, and accept them greedily when they share no region with an accepted one. Each acceptance reduces the remaining landmass, and the remaining-landmass check runs against that reduced landmass. Since every accepted candidate is assumed to be cut, the check holds whichever subset is cut.

Candidates depend only on the regions, their land states and the raster, never on "Continental islands".

### 3. Each candidate draws its own number

Each accepted candidate gets `u = rng.forEntity('landMask::islands', smallest region id).next()` and is cut when `u < Continental islands`. Since `u` is fixed per candidate and the candidate set does not depend on the amount, raising the amount only adds cuts, as the spec requires.

### 4. The strait is cut in the region land field, before the blur

- **Seeds:** cells of a cut group with a 4-neighbour in the rest of its landmass, and cells of the rest with a 4-neighbour in the group. All cuts are seeded together.
- **Distance:** one `chamferDistance` from the seeds, in world units, using the mask's cell sizes.
- **Opening the strait:** wherever the distance is below `w / 2`, with `w = max(Strait width, 2 · cell size)`, and the cell's region is the group or the rest of its landmass, `regionLand` is set to 0. Sea cells and other land are never touched.

The blur, the border warp and the coast detail then shape the strait's shores exactly as they shape every other coast. This is the reason for cutting before the blur rather than lowering the potential afterwards. Lowering it afterwards would give a smooth, even channel that looks dredged.

### 5. A separation pass guarantees the island is detached

The noise term (when "Region influence" is below 1) and the coast detail can bridge a narrow strait. So after the mask is thresholded:

1. Flood each cut group's land cells over 8-neighbours.
2. If the flood reaches the rest of its landmass, set `potential = min(potential, −ε)` and the mask to sea on the cells within one cell of the seeds, then flood again.
3. If it still reaches the rest, widen to the whole strait band.

The pass changes only cells inside the strait band. Potential and mask keep agreeing (`potential > 0` exactly where the mask is land), which the coastline and zoom detail rely on.

### 6. Parameters and counts

The land mask stage gains two parameters, each with help text:

- "Continental islands", `continentalIslands`: 0 to 1, step 0.05, default 0.5.
- "Strait width", `straitWidth`: 0.1 to 5 world units, step 0.1, default 0.6. At the planet's default mask cell of about 0.23°, that is about 2.6 cells.

The stage's counts gain `continentalIslands`, the number cut, and its notes give the number of candidates. Neither is reported when the amount is 0.

### 7. Hand overrides keep stamping their own polygon

A land override stamps the region's unbent polygon. On a cut island's region, or on the mainland region across from it, the stamp fills that region's side of the strait up to the polygon's border. The strait is narrowed but never closed, because the other side is still cut. No new rule is added. A sea override on a cut island removes it, as it would any region.

_Alternative:_ storing the strait cells so that stamps skip them. Rejected: it adds a field for a rare edit, and the spec only promises that region land states are kept.

## Risks / Trade-offs

- **[Straits along a region border look ruled.]** → The border is already warped by `BORDER_WARP`, the strait is blurred and roughened like any coast, and its width varies with the detail noise. The tasks check rendered worlds by eye.
- **[Few or no candidates on blocky continents.]** On compact continents with few peninsulas, the one-third neck test may find little to cut. → The notes report the number of candidates. The neck threshold is a constant that the tasks tune against the bench seeds, aiming for a few candidates per large landmass.
- **[Small worlds with few regions.]** The remaining-landmass check keeps a continent from being split in half. A world whose landmasses are three regions or fewer gets no cuts.
- **[Plates cross straits.]** The regions on both sides of a strait are land, and plate growth makes crossing coasts costly by region land state, not by the mask. So an island usually stays on its mainland's plate, as Britain does. A plate boundary can still run down a strait if growth puts it there, which is plausible.
- **[Default worlds change.]** Every world gets straits at 0.5. → Update expected values that pin default land masks, checking each against rendered output.

## Migration Plan

None. Backward compatibility is not a goal for this change. A saved world takes the new defaults (`pipeline.ts` merges `defaultParams` under the saved parameters) and gets straits when it regenerates. Rollback is reverting the change.
