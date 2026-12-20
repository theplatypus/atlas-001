# Proposal

## Why

Generated coasts are too clean. Land is decided region by region, so the only islands a world gets are whole land regions left alone in the sea and the hotspot chains in the open ocean. Rugged coasts never break up into archipelagos the way the Aegean, Dalmatia or western Scotland do. Ocean-ocean subduction already raises island arcs in the uplift field, but the height stage deliberately keeps them below the sea, so there is no Aleutians or Lesser Antilles either. Volcanic islands already gave every stage after the height a path for land that is not in the mask, so both kinds of islands can now be added without touching regions or the mask.

## What Changes

- **Coastal islands from drowned relief.**
  - **Where:** near a coast, the sea floor carries the relief of the land beside it, as a drowned landscape would, and its hills break the surface where they are high enough. A new "Coastal islands" amount on the height stage, from 0 to 1, sets how much.
  - **Rugged coasts break up:** the islands follow the ground: many where the province is rough or an active belt raises the land, few or none along calm plains coasts. They thin out away from the shore and stop within a band over the inner shelf.
  - **A channel to the mainland:** no coastal island touches the land mask's land, so the mask's coast never moves and an island is an island, not a bump on the shore.
  - **Scale:** the drowned relief is the terrain's own noise, defined per unit of world, so a finer grid draws more of the same islands rather than different ones. Islands under two height cells stay shoals, as volcanic islands do.
- **Island arcs.**
  - **Where:** on the overriding plate of an ocean-ocean convergent boundary, behind the trench, the tectonics stage raises separate arc volcanoes, spaced irregularly along the boundary, as an arc relief field beside the uplift field.
  - **Breaking the surface:** a new "Arc volcanoes" height on the height stage, in metres, sets them on the sea floor. With "Volcanic islands" on, an arc volcano taller than the water is deep rises into an island, as a hotspot volcano does; over a deep floor it stays a seamount. At 0 there are no arc volcanoes.
- **Islands remember where they came from.** The islands field records each island's origin: hotspot, arc or coastal. Every stage downstream keeps treating any island as land, whatever its origin. The hotspot inspector counts only islands its hotspot raised.
- **New defaults apply to every world.** Backward compatibility is not a goal: a saved world takes the new parameters' defaults when it regenerates, so its sea floor and islands change. No parameter backfill is added.
- **Not in this change**, deliberately:
  - continental islands cut off by a strait (the `add-continental-islands` change);
  - barrier islands, delta islands (the `physical-processes` change's lobes), atolls and coral reefs;
  - fjords and skerries carved by glaciers, and islets finer than a height cell appearing only at close zoom;
  - editing arcs or islands by hand;
  - islands shaping regions, plates or the region land/sea tint.

## Capabilities

### New Capabilities

None. Coastal and arc islands extend the terrain and the land, and arc volcanoes extend the tectonics.

### Modified Capabilities

- `terrain`:
  - a new requirement for coastal islands from drowned relief, set by "Coastal islands";
  - "Volcanic islands" covers arc volcanoes as well as hotspot ones, and the islands field records each island's origin;
  - the sea floor requirement admits drowned relief and arc volcanoes, and no longer says that only hotspots make islands.
- `plate-tectonics`: the tectonics stage outputs an arc relief field of separate volcanoes on the overriding side of ocean-ocean convergent boundaries.
- `land-and-sea`: "Volcanic islands join the land" becomes islands of every origin joining the land. Regions, their land state and the mask stay unchanged.
- `vector-map`: the coastline is traced from the land potential and the islands of every origin.
- `zoom-detail`: detailed land agrees with the stored land including islands of every origin.

## Impact

- **Changed code:**
  - `generation/height/landTerrain.ts`: the drowned relief, from the terrain's own relief and province noise;
  - `generation/height/computeHeight.ts`: the half-resolution land grid reaching over the island band, drowned relief and arc volcanoes on the sea floor, the channel to the mainland, island origins;
  - `generation/height/types.ts`, `generation/steps/height.ts` and the height worker: the new parameters and the arc relief input;
  - `generation/steps/tectonics.ts`: the arc relief field;
  - the cone splatting (`Lattice`) in `generation/steps/intraplate.ts`, moved to a shared module so tectonics can use it;
  - `generation/land.ts`: islands of any origin, and the origin at a place;
  - `model/types.ts`: the arc relief field id and the island origin values;
  - `editor/components/GraphInspector.svelte`: a hotspot's island is one of hotspot origin.
- **Documents:** one more field, the arc relief, at the tectonics resolution. The islands field keeps its size and holds an origin per cell.
- **Interplay with in-flight changes:** `physical-processes` plans delta lobes as a field of their own fed through `land.ts`, the same path as islands. Whichever lands second merges into the other's `land.ts`. `spherical-grid` will move the new field to the cube-sphere with the rest.
- **Tests:** unit tests for drowned relief (rough coasts get islands, calm coasts few, none touching the mask's land, none past the band, none at 0) and for arcs (separate volcanoes on the overriding side only, islands over a shallow floor, none at 0). The land, coastline, detail and budget tests are extended or re-checked. Expected values that depend on the sea floor of default worlds are updated.
