# Proposal

## Why

Close zoom details the coast, the relief and the region borders, but not the water. Rivers, lakes and sea ice are drawn from their stored lines at every zoom (`riversToGeoJSON`, `lakesToGeoJSON`, `seaIceToGeoJSON` in `MapView.svelte`). Up close this shows:

- a river mouth a few hundred metres off the detailed shore, inland or out at sea;
- outside the relief skeleton, a carved valley that follows the river's stored line, corners included, because `createValleys` carves along that line;
- a lake outline that does not match the ground around it, and sea ice that can lie over a detailed headland.

3D relief has two more gaps, both listed in the README's "Known simplifications":

- Lakes are flattened only in the elevation (DEM) tiles (`flattenLakes` in `demTile.ts`). The relief colours and shading, the contours and the pin still read the lake bed, and the detailed ground just outside a lake can dip below its level, leaving a step at the shore.
- The relief shading is baked into the relief tiles with its light from the north-west (`RELIEF_LIGHTS` in `fieldImage.ts`). On a turned 3D map the light comes from an odd side, often from below.

These are the last close-zoom gaps before the performance work, which comes after this change.

## What Changes

- **Detailed rivers.** At each level of detail a river reach is its stored line, smoothed through its stored vertices, plus finer meanders keyed by the reach. It still starts and ends on its nodes. Plains valleys are carved along this detailed line, with a narrow inner channel, so the river runs on the lowest ground of its valley. Where a reach runs down a relief skeleton valley it keeps its stored line, the valley's inner channel, as today.
- **Mouths on the detailed shore.** A river into the sea ends exactly where the detailed land potential crosses zero at that level. It is cut where it first reaches the detailed sea, or lengthened along its last segment until it reaches it. A river into a lake, and a lake's outflow, end and start on the lake's detailed shore.
- **Detailed lakes.** Each lake has a detailed shore at each level, like the coast: the stored lake cells, interpolated, plus finer octaves of shore noise, within one stored cell of the stored outline. Detailed elevation agrees with it: inside, the bed lies at least 1 m below the water level; outside and within 200 m of the shore, the ground stands at least 1 m above it. So the shore is where the detailed elevation crosses the lake's level, and no step is left.
- **Detailed sea ice.** Sea ice at close zoom is traced per tile from the stored ice cover and the detailed land potential. It never covers detailed land and meets the detailed shore exactly.
- **Lakes read alike everywhere.** Inside a detailed lake:
  - the DEM tiles lie flat at its level;
  - relief tiles keep the bed's colour, as the sea keeps its depth's, but are not shaded;
  - contours are not drawn;
  - the pin reports the water level and the depth below it.
- **Close-zoom water in tiles.** The vector tiles gain `rivers`, `lakes` and `seaIce` layers. The river, lake and sea-ice layers get close-zoom twins, as the coast and borders have. Clicking and selecting rivers works on them.
- **Light that follows the view in 3D.** While 3D relief is on, the shading comes from a MapLibre `hillshade` layer on the DEM tiles, its light anchored to the viewport: from the top-left of the screen, whatever the bearing. The relief tiles are then drawn unshaded, and so are the other maps' shade overlays. Turning the map rebuilds no tile. Illuminated contours follow the same light: tiles carry each stretch's slope direction, and the paint turns it with the bearing once a turn ends.
- **Unchanged:**
  - the flat map's cartographic shading, which keeps its light from the north-west (the flat map cannot be turned);
  - far zoom (level 0), where rivers, lakes and sea ice keep their stored lines;
  - saved worlds and export: detail stays a pure function of the saved world;
  - biome borders between biomes, which keep their stored lines (out of scope).

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `zoom-detail`: new requirements "Detailed rivers", "Detailed lakes" and "Detailed sea ice".
- `rivers`: "Ends drawn where water meets water" adds the detailed shore at close zoom.
- `vector-map`: "Close-zoom shapes as seamless tiles" adds rivers, lakes and sea ice. "Contour lines are a view" leaves lakes out and lets the illuminated style's light turn with the map.
- `terrain-3d`: "Water lies flat" uses the detailed lake shore and requires no step at it. New requirement "Light follows the view".
- `map-view`: "Relief drawn from elevation tiles" leaves lakes unshaded and splits the light between the flat map and 3D relief.
- `map-interaction`: "Draggable place pin" reports a lake's water level and the depth below it.

## Impact

- **Code:**
  - `src/lib/world/detail/`:
    - `snapshot.ts`: the lake field and the sea-ice cover as plain data;
    - `detail.ts`: `lakeAt`, `lakePotential`, `riverLines`, `seaIce`, and the elevation lock at lake shores;
    - `valleys.ts`: carving along detailed lines per level, an inner channel, and a bucket grid for `within`;
    - a new `rivers.ts` for detailed river lines.
  - `src/lib/rendering/tiles/`:
    - `vectorTile.ts`: `rivers`, `lakes` and `seaIce` layers, contours left out of lakes, slope direction on contour stretches;
    - `reliefTile.ts` and `demTile.ts`: the water surface from the detail rather than stored rings;
    - `tile.worker.ts`: no longer needs the stored lake rings.
  - `src/lib/rendering/facing.ts` and `contours.ts`: slope direction instead of a fixed north-west facing.
  - `src/lib/editor/components/MapView.svelte`: river, lake and sea-ice twins; a viewport-anchored hillshade layer in 3D relief; contour light following the bearing.
  - `src/lib/editor/describe.ts`: water level and depth for the pin.
- **Tests:** unit tests in `zoomDetail.test.ts`, `tiles.test.ts` and `terrain3d.test.ts`; e2e tests in `zoomDetail.spec.ts`, `terrain3d.spec.ts` and `vectors.spec.ts`. The tile budget test in `terrain3d.spec.ts` must keep passing.
- **Docs:** the README's close-zoom and display paragraphs and its "Known simplifications"; before and after screenshots under `docs/close-zoom-water/`.
- **Not affected:** generation, the saved document, the pipeline, far-zoom drawing of rivers and lakes.
