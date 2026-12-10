# Proposal

## Why

Mountains still look synthetic. A stored cell is about 26 km wide at every world size, and a whole alpine valley system fits in two or three of them. Today a range is tectonic uplift times ridged noise, worn down on that 26 km grid, so nothing places a crest line or a valley tree. Close zoom then makes up the missing structure with noise and carves valleys around river lines that follow the coarse grid's steps. The mountain-lab experiment shows what works: ridges and a connected valley tree come first, each valley has its own profile, floor and walls, and erosion only finishes the surface. This change builds the world's mountains that way, at every scale, with ridges and valleys the user can edit.

## What Changes

- **A relief skeleton stage**, `skeleton`, between intra-plate relief and height:
  - it scatters points densely over mountainous ground (tectonic belts, old ranges, hotspot volcanoes) and sparsely elsewhere;
  - it lets uplift raise them and stream-power erosion wear them until a drainage network and its divides emerge;
  - erosion runs more easily along a belt's strike than across it, so trunk valleys run along ranges and tributaries cut across them;
  - it stores the result as a **valley tree** (anchors, bed elevations, drainage areas) and **ridge curves** (anchors, crest elevations).

  "Erosion" and "Glaciation" move to this stage. Glaciers become part of the valley profiles and cross-sections: overdeepened beds and U-shaped troughs.

- **Mountain elevation is computed from the skeleton**, using the lab's model generalised to world units:
  - Catmull–Rom curves bent by seeded noise between fixed anchors;
  - a high surface interpolated from the ridge crests;
  - each valley carving that same high surface with its floor, two independently shaped walls with spurs, and a wandering inner channel.

  The stored height is this function, filtered to the stored grid, and close zoom samples the same function more finely, so valleys agree at every scale. Plains keep today's noise relief.

- **Close zoom in mountains** moves from the stored field to the skeleton's elevation as the level rises. It adds finer tributaries grown from the stored tree with the seed. At deep levels a finishing erosion pass runs with the valley floors held fixed, computed in deterministic overlapping blocks and never saved.
- **Rivers follow the valleys.** The flow stage burns the skeleton's valleys into its routing, so mountain water drains down them. Mountain river reaches take the valley's inner-channel line instead of a smoothed cell path with added meanders.
- **Ridges and valleys can be edited**:
  - drag a ridge or valley anchor, including a confluence, which moves every tributary mouth on it;
  - remove a valley together with everything upstream of it.

  Edits are replayed after the skeleton stage, like hotspot edits. A "Relief skeleton" handle kind and an inspector entry come with them.

- **The lab is ported exactly** as a reference: a TypeScript implementation that reproduces the experiment's heightmap bit for bit against its SHA-256 hash, plus a dev page that renders it. Every later step is calibrated against it.
- **A generation-time budget**, checked by a benchmark script over the three presets:
  - region full pipeline at most 1 s;
  - continent at most 2 s;
  - planet at most 5 s.

  The planet takes 10.1 s today, about 4.3 s of it in stages this change does not otherwise touch (land mask, tectonics, climate, biome map, relief tracing). Meeting the planet budget therefore includes a profiling and optimisation pass over those stages.

- **BREAKING:**
  - every world gets new mountain relief and new mountain rivers when regenerated;
  - the height stage loses its erosion and glaciation passes;
  - saved erosion and glaciation values move to the skeleton stage on load.

  River node and lake identifiers in mountains change.

- **Not in this change**, deliberately:
  - drawing new ridges or valleys by hand (move and remove only);
  - editing a valley's profile or width directly;
  - the skeleton over plains, where grid routing still decides the drainage;
  - incremental regeneration after a skeleton edit.

## Capabilities

### New Capabilities

- `relief-skeleton`:
  - the skeleton stage: point density, uplift-driven stream power, strike-aligned valleys;
  - the valley tree and ridge curves with their invariants;
  - glacial profiles;
  - the elevation model computed from the skeleton;
  - the exact mountain-lab reference.

### Modified Capabilities

- `terrain`:
  - mountains, old ranges and volcanoes on land are built through the skeleton;
  - the height stage's stream-power erosion and glacier passes are removed, replaced by the skeleton's.
- `zoom-detail`:
  - mountain detail comes from the skeleton's elevation, with level-of-detail tributaries and block-wise finishing erosion;
  - the noise "stored valleys" calm and the river-line carving are replaced.
- `hydrology`: flow routing follows skeleton valleys.
- `rivers`: mountain reaches follow their valley's channel and are not meandered.
- `generation-pipeline`:
  - the stage list gains the relief skeleton;
  - a generation-time budget with a benchmark.
- `world-edits`: moving skeleton anchors and removing valleys.
- `world-model`: identifiers for skeleton anchors, valleys and ridges.
- `map-interaction`: a "Relief skeleton" kind of handle.
- `map-view`: the skeleton stage's view.
- `graph-inspector`: valley and ridge inspection, with valley removal.

## Impact

- **New code:**
  - `src/lib/world/skeleton/`:
    - the lab port and its curve, profile and carve primitives;
    - the adaptive point set and stream-power solver;
    - tree and ridge extraction;
    - the elevation evaluator with its spatial index;
    - level-of-detail tributaries;
    - block erosion;
  - `steps/skeleton.ts`;
  - a dev route `src/routes/lab/`;
  - `scripts/bench.ts` and an `npm run bench` script.
- **Changed code:**
  - `height/computeHeight.ts`, `height/types.ts`, `steps/height.ts` and the worker: the skeleton is sampled in mountains, and `erosion.ts` and `glaciation.ts` are retired from the height kernel;
  - `flow/computeFlow.ts` and `steps/flow.ts`: valley burning;
  - `steps/rivers.ts`: valley geometry in mountains;
  - `detail/snapshot.ts`, `detail/detail.ts` and `detail/valleys.ts`: mountain detail from the skeleton;
  - `model/edits.ts`, `applyEdit.ts`, `ids.ts` and `types.ts`;
  - `serializer.ts`: parameter migration;
  - `pipeline/registry.ts`;
  - the editor: handles, views and inspector;
  - the stages the planet budget shows to be slow.
- **Documents:** two new graphs, valleys and ridges. They are expected in the tens of thousands of anchors for a region and capped for a planet, which is small next to a planet's stored fields.
- **Tests:**
  - the lab hash test;
  - skeleton invariants;
  - evaluator scale agreement;
  - burning and river geometry;
  - edit replay;
  - the benchmark thresholds;
  - adapted terrain, zoom-detail and hydrology scenarios;
  - an e2e test for dragging a valley anchor.
- **Superseded:** the empty `add-alpine-valley-detail` change, which only refined close zoom and is folded into this one.
