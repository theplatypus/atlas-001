# Proposal

## Why

Away from plate boundaries the plates are flat: the uplift field is zero, and the only relief left is upland noise. So no world has a lone volcano standing on a plain, a chain of seamounts trailing across an ocean, or the worn-down old ranges (the Urals, the Appalachians, the Caledonides) that cross real continents far from any active boundary. The plates already carry everything needed to place them. Each plate rotates about an Euler pole, so a hotspot's track follows from the plate's motion. And re-growing an earlier set of plates gives the sutures where old ranges stand.

## What Changes

- A new **intra-plate** stage between tectonics and height, which produces:
  - **hotspots**: fixed points spread over the world, their number derived from its size like the plate count. Each hotspot's **track** is the arc its plate has carried past it over the last tens of millions of years: a small circle about the plate's Euler pole, ending where it leaves the plate. Editing a plate's motion bends its tracks.
  - **sutures**: the boundaries of a second, older set of plates grown from the regions with another seed and no coast affinity. Only the stretches lying on today's land and away from active belts are kept, broken into separate massifs.
  - two fields (hotspot relief and suture relief, each 0 to 1) and geometries (hotspot points, tracks, sutures) for the map.
- The **height** stage builds relief from those fields with two new heights in metres, independent of the maximum elevation and scaled by tectonic influence:
  - "Hotspot relief": a volcano with a broad swell at the active end of a track on land, older and lower volcanoes along the track, and seamounts at sea that shallow the floor but never break the surface.
  - "Ancient ranges": broad, rounded, already-worn ranges along sutures.
  - A world saved before this change regenerates exactly as it was made, as both heights are treated as 0.
- The **map** gets a "Hotspots and sutures" overlay, off by default and shown when the intra-plate stage is opened.
- Not in this change, deliberately:
  - hotspot islands rising above the sea: the land mask is decided before the plates, so a seamount stays a seamount;
  - editing hotspots by hand;
  - several generations of sutures;
  - intracratonic basins and failed rifts;
  - volcanic cones drawn by close-zoom detail.

## Capabilities

### New Capabilities

- `intraplate-relief`: the intra-plate stage. Covers placing the hotspots, tracing their tracks from the plates' rotations, growing the older plates, choosing the sutures, and the fields and geometries it outputs.

### Modified Capabilities

- `terrain`: mountains also rise from hotspots and sutures, not only from the uplift field. The sea floor is shallowed by seamounts. A new requirement covers how the two new heights build relief, and treats them as 0 in older worlds.
- `generation-pipeline`: the stage list gains the intra-plate stage between tectonics and height.
- `map-view`: the layers menu gains "Hotspots and sutures". The default view leaves it off, and opening the intra-plate stage shows it.
- `world-model`: the defaults derived from the world's size include the hotspot count.

## Impact

- **New code**: an intra-plate step in `src/lib/world/generation/steps/`, registered in `pipeline/registry.ts`, with new field, artifact and geometry ids in `model/types.ts`.
- **`plates.ts`**: plate growing and seed picking are exported for reuse. The per-edge jitter takes a salt, so the older plates do not follow the same easy paths as today's.
- **Height**: `HeightInput`, `HeightParams`, `computeHeight.ts` (land and sea branches) and `steps/height.ts` marshal two more fields and two parameters into the worker.
- **Serialization**: `serializer.ts` backfills the two new height parameters as 0 for older documents.
- **Editor**: `views.ts` (new overlay flag, intra-plate stage view), `MapLayers.svelte`, `MapView.svelte` and `rendering/geojson.ts` draw the overlay.
- **Defaults**: `model/world.ts` gets a hotspot count derived from the world's size.
- **Document size**: a saved world holds two more fields at the land mask's resolution.
- **Tests**: unit tests for tracks, sutures and the relief they build, and an e2e check that the overlay shows.
