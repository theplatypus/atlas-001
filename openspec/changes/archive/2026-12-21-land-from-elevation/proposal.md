# Proposal

## Why

Land is decided in two places, on two grids. The land mask stage draws a mask at its own "Mask resolution". The height stage builds the elevation at its own "Resolution", measuring every cell's distance to the mask's coast, so that land stands above the sea and sea lies below it. Every stage after the height then works out land as "the mask, plus the islands the height raised" (`generation/land.ts`), resampling the mask to its own grid.

That arrangement has three costs:

- **Two resolutions that must agree.** A new world sets both to the same value, but nothing keeps them equal. When they differ, the elevation is built around a coast resampled by nearest neighbour, so the coast steps by mask cells, and land as the later stages see it can disagree with the elevation by a cell.
- **Every new kind of land patches `land.ts`.** Hotspot, arc and coastal islands each had to be merged into "land" by hand. The delta lobes planned by `physical-processes` would be the next patch. Yet each of them is just ground raised above the sea.
- **The mask is read for two different things.** Before the height, plates and tectonics need to know which regions are continental crust, and the intra-plate relief, the relief skeleton and the height need the coast the land is planned to have. After the height, the coastline, flow, climate, lakes, rivers and biomes need where land actually is. Today both are "the land mask", which hides the fact that the elevation is the truth after the height.

## What Changes

- **One grid.** The land mask is drawn at the elevation's resolution. **BREAKING**: the land mask stage loses its "Mask resolution" parameter and reads the height stage's "Resolution" instead, so changing it regenerates the land mask and every stage after it. A saved world whose two resolutions differ gets a mask on its elevation grid when it regenerates. There is no backfill, as backward compatibility is not a goal.
- **Land is ground above the sea.** After the height, a cell is land where its elevation is above sea level (0 m) and sea otherwise. This applies to the coastline, flow routing, climate, lakes and discharge, rivers, biomes, the biome map and close-zoom detail. Islands of every origin, and any later ground raised above the sea, are land without being merged in by hand. The islands field stays, but only to record each island's origin.
- **The coast keeps its shape.** The coastline, biome map and zoom detail keep tracing the smooth coast field: the land potential raised to the islands. Its sign is now held to agree with the elevation, cell for cell. Tracing the 0 m contour of the elevation instead would follow cell edges, because the height measures its distance to the coast on the binary mask.
- **The land mask becomes the plan for the coast.** It is read only by stages before the height and by the height itself. Region land states remain the plates' and tectonics' continental crust.
- **Region overrides keep their meaning.** Overriding a region's land state still sets the region's land state and stamps its polygon into the mask, now on the elevation grid. The plates treat an overridden land region as continental crust, and the override reaches the elevation because the plates, tectonics, intra-plate relief, skeleton and height regenerate around the new coast. The override never writes elevation directly.
- **Not in this change**, deliberately:
  - land below sea level (dry depressions such as the Dead Sea). The height keeps every land mask cell above 0 m, so it stays impossible, as it is today;
  - an elevation sculpting tool that raises or sinks ground directly, without touching crust or coast plan;
  - renaming the land mask stage, its artifact or fields, or the label of its "Sea level" (a noise threshold, not a height in metres). Labels belong to the parameter panel reorganization;
  - a world-level resolution setting shared by every stage.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `land-and-sea`:
  - "Islands join the land" becomes "Land is ground above the sea": land after the height comes from the elevation;
  - a new requirement puts the land mask on the elevation grid and limits it to the stages up to the height.
- `terrain`: "Land above the sea, sea below it" names the land mask's cells as the ones kept above sea level, and makes the elevation what decides land and sea for later stages.
- `world-edits`: "Region land overrides shape the mask" states that an override makes continental crust, stamps on the elevation grid, and reaches the elevation by regeneration, never directly.
- `vector-map`: "Coastline" agrees cell for cell with land as the elevation gives it.
- `zoom-detail`: "Detailed land and sea" agrees at level 0 with land as the elevation gives it.

## Impact

- **Changed code:**
  - `generation/steps/landMask.ts`: no `resolution` parameter; the grid comes from the height stage's parameters (`paramInputs: ['height']`, as the skeleton already does);
  - `generation/land.ts`: land from the elevation field, and the coast field's sign held to the elevation; the mask-plus-islands merge goes away;
  - `generation/steps/{coastline,flow,climate,water,rivers,biomes,biomeMap}.ts` and `detail/snapshot.ts`: read land through the new functions, on the elevation grid, with no mask resampling;
  - `model/world.ts`: new worlds no longer seed a mask resolution;
  - `model/applyEdit.ts`: no behaviour change, since the mask the override stamps is now on the elevation grid.
- **Unchanged:** plates and tectonics (region land states), the intra-plate relief and the skeleton (they read the mask, which is now on the elevation grid), and the islands field.
- **Interplay with in-flight changes:**
  - `physical-processes` (not started): its delta lobes become land because they raise ground above 0 m. Its delta of "Volcanic islands join the land" (a requirement since renamed "Islands join the land") should be dropped in favour of this change's requirement.
  - `spherical-grid` (not started): one resolution instead of two means a planet's mask and elevation share one cube-sphere grid.
  - The parameter panel reorganization (being explored, no change yet): "Mask resolution" disappears from its Quality topic.
- **Tests:** an invariant test that land from the elevation and the sign of the coast field agree cell for cell on default worlds of every size, with islands on and off; the coastline and zoom-detail tests rebased on that land; override tests on the elevation grid; expected values that pin default-world output updated where the mask's grid moves.
