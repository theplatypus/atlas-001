# Design

## Context

See `proposal.md` for the motivation and the specs for the behaviour. A few facts about today's code shape the approach:

- **The height is built around the mask.** `generation/steps/height.ts` resamples the land mask to its own grid, and the kernel (`height/computeHeight.ts`) measures each cell's signed distance to its coast (`signedCoastDistance`, on the binary mask). Land rises from that coast ("the land never sinks below the sea"), and the sea floor deepens from it. A sea cell rises above 0 m only where volcanoes or drowned relief raise it, and the kernel marks every such cell in `islands` with its origin (`FIELD_ISLANDS`).
- **So on one grid, "elevation above 0 m" already equals "mask or island".** What differs today is only the grid: the mask has its own `resolution`, which a new world sets equal to the height's (`model/world.ts`), but which can be changed apart from it.
- **Land after the height lives in `generation/land.ts`:**
  - `landMaskWithIslands` (flow, climate, water, rivers, biomes) resamples the mask by nearest neighbour and adds the islands;
  - `signedLandWithIslands` (coastline, biome map, rivers) is the coast field, the land potential with its sign clamped to the mask by `signedLandField` and raised to the islands' signed distance;
  - `landPotentialWithIslands` (`detail/snapshot.ts`) is the same for close zoom.
- **A stage can read another stage's parameters.** `paramInputs` exists, and the skeleton uses it to read the height's.
- **Overrides already mean crust.** `overrideRegionLandState` sets the region's `land` and stamps its polygon into the mask (`applyEdit.ts`). Plates and tectonics read the region's `land` as continental crust when they regenerate.
- **The coastline under-declares its inputs.** It reads the islands (an output of the height) but declares only `ARTIFACT_LAND_MASK`, so changing a height parameter that adds or removes islands does not mark the coastline stale.

## Goals / Non-Goals

**Goals:**

- One grid for the mask and the elevation, and one rule for land after the height, with no change to a default world's output beyond what moving the mask's grid causes.
- Any ground the height (or a later stage of it) raises above the sea gets a shore as smooth as an island's, without touching `land.ts` again.

**Non-Goals:**

- Removing or renaming the land mask, its artifact or its fields.
- Storing a new "land" field.
- Changing how the height builds its coast.

## Decisions

### 1. The mask reads the height's resolution through `paramInputs`

The land mask stage drops `resolution` from its parameters and declares that it reads the height's `resolution`. Its grid is `fieldDimensions(extent, heightParams.resolution)`. A world's saved `landMask.resolution` is ignored, and `model/world.ts` stops seeding it.

`paramInputs` named whole stages, so reading the height's parameters would have regenerated the land mask, and everything from the plates down, on every elevation slider. It now also takes `{ step, keys }`, and the land mask declares `{ step: 'height', keys: ['resolution'] }`. The skeleton keeps reading all of the height's parameters. The resolution is read through `gridResolution` in `gridGeometry.ts`, because the land mask's row kernels must not import the height stage.

Changing the height's resolution then regenerates the land mask and everything after it: plates, tectonics, intra-plate relief, skeleton and height, where today only the skeleton and height regenerate. That is the cost of one grid. Resolution changes are rare, and the mask itself is cheap.

_Alternatives:_

- Keep both parameters and set them together from the UI. Rejected: two knobs that must agree is what this change removes.
- A world-level resolution in the metadata, read by every stage. Rejected for now: it touches serialization and every stage, and it would only be worth doing together with the other per-stage grids (skeleton budget, spherical grid).

### 2. Land after the height is a threshold on the elevation, worked out on read

`land.ts` gets `landFromElevation(world, width, height)`: 1 where `FIELD_HEIGHT` is above 0 m, 0 elsewhere, on the elevation's grid. It resamples by nearest neighbour only when a caller's grid differs, which after this change happens only for a world loaded with artifacts computed before it. It replaces `landMaskWithIslands` in flow, climate, water, rivers and biomes.

It is not stored: a threshold over the elevation costs far less than any stage reading it, and a stored field would be one more artifact to keep in step and to save.

The threshold is strictly above 0 m. The height must then keep every land mask cell strictly above 0 m. The kernel keeps land out of the sea, but nothing pins it strictly above 0 m: off the skeleton, a land cell is the uplands plus micro-relief, and on it the floor is `min(1, target)`. So the height stage clamps land mask cells to at least `LAND_FLOOR` (1 m, matching the zoom-detail rule that islands stand at least 1 m high). An invariant test checks the agreement (task 1.2).

### 3. The coast field is raised to all ground above the sea, and its sign follows the elevation

`signedLand(world)` replaces `signedLandWithIslands`, and `potentialWithLand(world)` replaces `landPotentialWithIslands`:

- **Raised ground:** the cells where the elevation is above 0 m but the mask is sea. Today these are exactly the island cells. The land potential is raised to their signed distance, scaled by `ISLAND_SLOPE` as today. This reads the elevation, not `FIELD_ISLANDS`, so any later ground raised above the sea (the delta lobes of `physical-processes`) gets the same smooth shore.
- **Sign:** clamped to the elevation (above 0 m: at least `AGREEMENT_MARGIN`; otherwise at most `−AGREEMENT_MARGIN`) instead of to the mask. On one grid the two agree everywhere except on raised ground, which the raise already makes positive. So the clamp changes no default world. It is a guarantee that the coastline and zoom detail agree with the land the other stages use.

`FIELD_ISLANDS` keeps only the origin, for `islandAt` / `islandOriginAt` and the place details.

_Alternative:_ trace the coast from the elevation's 0 m contour. Rejected: the height measures its coast distance on the binary mask, so the contour follows cell edges, and the coast would lose the smoothness the potential gives it.

### 4. Inputs follow what each stage reads

- **The coastline** declares `ARTIFACT_HEIGHT` as well as `ARTIFACT_LAND_MASK`, because it reads the elevation (and, today, the islands). This also fixes the missing dependency noted above.
- **Flow, climate, water and biomes** read land only from the elevation after the switch, so they drop `ARTIFACT_LAND_MASK`. Biomes keeps `ARTIFACT_REGIONS` for region-shaped biomes. Nothing becomes less fresh, since the height depends on the mask.
- **Rivers and the biome map** read the coast field, which needs the potential, so they keep `ARTIFACT_LAND_MASK` and gain `ARTIFACT_HEIGHT` where they lack it.

### 5. Region overrides keep their code

`stampLandMask` writes into the mask, which is now on the elevation's grid. `keepContinentalIslandsApart` runs after a land stamp, as it does today. No change is needed in `applyEdit.ts`. The specs now state what was implicit: an override is continental (or oceanic) crust for the plates and tectonics, and reaches the elevation only by regeneration.

_Alternative (rejected with the user):_ an override as an edit on the elevation, replayed after the height. It regenerates less, but the plates would not know the crust, the land would have no coastal ramp or shelf, and the skeleton would not carve it. A direct elevation tool may come later as a separate sculpting edit.

## Risks / Trade-offs

- **[A land mask cell at exactly 0 m]** → would be sea to the later stages but land in the mask. Mitigation: the `LAND_FLOOR` clamp in the height, and the invariant test on every world size, with islands on and off.
- **[Bigger regeneration on a resolution change]** → plates, tectonics and intra-plate relief now rerun too. Acceptable: the change is rare, and with "Auto-regenerate" off the user decides when it runs.
- **[Saved worlds with differing resolutions]** → their mask moves to the elevation grid on the next regeneration, so the coast can shift by up to a cell of the old mask. Accepted: backward compatibility is not a goal. Until they regenerate, the land functions resample, so a loaded world still draws.
- **[Spec conflicts with in-flight changes]** → `physical-processes` modifies the removed requirement "Islands join the land" (under its earlier name). Whichever lands second must rebase its delta. If this lands first, its delta lobes need no land rule of their own: they are land because they stand above 0 m.
- **[Intra-plate and skeleton cost at a higher mask resolution]** → none for new worlds, whose two resolutions were already equal. A world whose mask was coarser than its elevation pays the elevation's resolution in those stages.

## Migration Plan

No data migration. A saved world takes the new grid when it regenerates. To roll back, revert the change: `landMask.resolution` comes back with its default, and worlds regenerate as before.
