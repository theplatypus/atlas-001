# Proposal

## Why

Continents come out as single blocks. A continental island is a piece of continent on the shelf just across a strait from the mainland, like Britain, Tasmania, Sri Lanka or Newfoundland. One only appears when a land region happens to be surrounded by sea regions, and no parameter makes that happen more often. Turning more sea regions into land does not help either: the new island would lie a whole region spacing offshore (a few hundred kilometres on a planet) instead of across a strait, and it would add land rather than detach it.

## What Changes

- **Continental islands cut off by a strait.**
  - **Candidates:** the land mask stage looks for small groups of one to three land regions at the end of a landmass, joined to the rest of it by a short border: a peninsula's tip, or a lobe whose outline is mostly coast. The candidates are chosen from the regions and the seed alone, so they do not overlap, and a cut always leaves the island smaller than what remains of its landmass.
  - **The cut:** for a share of the candidates, the stage opens a strait along the border the group shares with the rest of its landmass, before the coast is smoothed and roughened. The strait's shores are bent and detailed like any other coast, and the island is always separated from its mainland by sea in the mask.
  - **Parameters:**
    - "Continental islands", from 0 to 1, default 0.5: the share of candidates cut off. Raising it only adds cuts.
    - "Strait width", in world units, default 1.2: how wide a strait is, so its width does not depend on the grid's resolution. It is never narrower than the mask can draw.
  - **Regions stay land:** both sides of a strait remain land regions. The plates and tectonics therefore still treat the island as continental crust, as a real continental island is. The coastline, terrain and zoom detail follow the mask as they do today.
- **New defaults apply to every world.** Backward compatibility is not a goal: a saved world takes the new defaults when it regenerates, so its land mask may change. No parameter backfill is added.
- **Not in this change**, deliberately:
  - preferring active ocean-continent margins (Japan-like chains): the plates and tectonics are worked out after the land mask, so the mask cannot see them;
  - forcing or preventing a cut by hand, per region;
  - turning sea regions into land to make islands farther offshore;
  - coastal islands from drowned relief and island arcs (the `add-coastal-and-arc-islands` change).

## Capabilities

### New Capabilities

None. Continental islands are part of how land and sea are decided.

### Modified Capabilities

- `land-and-sea`:
  - "Land decided by region" allows straits between land regions, so the mask is drawn from region land states and the straits;
  - a new requirement for continental islands: the candidates, the cut, "Continental islands" and "Strait width", separation from the mainland, and determinism from the seed.

## Impact

- **Changed code:**
  - `generation/steps/landMask.ts`: the candidate groups on the region adjacency graph and the bent region raster, the strait cut in the region land field, the separation pass, the two parameters, and a count of cut islands;
  - a small module next to it for candidate selection, so it can be tested on its own.
- **Downstream:** no other stage changes its code, but every stage after the land mask sees the straits. Plates may grow across a strait, since the regions on both sides are land. A hand override that stamps a cut region's polygon narrows its strait on that side.
- **Documents:** no new field. The land mask and land potential carry the straits.
- **Interplay with `add-coastal-and-arc-islands`:** independent. Both modify `land-and-sea`, in different requirements. Cut islands are mask land, so coastal islands keep their channel to them as to any coast.
- **Tests:** unit tests for candidates and cuts: none at 0, every candidate cut at 1, cuts at a lower amount kept at a higher one, islands separated from their mainland, regions still land, strait width stable across two mask resolutions, the same cuts from the same seed. Expected values that pin the land mask of default worlds are updated.
