# Proposal

## Why

Intra-plate relief left two things out on purpose. First, hotspots come from the seed alone, so a world's volcano chains cannot be put where the story needs them. Second, a hotspot at sea always stays a seamount, because the land mask is decided before the plates exist. So no world has a Hawaii or a Canary Islands: no chain of volcanic islands rising from the open ocean, young at one end and sinking into seamounts at the other.

## What Changes

- **Hotspots become their own stage**, `hotspots`, placed just before the intra-plate stage. It places them exactly where they are placed today, from the same seed stream, so an existing world keeps its hotspots. The "Hotspots" count moves to this stage. Hotspot edits are replayed after the stage, like control point edits, since stages do not read the edit log.
- **Hotspots can be edited by hand.** They are recorded as semantic edits that survive regeneration:
  - move: drag a hotspot on the map;
  - add: shift-click in hotspot handle mode, giving an `hs_m####` id;
  - remove: from the inspector.

  Editing a hotspot dirties the intra-plate relief, the height and what follows, never the plates or tectonics.

- **The map and the inspector:**
  - the handles setting gains "Hotspots", where hotspots can be dragged, added and clicked;
  - opening the hotspots or intra-plate stage uses those handles;
  - the inspector shows a hotspot (its plate, land or sea, island or seamount, track length, volcano count) and offers to remove it.
- **Volcanic islands.**
  - **Where:** a new "Volcanic islands" switch on the height stage, on by default, lets a hotspot volcano at sea rise above the sea where its cone, set on the sea floor, is taller than the water is deep. Volcanoes over shallow basins and at the young end of a chain become islands; old or deep ones stay seamounts. Islands too small to read, under two height cells, stay shoals just below the surface.
  - **As land:** the height stage outputs where the islands are, and every stage downstream treats them as land. The coastline draws their shores, flow and rivers drain them, and climate, lakes, biomes and the biome map cover them.
  - **What stays the same:** regions, region land state and the land mask itself are unchanged, and the islands lie in sea regions.
  - **BREAKING** (behaviour, not data): with the switch on, seamounts that came within a few metres of the surface are no longer held 5 m down, and those tall enough break it.
- **Older worlds regenerate as they were made.**
  - "Volcanic islands" is treated as off for any world saved without it.
  - The hotspot count of a world saved before this change moves into the new stage on load.
  - The new id counter starts at 0.

  A world saved with intra-plate relief therefore keeps the same hotspots and an identical elevation.

- **Not in this change**, deliberately:
  - editing a hotspot's strength or age;
  - islands from anything other than hotspots (island arcs, ridges);
  - islands shaping regions or the region land/sea tint;
  - atolls and guyots as distinct shapes.

## Capabilities

### New Capabilities

None. Hotspots stay in `intraplate-relief`, which gains the new stage and the editing.

### Modified Capabilities

- `intraplate-relief`:
  - hotspots are placed by their own stage and can be moved, added and removed;
  - the intra-plate stage reads them, and outputs per-hotspot track data, including whether each one is an island, beside the shared hotspot graph.
- `terrain`: hotspot volcanoes at sea may rise into islands. The "Volcanic islands" switch, the islands field and the sea floor rules around seamounts change.
- `land-and-sea`: land is the land mask plus hotspot islands for every stage after the height. Regions and the mask are unchanged.
- `vector-map`: the coastline agrees with the land including islands, not the mask alone.
- `zoom-detail`: detailed land and sea, and the coast, agree with the stored land including islands.
- `world-edits`: three new edits, move, add and remove a hotspot, replayed onto the hotspots, clamped inside the world, and dirtying only what follows.
- `map-interaction`: a "Hotspots" kind of handle; dragging, shift-click to add and click to select in that mode.
- `graph-inspector`: hotspot inspection with removal.
- `map-view`: the handles list gains "Hotspots", and the hotspots and intra-plate stages open with hotspot handles.
- `generation-pipeline`: the stage list gains `hotspots` between tectonics and intra-plate relief.
- `world-model`:
  - hotspot identifiers, `hs_g####` generated and `hs_m####` added by hand;
  - older documents load with the new counter and parameters backfilled.

## Impact

- **New code:**
  - `steps/hotspots.ts`, the stage;
  - a small `land.ts` helper, giving land with islands at any resolution and the signed coast field with islands.
- **Changed code:**
  - `steps/intraplate.ts`: it reads the hotspot graph instead of placing hotspots, and outputs a `hotspotTracks` graph;
  - `height/computeHeight.ts`, `height/types.ts`, `steps/height.ts` and the worker: island emergence and the islands field;
  - the seven stages reading `FIELD_LAND_MASK`: coastline, flow, water, rivers, climate, biomes, biome map;
  - `detail/snapshot.ts`;
  - `model/edits.ts`, `model/applyEdit.ts`, `model/ids.ts`, `model/types.ts`;
  - `serializer.ts`: parameter and counter backfills;
  - `pipeline/registry.ts`;
  - the editor: `views.ts`, `editorStore`, `MapLayers.svelte`, `MapView.svelte`, `GraphInspector.svelte`;
  - `rendering/geojson.ts`.
- **Documents:** one more small graph, `hotspotTracks`, and one islands field at the height resolution.
- **Tests:**
  - a fixture saved by the current version (intra-plate relief, no hotspots stage) must regenerate with an identical elevation;
  - new unit tests for edits, emergence and land with islands;
  - an e2e test for dragging, adding and removing hotspots.
