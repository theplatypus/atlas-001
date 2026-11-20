# Proposal

## Why

The stored elevation is now carved by rivers and glaciers, but from zoom 7 to 11 the detailed relief buries those valleys under isotropic noise: in mountains it adds up to 0.55 times the ground's prominence, in even bumps and closed hollows with no downhill order. downslope-relief tried to orient that noise along the stored slope and made combs, because every octave followed the same 26 km slope. This change is the third on the organic-elevation branch and replaces it.

## What Changes

- **Gullies that branch.**
  - On mountainous ground, a band of the added relief's octaves becomes gullies: ridges and furrows that run down the slope.
  - Each gully octave follows the slope of everything coarser beneath it: the stored ground plus the octaves before it, gullies included.
  - Small gullies therefore run down the sides of larger ridges, at an angle to the main slope, and the pattern branches instead of running in parallel.
- **Gullies only where the ground slopes.** Where the surface beneath is flat (stored summits, plateaus, broad valley floors), gullies fade out smoothly and nothing replaces them. Their direction never shows a seam or crease.
- **Stored valleys stay calm.**
  - The added relief is scaled down where the stored ground lies in a valley below its neighbours, and kept whole on stored ridges.
  - The valleys that stored erosion and glaciers cut then read at zooms 5 to 9, along the whole eroded network, not only along stored river lines.
- **Unchanged:**
  - the amount of relief, within its existing bound, and the mountain measures the spec already sets (slopes, relief, convergence, fade-in);
  - plains, exactly;
  - river valleys and glacial troughs along stored rivers;
  - the coast rules;
  - level 0, saved worlds and generation;
  - the 50 ms median budget per tile.
- **downslope-relief is withdrawn.**
  - Its change folder is removed once this change has reused its directional measure.
  - Its set-aside work in the shared stash is dropped, after asking the user.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `zoom-detail`: "Detailed elevation agrees with the coast" changes.
  - Its mountain paragraph gains gullies that follow the coarser relief's slope, and calm relief in stored valleys.
  - It gains scenarios: gullies run downslope and branch, stored valleys are calm, gullies leave no crease, and plains are unchanged.

## Impact

- **Code:**
  - `src/lib/world/generation/noise.ts`: simplex noise that also returns its gradient, in 2D and 3D;
  - `src/lib/world/generation/surfaceNoise.ts`: gradients in lon/lat on regions and planets;
  - `src/lib/world/detail/detail.ts`:
    - a stored-valley field next to the mountain field;
    - the gully octaves in `fineNoise`;
    - the slope of the stored height.
  - Possibly a new `src/lib/world/detail/gullies.ts` for the oriented-stripe kernel.
- **Tests:**
  - zoomDetail unit tests: direction, branching, calm valleys and no crease, with the existing mountain measures re-run;
  - the e2e tile budget test;
  - before and after screenshots.
- **Performance:** gully octaves cost a few times more than a simplex octave, and only on mountain samples. The relief and DEM tiles must still build within a 50 ms median over the highest range.
- **Not affected:** the stored world, saved documents, the generation pipeline, colours, shading and 3D code.
- **Out of scope:**
  - making the 3D exaggeration automatic, which is a separate change;
  - intraplate relief, the next change on the branch;
  - sediment deposition and detailed meanders.
