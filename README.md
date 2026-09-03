# atlas-001

Interactive, graph-first procedural world generator.

Milestone A - interactive graph geography: control points, Voronoi regions,
region adjacency graph, dual map/graph inspection, pipeline invalidation and
world serialization.

Milestone B - procedural physical world: land/ocean classification, elevation
field, elevation raster rendering with hillshade, and off-thread field
generation in a Web Worker.

```bash
npm install
npm run dev        # editor on http://localhost:5173
npm test           # unit tests (vitest)
npm run test:e2e   # end-to-end tests (playwright)
npm run check      # svelte-check, TypeScript strict
npm run lint       # eslint + prettier
```

## Layout

```
src/lib/world/          canonical world model - no UI, no MapLibre, no Svelte
  model/                ids, extents, metadata, edits, world factory
  graph/                GraphStore (graphology) - relational structure
  geometry/             GeometryStore - polygons/lines/points by id
  fields/               FieldStore + ScalarField - continuous data (TypedArrays)
  pipeline/             steps, patches, runner, invalidation, provenance
  generation/           deterministic RNG, noise, sampling, generation steps
    height/             the height kernel and its worker boundary
  serialization/        WorldSerializer (JSON today, swappable)

src/lib/rendering/      export adapters (world -> GeoJSON, field -> raster)
src/lib/editor/         Svelte stores and components
```

## Architectural invariants

These are enforced by review, by the type system and by tests:

- **No `Math.random()`.** Every stream comes from `RngSource`, namespaced as
  `worldSeed::step[::entityId]`.
- **Rendering is never canonical.** No MapLibre object is stored in the world;
  `src/lib/world` imports neither `maplibre-gl` nor `svelte`.
- **Steps return patches.** A `GenerationStep` receives a `ReadonlyWorld` and
  returns a `WorldPatch`; `applyPatch` is the only mutator.
- **Stable ids.** `cp_g####` for generated control points (reproducible from the
  seed), `cp_m####` for hand-added ones, `rg_*` derived from the source control
  point, `adj_*` for adjacency edges. Nothing is keyed by array position.
  graphology's auto-generated edge keys come from a process-global counter, so
  the region step assigns its own keys.
- **Continuous data is never a graph.** `ScalarField` holds a `Float32Array`.
- **Edits are semantic and replayable.** The pipeline replays the edit log onto
  freshly generated artifacts, so generation code knows nothing about editing.

## Pipeline

```
controlPoints ──► regions ──► landMask ──► height
```

`landMask` classifies regions and rasterises a low-resolution mask; `height`
turns that mask into an elevation field and per-region elevation statistics.

Each artifact carries a state: `missing`, `valid`, `dirty`, `computing`,
`error`, `overridden`. Moving a control point leaves `controlPoints` valid and
marks `regions` dirty; nothing recomputes until the user asks (or enables live
update). Every run records provenance: duration, parameter hash, input and
output hashes, entity counts.

## Editor interactions

- "Generate new world" discards the current world and runs the whole pipeline on
  the seed in the box. It always rebuilds, so it doubles as a reset.
- "Auto-regenerate after edits" (on by default) re-runs the stale stages when an
  edit lands - on drag end, never mid-drag. Turn it off to work with explicit
  regeneration: edits then only mark downstream stages dirty, and the map dims
  the region fills, dashes their borders and shows a banner saying the polygons
  no longer match the control points.
- Click a region or a control point to select it; the graph inspector shows the
  node, its attributes and its adjacent nodes. Clicking a neighbour in the
  inspector re-selects it on the map, so selection is bidirectional.
- Drag a control point to move it (regeneration happens on drag end). The drag
  is tracked on the window, so releasing the button over a side panel still ends
  it. A point dropped outside the world is clamped just inside the extent, never
  exactly onto the border - a generator sitting on the border would produce a
  cell whose own generator lies on its boundary.
- Shift-click the map to add a control point.
- "Remove point" in the inspector deletes one.
- Export/Import round-trips the whole world, including the edit log.

`window.__atlas001Map` exposes the MapLibre instance for debugging and for
end-to-end tests that need to project world coordinates to pixels.

## The height boundary

Terrain generation is the first stage expensive enough to matter, so it sits
behind an explicit interface:

```ts
interface HeightGenerator {
	generate(input: HeightInput): Promise<HeightOutput>;
}
```

`HeightInput`/`HeightOutput` carry only numbers, plain structs and TypedArrays.
`computeHeight` is a pure function over them, shared by the inline generator and
the worker; buffers are transferred, never JSON-encoded, and the caller's arrays
are copied before transfer so the world's own field can never be detached. In
the browser the work runs in a Web Worker, in Node (unit tests) it runs inline,
and worker construction failures fall back to inline rather than breaking.

Per-region elevation statistics are computed inside the kernel rather than in a
second pass on the calling thread: at 1024x1024 that keeps 1670 ms of the
1672 ms step off the UI thread. This is the seam a Rust/WASM implementation
would replace.

## Known simplifications

- Region adjacency comes from the Delaunay triangulation, not from comparing
  clipped cell boundaries. The two differ only for cells whose shared Voronoi
  edge falls entirely outside the clip box.
- Control-point sampling is dart-throwing with a minimum-distance rejection
  test, not a true Poisson-disc sampler. It is deterministic and well-spread;
  Bridson can replace it behind the same signature.
- The whole world is serialized as JSON. Field encoding is base64 and will not
  scale, which is fine until fields get large.
- No erosion, no hydrology yet. Elevation comes from a province mask (how calm
  or mountainous a place is), fBm blended towards ridged noise, a redistribution
  exponent and terracing, with a short coastal ramp that only takes elevation to
  zero at the shore. Tuning it is a matter of the `height` stage parameters:
  `reliefVariation` and `reliefScale` decide whether plains and ranges are
  distinct places, `redistribution` broadens lowlands, `terraceStrength` and
  `terraceSteps` cut plateaus, and `warpStrength` breaks up the isotropic look
  of raw noise. Setting relief variation, terracing, warp and redistribution to
  their neutral values gives back uniform terrain everywhere.
- The land mask is rasterised from the analytic continent field, but a manual
  land/ocean override stamps that region's polygon into the mask so the terrain
  agrees with the override. An overridden region therefore has a polygon-shaped
  coastline, which is an honest reflection of a per-region decision.
- The elevation raster goes to MapLibre as a PNG data URL on an image source.
  Rows are sampled at Mercator-spaced latitudes so the raster lines up with the
  vector regions rather than drifting near the top and bottom of the world.
- Only the height stage runs off-thread. The land mask is cheap enough to stay
  inline.
