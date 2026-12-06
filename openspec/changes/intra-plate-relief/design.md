# Design

## Context

The pipeline runs `landMask -> plates -> tectonics -> height`. Four facts about the current code shape this design:

- **The uplift field.** `tectonics` writes `FIELD_TECTONICS`, roughly -1 to 1, and leaves it at zero beyond three belt widths of a boundary.
- **How height uses uplift.** `computeHeight` sharpens positive uplift into `core` and scales it by `mountainRange = maxElevation - baseRelief`. Anything fed through the uplift field is therefore pushed towards the maximum elevation.
- **Plates are rotations.** Each plate carries an Euler `pole` and a `rotationRate` in degrees per million years (`plates.ts`). `plateVelocity` is the cross product of that rotation with the position.
- **The land mask comes first.** It is decided before the plates, and every later stage trusts it. This change therefore never adds or removes land (see proposal, "Not in this change").

`growPlates` and `pickSeeds` in `plates.ts` already grow plates from region seeds over the adjacency graph. Their per-edge jitter is `hashString(edge)` with no seed, so two growths from different seeds still share it.

## Goals / Non-Goals

**Goals:**

- Hotspot tracks that are exactly the trajectory of the plate's own rotation, so editing a plate's motion reshapes them for free.
- Sutures that look like old orogens: broad, rounded, discontinuous, crossing continents and staying out of active belts.
- Worlds generated before this change regenerate identically: same plates, same elevation.

**Non-Goals:**

- Moving hotspots relative to each other, or plates that change motion over time (no Hawaii-Emperor bend).
- Rendering volcanic cones finer than the stored grid: close-zoom detail draws what the stored field holds.
- A field layer for the intra-plate fields: the overlay lines and the relief map are enough to check them.

## Decisions

### A stage of its own, between tectonics and height

The new `intraplate` step reads the regions, the land mask, the plates and the tectonics artifact. It outputs `ARTIFACT_INTRAPLATE`:

- two fields, `FIELD_HOTSPOT_RELIEF` and `FIELD_SUTURE_RELIEF`, each 0 to 1 at the land mask's resolution (`FIELD_REGION_CELLS` grid);
- a `GRAPH_HOTSPOTS` graph;
- geometries under the `intraplate/` prefix.

The height step adds `ARTIFACT_INTRAPLATE` to its inputs.

- _Why:_ it keeps the uplift field's meaning and spec untouched. It shows in the pipeline panel with its own parameters, and it is where hotspot editing would replay later.
- _Alternative: inside `tectonics`._ Simpler wiring, but it mixes two very different kinds of relief in one step and one parameter list, and it would change what "uplift" means.
- _Alternative: rasterize in the height worker from the geometries,_ so no field is saved. Rejected: it moves distance transforms and plate growing into the worker, which only takes plain arrays, and the saving is two fields.

### Shapes as 0-1 fields, heights in metres on the height stage

The intra-plate stage outputs dimensionless shapes. The height stage gets the metres, as `hotspotRelief` (3000 m) and `ancientRelief` (1500 m), next to `baseRelief` and `maxElevation`. The shape parameters stay on the intra-plate stage:

| Parameter         | Default                       |
| ----------------- | ----------------------------- |
| `hotspotCount`    | derived from the world's size |
| `trackAge`        | 80 Myr                        |
| `olderPlateCount` | derived, like the plate count |
| `sutureWidth`     | 1.5 region spacings           |

- _Why:_ the heights sit with the other heights. The serializer's existing backfill loop (`['erosion', 'glaciation']`) just gains two keys, which is what makes an older world regenerate unchanged. The shapes stay meaningful in the map overlay whatever the heights are.

### Hotspot placement

The hotspots come from `context.rng.forStep('intraplate::hotspots')` alone, so plate edits never move them:

- **Spread.** Points are drawn uniformly on the sphere within the extent (longitude uniform, sine of latitude uniform). A draw closer than `0.5 * sqrt(area / count)` degrees of arc to a hotspot already taken is rejected. After a bounded number of tries the closest-spaced candidate is accepted anyway, so the count is always met.
- **Ids.** Hotspots are numbered in draw order, `hs_g0001` onwards, reproducible from the seed like generated control points.
- **Default count.** `defaultHotspotCountFor(extent) = clamp(round(18 * share^0.6), 1, 24)`, where `share` is the extent's area over the globe's. That gives a region about 3, a continent 6 and a planet 18. `model/world.ts` sets it at world creation, together with `olderPlateCount = defaultPlateCountFor(extent)`.
- **Attributes.** Each hotspot node records `position`, `plate` (from `FIELD_REGION_CELLS` -> region -> plate), `land` (from the mask), its track's `geometryId` and `trackLength` in km.

### Tracks as the plate's rotation

A volcano formed `t` Myr ago at hotspot `H` has since been carried by its plate's rotation through `rotationRate * t` degrees about `pole`. So the track is `R(pole, +rotationRate * t) . H` for `t` in `[0, trackAge]`.

- It is sampled every quarter of a region spacing of arc, using the same unit-vector maths as `plateVelocity` (Rodrigues' rotation).
- Sampling stops at the first point whose cell is on another plate or outside a bounded world.
- The direction and the length in the spec come straight from the geometry: the derivative at `t = 0` is `plateVelocity(H)`, and the arc length is speed times age.
- On a planet, the polyline is split where it crosses the antimeridian, for the map.

### Hotspot relief shape

Each hotspot gets its own random stream, `intraplate::hotspot::<id>`, which spaces its volcanoes:

- **The swell.** A Gaussian of radius `1.2 * spacing` around `H`, peaking at 0.35. (Calibration: at `2 * spacing` the swells of a few hotspots nearly doubled the median land elevation; at 1.2 the swell still reaches about 400 km on a region.)
- **The volcanoes.** The active one sits at `H` with amplitude 1. Older ones follow along the track at gaps of `[0.8, 1.6] * coneRadius`. A volcano of age `t` has amplitude `(1 - 0.75 * sqrt(t / trackAge)) * jitter[0.7, 1]`, a √age subsidence.
- **The cone.** Each volcano is a Gaussian with `coneRadius = max(0.35 * spacing, 1.5 cells)`, so even at planet scale a cone covers a few cells and survives resampling.
- **Combining.** Volcanoes and swells combine by maximum, not sum, so overlapping cones or two nearby hotspots never exceed 1.
- **Cost.** Shapes are drawn by splatting each Gaussian within 2.5 radii, which is cheap: a few hundred splats at most.

### Older plates and sutures

`growPlates` and `pickSeeds` are exported.

- **Salted jitter.** `growPlates` takes an optional `salt` mixed into the edge hash. The plates stage passes none, so the hash, and today's plates, are unchanged. The intra-plate stage passes `intraplate::older`.
- **Growth.** The older plates grow with `coastAffinity = 0` and seeds from `context.rng.forStep('intraplate::older')`.
- **Suture cells.** These are cells with a 4-neighbour on another older plate, found exactly as `tectonics` finds boundary cells. Their distance comes from `chamferNearest`.
- **Relief.** `exp(-(d / (0.85 * W))^2)` with `W = sutureWidth * spacing`, which keeps more than half the peak at `W / 2`. It is then:
  - multiplied by a massif factor `smoothstep(0.5, 0.75, toUnit(fbm))` from a surface-noise channel at about `1 / (3 * spacing)`, read at the suture cell the distance comes from, which leaves real gaps along the line (calibration: 0.35 to 0.65 put a fifth to a third of the land under old ranges; 0.5 to 0.75 gives about an eighth);
  - faded by `1 - smoothstep(0.08, 0.25, |uplift|)` read from `FIELD_TECTONICS`, so a suture dies out where an active belt takes over;
  - zeroed on sea cells of the mask.
- **Lines for the map.** Sutures are the shared borders (`sharedRuns`, as in `tectonics`) between regions on different older plates. A run is kept where its midpoint lies on land and the fade there is above one half. They are stored as one MultiLineString, `intraplate/sutures`.

### Building relief in `computeHeight`

Both fields are resampled bilinearly to the height grid, like the uplift field. With `share = rangeShare` (the existing `smoothstep(0, 0.5, tectonicWeight)`), the land branch adds, after the mountain term and before the ceiling:

- `hotspotRelief * share * hot * steep`;
- `ancientRelief * share * suture * (0.75 + 0.25 * rolling) * steep`.

Rounded crests come from the rolling fBm, not the ridged one.

The province floor first planned for sutures (raising `province` so terracing would not flatten old ranges into treads) was dropped: raising the province also changes the upland and the terraces under it, and could lower ground, which breaks "only raises". Old ranges are laid on after terracing instead, so their slopes are smooth either way. One consequence: the terracing unit test, whose margin on HEAD was already thin, now runs with both heights at 0, since a worn range across a terrace tilts its treads. The river meander test likewise runs with both heights at 0, its margin on seed `meander` being too thin for relief that moves a few reaches. The zoom-detail plains test does too: its fixture holds exact elevations recorded on worlds made before intra-plate relief.

At sea, `value += hotspotRelief * share * hot * offshore`, before the existing `Math.min(value, -5 * offshore)`, so a seamount never breaks the surface.

Everything is `>= 0`, so ground is only raised, the mask still decides land, and `tectonicWeight = 0` adds nothing. Both heights read as `params.hotspotRelief ?? 0` and `params.ancientRelief ?? 0`.

### The map overlay

`MapViewSettings` gains `showIntraplate` (default off) and a "Hotspots and sutures" checkbox after "Plate boundaries" in `MapLayers.svelte`. A new `intraplateToGeoJSON(world)` in `rendering/geojson.ts` emits:

- hotspot points (`part: 'hotspot'`, with `land`);
- track lines (`part: 'track'`);
- suture lines (`part: 'suture'`).

`MapView.svelte` draws them as a circle layer and two line layers: tracks in a warm colour; sutures in a pale sand colour, dashed (a muted brown was lost against the relief shading). `STEP_VIEWS.intraplate` is `{ showIntraplate: true, showPlates: true, handles: 'plates', showContours: false, showRivers: false, showLakes: false }` over the default relief.

## Risks / Trade-offs

- **[Cones smear when resampled]** The land mask grid and the height grid differ, and bilinear resampling flattens narrow peaks. → The cone radius is at least 1.5 cells. The "volcano stands on a plain" scenario is tested at the default resolution of each preset.
- **[Changing `growPlates` changes today's plates]** → The salt defaults to none and leaves the hash exactly as it is. A unit test checks that the plates of a fixed seed are unchanged.
- **[Sutures look polygonal]** They follow region borders. → The Gaussian profile spreads over more than a region spacing, and the massif factor breaks the line up. Only the overlay shows the polygonal lines.
- **[Tracks cut short in small worlds]** In a region-sized world, a 4,000 km track often leaves the world or the plate. → Accepted: it is what a window onto a bigger world looks like. The track-length scenario is tested on a planet.
- **[Larger documents]** Two more fields at the land mask's resolution. → Accepted. The `tectonics` field already sets the precedent, and recomputing them would drag plate growth into the worker.
- **[Erosion wears volcanoes]** Rivers and glaciers lower cones and old ranges. → Intended, as old ranges should be worn. The volcano scenario fixes erosion and glaciation at 0, and the suture scenario compares like with like.

## Migration Plan

- `serializer.ts` backfills `hotspotRelief` and `ancientRelief` as 0 in a document's height parameters when absent, alongside erosion and glaciation. An older world therefore regenerates with the same elevation.
- An older document has no `intraplate` artifact. It reads as missing and is computed on the next run, at the step's default shape parameters. That is harmless, since both heights are 0.
- The plates stage's output is unchanged: the salt is absent.
- Rollback is removing the step. The world-model spec already requires that loading a world saved with a stage that no longer exists succeeds.

## Open Questions

- The exact overlay colours, and whether tracks fade with age, can be settled while implementing without touching the specs.
- Whether the inspector should name the nearest hotspot or suture under the cursor, as it does the uplift, is a possible follow-up.
