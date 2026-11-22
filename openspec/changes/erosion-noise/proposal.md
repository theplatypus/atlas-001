# Proposal

## Why

The stored elevation is now carved by rivers and glaciers. But from zoom 7 to 11 the detailed relief buries those valleys under isotropic noise: in mountains it adds up to 0.55 times the ground's prominence, as much on a stored valley floor as on the ridge beside it. This change is the third on the organic-elevation branch.

The change was first planned with gullies: noise octaves oriented by the slope of the coarser relief, so that they branch. They were built, but they were parked for two reasons:

- they made mountain samples about four times more expensive (DEM tiles at a 97 ms median against a 50 ms budget);
- they left crack-like lines along valley axes.

That work is kept on the branch `parked/erosion-gullies` for a later change. This change keeps the part that pays for itself: calm stored valleys.

## What Changes

- **Stored valleys stay calm.**
  - On mountainous ground, the added fine relief is scaled down where the stored ground lies below the ground around it, in the valleys the stored erosion and glaciers cut. It is kept whole on the stored ridges.
  - The test is made at each point, against the stored ground's own interpolated shape, not per stored cell. A valley one stored cell wide therefore reads too.
  - The valleys then show through the detail along the whole eroded network, not only along stored river lines.
- **Unchanged:**
  - plains, exactly;
  - the relief's bound and the mountain measures the spec already sets;
  - river valleys and glacial troughs along stored rivers, whose depth still follows the full relief amplitude;
  - the coast rules;
  - level 0, saved worlds and generation;
  - the 50 ms median budget per tile.
- **downslope-relief is withdrawn.** Its change folder is removed, and its set-aside work in the shared stash is dropped, after asking the user.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `zoom-detail`: "Detailed elevation agrees with the coast" gains calm relief in stored valleys, with the scenarios "Stored valleys are calm" and "Plains are unchanged".

## Impact

- **Code:** `src/lib/world/detail/detail.ts`.
  - `reliefFields` also gives the mean stored height within two cells and how far it stands above the lowland.
  - `storedValley` and `valleyCalm` turn them into the share of fine relief a place keeps.
- **Tests:**
  - zoomDetail unit tests: a plains reference recorded before the change (region and planet, levels 1 to 9), a synthetic valley, and the valley/ridge measure on a high region and a planet;
  - the existing measures re-run;
  - the e2e tile budget test and before/after screenshots.
- **Performance:** two more B-spline samples per mountain sample.
- **Not affected:** the stored world, saved documents, the generation pipeline, colours, shading and 3D code.
- **Out of scope:**
  - gullies, parked on `parked/erosion-gullies`;
  - making the 3D exaggeration automatic, a separate change;
  - intraplate relief, the next change on the branch.
