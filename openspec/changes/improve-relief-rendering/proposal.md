# Proposal

## Why

The relief map looks noisy and regular, and its shading looks odd. Fine relief adds noise octaves of equal slope, so the finest octaves dominate the shading and every zoom shows the same crumpled texture. Nothing in the fine relief follows the world's drainage: rivers cross it at random. The shading reuses the far-zoom image's settings at every zoom: one light, slope per degree, a fixed ×155 exaggeration. A comparison board of the alternatives (Actual, A+B, A+B+C+D, river-guided valleys, Tanaka) showed that the fixes below make the relief readable and give it structure.

## What Changes

- **Fine relief with a redder spectrum**: each added octave weighs less than half the one before. The slope then converges as one zooms in, instead of every octave adding as much slope as the last.
- **River-guided valleys**: at close zoom, detailed elevation is carved along the world's stored river lines.
  - Valleys are wider and deeper with stream order: V-shaped for small streams, flat-floored for large rivers.
  - Fine relief is calmed on valley floors.
  - Carving never takes the ground below 30% of its height, and fades in over the first levels of detail, so the far/close switch shows no jump.
- **Soft ridges in mountains**: on rough ground the broad added octaves lean towards rounded ridges.
- **Smooth relief amplitude**: the field bounding how much fine relief a place can take is sampled with a C2 cubic B-spline instead of bilinearly. Its creases along stored cell lines no longer show in the shading.
- **Cartographic hillshading of the relief map**:
  - slope measured in metres;
  - vertical exaggeration that decreases as one zooms in;
  - light from four weighted directions around the north-west;
  - gentle slope darkening;
  - flat ground keeps its exact elevation colour.
- **Illuminated (Tanaka) contours as a contour style**: next to the contour interval, a style choice switches contours between plain and illuminated lines.
  - Illuminated lines are light where the slope faces the light and dark where it turns away, wider the more it does.
  - Contours of both styles are traced from generalised elevation: relief two levels of detail coarser, still locked to the detailed coast. Lines stay clean and never cross the coast.
- **Out of scope:**
  - Detailed river meanders (rivers and valleys follow the stored river lines as they are) are deferred to a later change.
  - Slope-damped "erosion" noise and domain warping, tried on the board, are dropped.
  - The terrain shading of other field maps (temperature, moisture, ...) is unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `zoom-detail`: "Detailed elevation agrees with the coast" changes:
  - a redder spectrum;
  - river-guided valleys and soft mountain ridges;
  - a bound that allows valleys to cut below the fine-relief amplitude.
- `map-view`: "Relief drawn from elevation tiles" drops "hillshaded as before" for cartographic shading. "Layers menu on the map" gains the contour style.
- `vector-map`: "Contour lines are a view" gains the plain/illuminated style and generalised tracing.

## Impact

- **Detail model**:
  - `src/lib/world/detail/detail.ts`: spectrum, valleys, ridges, amplitude sampling, generalised elevation.
  - `src/lib/world/detail/snapshot.ts`: river lines and stream orders join the snapshot. They are data the world already stores, so nothing new is serialized.
  - `src/lib/world/detail/bicubic.ts`: a B-spline sampler.
- **Rendering**:
  - `src/lib/rendering/tiles/reliefTile.ts` and `src/lib/rendering/fieldImage.ts`: a new shading function for relief tiles. The far-zoom field images keep theirs.
  - `src/lib/rendering/tiles/vectorTile.ts` and `src/lib/rendering/contours.ts`: generalised contours, lines split by illumination with a `facing` property.
- **Editor**: `MapLayers.svelte`, `editorStore.svelte.ts` (contour style in the view state) and `MapView.svelte` (contour paint per style).
- **Performance**: valley carving adds a nearest-river query per sample. Each tile pre-selects the river segments that reach it, to stay within the 50 ms tile budget measured by add-zoom-detail.
- **Tests**: new unit tests in `zoomDetail.test.ts`, `tiles.test.ts` and the contour tests; e2e for the contour style. The far-zoom look changes, so screenshot-based checks, if any, need a new baseline.
- No dependency changes. No world format change.
