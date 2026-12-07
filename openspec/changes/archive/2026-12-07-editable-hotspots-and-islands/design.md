# Design

## Context

See proposal.md for the motivation. What the code does today:

- **Placement.** `steps/intraplate.ts` places the hotspots itself, from `context.rng.forStep('intraplate::hotspots')`. A candidate is usable when it falls on a region cell, which every cell of the world is. The stage then writes `GRAPH_HOTSPOTS` with each hotspot's position, plate, land flag, track geometry, track length and volcano count.
- **Edits.** Edits are replayed after the stage that produced their target, and "generation stages SHALL NOT read the edit log". Control points show the pattern: a `controlPoints` stage, `add`/`move`/`removeControlPoint` edits targeting `ARTIFACT_CONTROL_POINTS`, and `cp_m####` ids from a monotonic counter in `metadata.counters`.
- **Seamounts.** At sea, `computeHeight` adds `hotspotRelief * rangeShare * hot * offshore` to the floor, then caps with `Math.min(value, -5 * offshore)`. The floor is `-maxDepth * offshore * (0.35 + 0.65 * basin)`, about −1,500 to −4,200 m beyond the shelf by default. A 3,000 m volcano would therefore clear the surface over shallow basins if the cap allowed it.
- **Land downstream.** Seven stages read `FIELD_LAND_MASK`, at the land mask's resolution, through two patterns:
  - a resampled 0/1 mask (`flow`, `water`, `climate`, `biomes`, and `rivers` by sampling);
  - the signed coast field `signedLandField(mask, landPotential)` (`coastline`, `biomeMap`).

  `detail/snapshot.ts` reads `FIELD_LAND_POTENTIAL` for the close-zoom coast. Inside the worker, erosion and glaciation route over `mask`, the land mask resampled to the height grid.

## Goals / Non-Goals

**Goals:**

- Hotspots editable through the existing edit machinery, with no stage reading the edit log.
- Existing worlds keep their hotspots and their elevation, bit for bit.
- Islands decided once, in the height stage, and seen identically by every later stage, the map and close-zoom detail.

**Non-Goals:**

- Islands feeding back into regions, the region land/sea tint or region elevation statistics. Islands are sub-region features.
- Undo beyond what the edit log already gives.
- A separate island height parameter. "Hotspot relief" and the sea depth decide.

## Decisions

### A `hotspots` stage owns placement; `intraplate` reads it

The new stage has id `hotspots` and label "Hotspots".

- **Wiring.** It reads `ARTIFACT_REGIONS`, for the region-cell lattice used as the usable test, and writes `ARTIFACT_HOTSPOTS = { graphs: [GRAPH_HOTSPOTS] }`. Its nodes are `{ position, manual }`.
- **Parameters.** It has one, `count` ("Hotspots"). `createWorld` sets it with `defaultHotspotCountFor`, and `intraplate` loses `hotspotCount`.
- **Same hotspots as today.** Placement keeps the `intraplate::hotspots` stream name, the same `placeHotspots` (moved into `hotspots.ts`) and the same usable test. A seed therefore gives the same `hs_g####` ids at the same positions as today.
- **Order.** It is registered just before `intraplate`, so the topological order runs it after tectonics. It does not read the plates, so editing a plate's motion does not dirty it.
- **What `intraplate` writes.** It reads `GRAPH_HOTSPOTS` and keeps per-hotspot results in a new graph, `GRAPH_HOTSPOT_TRACKS = 'hotspotTracks'`, keyed by hotspot id: plate, land, `trackGeometryId`, `trackLength`, `volcanoes`. The point geometries `intraplate/hotspot/<id>` and the track lines stay where they are.
- _Alternative: keep placement in `intraplate` and let it apply hotspot edits itself._ Rejected: it breaks the rule that stages do not read the log.
- _Alternative: replay edits onto the finished intra-plate output and patch the fields._ Rejected: a moved hotspot needs its whole track and relief recomputed, which is the stage's work, not an edit's.

### Hotspot edits mirror control points

`edits.ts` gains three edits, all with `target: ARTIFACT_HOTSPOTS`:

- `moveHotspot { hotspotId, x, y }`;
- `addHotspot { hotspotId, x, y }`;
- `removeHotspot { hotspotId }`.

How they behave:

- **Ids.** A hand-added hotspot gets `nextManualHotspotId` → `hs_m####`, from a `manualHotspot` counter in `IdCounters`.
- **Applying.** `applyEdit` edits `GRAPH_HOTSPOTS` in place, and returns `false` when a move or removal names a missing hotspot.
- **Clamping.** Positions go through the same clamp-inside-extent helper as control points.
- **Invalidation.** The store calls `invalidateDownstream(world, ARTIFACT_HOTSPOTS)`, which dirties `intraplate`, `height` and what follows, but not the plates.

### Editor

- **Handles.**
  - `MapViewSettings.handles` gains `'hotspots'`, and `MapLayers.svelte` adds "Hotspots" to the handles row between Plates and None.
  - In that mode the hotspot points get a `hotspot-handles` circle layer, drawn even when the overlay checkbox is off, as plate arrows come with plate handles.
- **Gestures.**
  - **Drag:** reuses the `dragging` machinery with a new kind, `'hotspot'`. The point follows mid-drag, and `moveHotspot` is recorded on release, tracked on the window.
  - **Shift-click:** in hotspot mode it records `addHotspot`; in any other mode it still adds a control point. MapLibre's box zoom is turned off: it took every shift-press and swallowed the click after it, so shift-click had stopped adding control points too.
  - **Click:** a click on a hotspot handle selects `{ kind: 'hotspot', id }`.
- **Views.** `STEP_VIEWS.hotspots` and `STEP_VIEWS.intraplate` are both `{ showIntraplate: true, showPlates: true, handles: 'hotspots', showContours: false, showRivers: false, showLakes: false }`.
- **Inspector.** `GraphInspector.svelte` gets a hotspot section that joins `GRAPH_HOTSPOTS` and `GRAPH_HOTSPOT_TRACKS`: id, lon/lat, plate, land or sea, island or seamount, track length, volcanoes, and a "Remove hotspot" button. A hotspot at sea counts as an island when `FIELD_ISLANDS` is set on its cell or one of the eight around it (`islandAt` in `land.ts`), since its island need not cover the very cell it lies in.
- **Overlay.** `intraplateToGeoJSON` reads the positions from `GRAPH_HOTSPOTS` and the rest from `GRAPH_HOTSPOT_TRACKS`.

### Islands emerge in `computeHeight`

`HeightParams` gains `hotspotIslands?: boolean`. Its spec is a boolean, "Volcanic islands", with help text. It defaults to `true` in the step defaults, and absent means `false`.

**At sea, with the switch on:**

1. `floor = Math.min(seaFloor, -5 * offshore)`: the existing floor and cap, without the hotspot.
2. `value = floor + hotspotRelief * rangeShare * hot * offshore`.
3. A cell with `value > 0` is an island candidate.

With the switch off, the sea branch stays byte for byte as it is today: hotspot added, then capped.

**After the main loop, before erosion:**

- Island candidates are labelled into 4-connected components. Components of fewer than 2 cells are set back to `-1` m, as shoals.
- What remains is the island mask, `islands: Uint8Array` at the height grid.
- Erosion and glaciation run with `mask` OR `islands`, so islands are worn like land. They already only lower land and keep land above sea level, which is what keeps islands standing.
- `HeightOutput` gains `islands`. The worker transfers it, and the height step writes it as `FIELD_ISLANDS = 'islands'` (0/1, at the height resolution) inside `ARTIFACT_HEIGHT`. When the switch is off, it writes an all-zero field: one representation, no special cases downstream.

_Alternative: decide islands in the intra-plate stage from the cone amplitude alone, as in "the young end of every chain"._ Rejected by the user in favour of letting the depth decide. It also cannot know the sea depth, which the height stage computes.

### One helper for "land" downstream

A new `generation/land.ts` holds two functions:

- `landMaskWithIslands(world, width, height): Float32Array`. It resamples `FIELD_LAND_MASK` and `FIELD_ISLANDS` (nearest) to the caller's grid and takes their maximum.
- `signedLandWithIslands(world): Float32Array`, at the land mask's grid. It takes `max(signedLandField(mask, potential), islandSigned)`, where `islandSigned` is the signed chamfer distance to the island coast (from `distanceField.ts`), measured in cells on the islands resampled to the mask grid, times 0.2: about the slope of the land potential across a continent's coast. The detail's coast noise then roughens an island's shore as it does a continent's, and can never drown an island cell.
- `landPotentialWithIslands(world)`: the land potential raised the same way, for close-zoom detail.

Changes to the readers:

- **The five mask readers** (`flow`, `water`, `climate`, `biomes`, `rivers`) call `landMaskWithIslands` instead of resampling the mask themselves.
- **`coastline` and `biomeMap`** call `signedLandWithIslands`.
- **`snapshot.ts`** gives the detail the island-augmented potential, so detailed land/sea and the "at least 1 m on land" lock see the islands.

All of these already depend on `ARTIFACT_HEIGHT`, so their declared inputs and dirtiness need no change.

_Alternative: overwrite `FIELD_LAND_MASK` with the islands._ Rejected: it belongs to the land mask stage, and editing it from height would break artifact ownership and the region land overrides that stamp it.

_Alternative: a `finalLand` field written by height and read everywhere._ Not chosen: it copies the whole mask into the height artifact, for only a few island cells.

### Loading older worlds

`serializer.ts` `deserialize` backfills three things:

- `hotspotIslands: false` in `stepParams.height` when absent;
- `counters.manualHotspot = 0` when absent;
- when `stepParams.hotspots` is absent and `stepParams.intraplate?.hotspotCount` is present, `stepParams.hotspots = { count: hotspotCount }`, and the stale key is deleted from `intraplate`.

An older document has no `hotspots` artifact, so it reads as missing. The next run computes it and dirties `intraplate`, and everything downstream regenerates to the same result.

## Risks / Trade-offs

- **[Islands on the shelf edge]** Near a coast, `offshore` scales the hotspot term down. An island may then emerge just off a continent, joined to it by shallows rather than land. → Accepted: it reads as a near-shore volcanic island. It cannot touch the mask's coast, because the term vanishes there.
- **[Islands vanish under erosion]** Erosion lowers land. → Erosion keeps land above sea level today: it never moves the coast. A unit test checks that every island cell is still above 0 after erosion and glaciation at 1.
- **[Region statistics see island heights]** Per-site aggregates in `computeHeight` take every cell of a region, sea included, so a sea region holding an island reports a positive maximum. → Accepted: the island does lie in that region, whose land state stays sea. Nothing reads a region's maximum to decide land.
- **[Coarse islands]** At the height resolution, an island is a few cells; on a planet a cell is about 26 km. → The two-cell minimum avoids speckle, and close-zoom detail smooths the shore. Small islands are accepted as a limit of the stored grid.
- **[Shift-click changes meaning]** In hotspot mode, shift-click no longer adds a control point. → Accepted: it follows the handle kind shown, and the spec says so.
- **[Many consumers touched]** Seven stages and the detail snapshot change. → One helper, and a test that every land/sea consumer agrees with `landMaskWithIslands` on a world with islands. The fixture round-trip proves nothing changes with the switch off.

## Migration Plan

- Backfills as above. Two fixtures check that older worlds regenerate unchanged:
  - the existing `world-before-intraplate.json`;
  - a new `world-before-hotspots.json`, saved by the current build (with intra-plate relief) and regenerated to an identical elevation, with no islands and the same hotspots.
- No rollback beyond reverting the change. Documents saved with the new build carry `hotspotIslands` and a `hotspots` stage, which an older build ignores as an unknown stage or parameter.
