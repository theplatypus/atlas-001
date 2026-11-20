# Proposal

## Why

Since stored-erosion, rivers carve their valleys, but high ranges still lack what most defines them: the broad, flat-floored valleys glaciers dig. Rivers alone cut narrow V-shaped valleys, one stored cell wide. They also drain every basin, so mountain lakes have all but gone: on three test worlds, lakes above 1000 m fell from 2–6 to 0–1. In ranges like the Alps, the big valleys are glacial troughs, and the big lakes (Geneva, Como, Garda) fill the basins the ice overdeepened.

This is the second change on the `organic-elevation` branch, after `stored-erosion` (archived). Relief inside plates (`intraplate-relief`) and gullies at close zoom (`erosion-noise`) follow. Making the 3D exaggeration automatic is a separate change.

## What Changes

- **Glaciers carve the high ranges.**
  - After the rivers' erosion, the height stage lets ice gather above the snowline and flow down the valleys the water took, melting away below it.
  - The more ice runs down a valley, the more it lowers its floor, by hundreds of metres in the largest.
- **Troughs at close zoom.**
  - A trough's broad, flat floor (U-shaped rather than the rivers' V) is a few kilometres wide, narrower than a stored cell of about 26 km.
  - So close-zoom detail draws it: where glaciers ran, the valleys detail carves along the stored rivers become wider troughs with flat floors and steep walls.
  - Detail works out where glaciers ran from the stored elevation and the snowline, so nothing new is saved.
- **Ice digs basins, and basins hold lakes.**
  - Unlike a river, ice can carve below the point where its valley leaves, deepest where most ice flows.
  - Behind the lip where the glacier ended it leaves basins, which the water stage then fills into lakes as it fills any basin.
  - At the stored scale these are great lakes in and at the foot of glaciated ranges, like Geneva, Como or Garda, often at a few hundred metres. Small cirque lakes are finer than a stored cell.
- **The snowline follows latitude.**
  - The climate is computed after the elevation, so the height stage cannot use it.
  - The snowline is the one the detail model already uses without a climate: about 600 m at the poles, rising to 5200 m at the equator. Only ranges reaching above it are glaciated.
- **The same guarantees as erosion:**
  - land only lowers, stays above the sea and keeps its coast;
  - the sea floor is untouched;
  - summits stay within a tenth of the maximum elevation, and lowlands are not touched.
- **One new height parameter, "Glaciation"**, from 0 (none) upwards.
  - New worlds have it on.
  - Worlds saved without it load with 0, as for erosion.
- **Nothing new is saved.** The glaciated field is the stored elevation.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `terrain`: a new requirement: glaciers deepen valleys and dig basins in ranges above the snowline, only lowering land, with lakes left in their basins.
- `zoom-detail`: "Detailed elevation agrees with the coast": where glaciers ran, valleys carved at close zoom are troughs with broad flat floors.

## Impact

- **Code:**
  - `src/lib/world/generation/height/`: a glacial pass after fluvial erosion in the height kernel, reusing the routing erosion uses;
  - the height step's parameter and help;
  - the load migration in `serializer.ts`;
  - `src/lib/world/detail/valleys.ts` and `detail.ts`: trough profiles for glaciated valleys, with the glaciation strength in the detail snapshot.
- **Downstream stages** see deeper, wider valleys and new basins. The water stage turns basins into lakes by its existing rules: at least 3 cells and 8 m deep, after its sill cut. Rivers, lakes, climate and biomes move with the new valleys.
- **Lake sizes:** at the stored scale, a lake covers at least three cells of about 26 km. These are great glacial lakes, not cirque tarns, which would be the close-zoom detail's.
- **Performance:** a few more routings in the height worker. The design sets budgets.
- **Tests:** terrain unit tests for the new scenarios, the existing suites, and before and after screenshots.
- **Not affected:** the land mask and coast (no fjords), plates and tectonics, the flow and water stages' code, and the document format.
- **Out of scope:**
  - glacier ice as a map layer or field (the climate's ice biome still marks where ice lies);
  - moraines and other deposition;
  - fjords, which would move the coast;
  - a snowline from the climate.
