# Proposal

## Why

A planet is still a flat longitude-latitude raster bent round a sphere, and it stops at 85°. That costs three things:

- **The poles are missing.** Each pole is an unmapped cap of about 5° radius. On the globe, MapLibre fills it by stretching the last row to the pole in streaks, and sea ice, rivers and contours stop at a hard circle.
- **Water has a false border.** Flow treats the top and bottom rows as outlets, so rivers drain off the edge of the map instead of across the pole.
- **Cells are uneven.** A cell is 26 km wide at the equator, 13 km at 60° and 2.3 km at 85°, for the same 26 km of height. Everything measured in cells is squeezed with them: the blurs that shape uplift, coasts, lakes and biomes are four times narrower east to west at 75° than at the equator. An eighth of the planet lies above 60°.

This change generates planets on a cube-sphere: six square faces whose cells are nearly equal, poles included. It is the last of three. `spherical-regions` gives a planet its spherical Voronoi diagram, and `planet-grid-interface` gives every stage one interface to the grid. Both come first.

## What Changes

- **A cube-sphere field grid for planets.**
  - 6 faces of N × N cells, with N a quarter of the grid resolution: 384 at the planet's default of 1536.
  - That is 884,736 cells against 1,113,600 today. Cells are 18 to 26 km across everywhere, and the largest holds at most 1.42 times the ground of the smallest, against 11.5 times today.
- **A planet covers the whole sphere.** Its extent becomes ±90°. Control points, regions, hotspots, the relief skeleton, land, climate, rivers and biomes all reach the poles.
- **No border on a planet.** Every land cell drains to the sea, a lake or a closed basin. Rivers, valleys, sediment and mountain belts cross the poles and the faces' edges without a break.
- **Shapes traced on the sphere.** Coast, relief bands, biomes and contours have no seam at a face's edge and close round the poles.
- **Views.** The globe shows the poles, drawn by a layer of its own above 85.05°. The flat map stays Web Mercator and stops at ±85.05°, its own limit.
- **Regions, continents and custom sizes are unchanged:** same grid, same output to the bit, same flat map.
- **A switch during the work.** Stages move one at a time behind a planet-grid switch, with fields converted between moved and unmoved stages. Today's planet stays the default until every stage has moved. Then the switch flips, and is removed.
- **BREAKING:**
  - New planets differ everywhere from the ones the same seed gave before.
  - Saved planets regenerate on the new grid when opened, against the usual rule that a saved world regenerates as it was made, because the old grid is gone:
    - they keep their seed, parameters, edit log, control points, and region and plate identifiers;
    - coast, elevation, climate and rivers change in detail;
    - river, lake and skeleton identifiers change, so edits that name one no longer find it. They are counted and reported on opening, and kept in the log.
  - The "Planet borders" setting of `spherical-regions` goes: a planet is always built on the sphere.
  - Builds from `planet-grid-interface` onwards refuse a planet saved by this one with a clear error. Older builds do not know that they cannot read it.
- **A "Latitude limit" setting** on the control points stage, 90 by default. A planet saved earlier opens with the 85 it stopped at, so its control points stay where they were, from a recipe too.
- **Not in this change:**
  - meeting the planet's 5 s budget, which is missed today. This change must not make it worse;
  - a spherical grid for bounded worlds;
  - cutting a region out of a planet to regenerate it finer;
  - picking or editing above 85.05°;
  - close-zoom detail above 85.05°, which no tile reaches;
  - moisture carried along true wind paths. The climate keeps its walk along parallels, on a raster of its own.

## Capabilities

### New Capabilities

None. The cube-sphere is part of `world-model`.

### Modified Capabilities

- `world-model`: a planet spans the whole sphere, on a cube-sphere grid, and planets saved earlier are upgraded.
- `regions`: control points and regions reach the poles, within a latitude limit that saved planets keep at 85. "Planet borders" goes.
- `land-and-sea`: land and sea reach the poles, and straits and islands are the same width in every direction.
- `plate-tectonics`: uplift is continuous over the poles and the faces' edges, and as wide on the ground at every latitude.
- `relief-skeleton`: the skeleton and its preliminary climate cover the whole planet.
- `terrain`: sediment and delta lobes cross the faces' edges.
- `hydrology`: a planet has no border, and both single and diffuse flow cross the poles and the faces' edges.
- `rivers`: rivers are continuous on the sphere, joins and deltas included.
- `climate`: temperature and rainfall reach the poles with no seam.
- `biomes`: every cell of a planet has a biome.
- `vector-map`: shapes traced on the sphere and closed round the poles.
- `zoom-detail`: detail read from the cube-sphere without seams.
- `map-view`: the globe shows the poles, and the flat map stops at ±85.05°.

`generation-pipeline` has no requirement change: the stages, their order and the time budgets stay.

## Impact

- **New code:**
  - `src/lib/world/fields/cubeSphere.ts`: the grid, its edge table and its padded faces;
  - `src/lib/world/fields/adapters.ts`: conversion between the two grids;
  - `src/lib/world/generation/vector/meshContour.ts`: contours over a mesh of cell centres;
  - `src/lib/rendering/polarCaps.ts`: the caps on the globe.
- **Changed code:** the grid-bound kernels, which `planet-grid-interface` will have put behind the interface:
  - blurs, distance sweeps, the region raster and contour tracing;
  - flow (single and diffuse), sediment and delta lobes, water and lakes;
  - the climate, on an auxiliary raster, for the climate stage and the skeleton's preliminary climate;
  - the skeleton's points, graph, evaluator and valley burning;
  - continental islands, coastal island cleaning and volcano shapes;
  - river joining, splitting and deltas, and the close-zoom rivers, lakes and valleys;
  - tiles, far-zoom images and `MapView.svelte`;
  - `model/world.ts` (`GLOBE_EXTENT`) and `serialization/migrate.ts`.
- **Files:** a field takes 3.5 MB in memory instead of 4.5 MB. A planet's `.world` file, 47 to 49 MB today against a limit of 50 MB, should lose about 7 MB.
- **Time:** expected to be neutral to slightly faster on a planet (design §12), checked against a baseline recorded when the work starts.
- **Order:** starts once `spherical-regions` and `planet-grid-interface` are archived. The spec texts here are written over theirs. Its MODIFIED requirements must be compared with the main specs again just before it is archived, as it takes long enough for them to move.
