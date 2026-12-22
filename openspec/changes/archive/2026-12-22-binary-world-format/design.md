# Design

## Context

See proposal.md for the motivation. What the code does today, and what it sets:

- **The seam.** `src/lib/world/serialization/serializer.ts` defines `WorldSerializer` (`serialize`, `deserialize`, `stringify`, `parse`), all synchronous, and one implementation, `JsonWorldSerializer`. It writes `formatVersion: 1`, metadata, graphs (graphology `export()`), geometries, fields as base64 of their `Float32Array` bytes, pipeline state (artifact states, step parameters, provenance with output hashes), the edit log, and `generatedBy`. `deserialize` also carries every parameter migration so far: erosion, glaciation, hotspot relief and islands, the hotspot count's move, the skeleton artifact, and the hand-added hotspot counter.
- **Callers.** `editorStore.exportJson()` and `importJson(text)`. `WorldPanel.svelte` downloads `<id>.world.json` as `application/json`, and its file input accepts `application/json,.json`. The tests use `worldSerializer` in `serialization.test.ts`, `zoomDetail.test.ts`, `skeletonStage.test.ts` and `intraplate.test.ts`. The e2e tests `milestone-a`, `size` and `milestone-c` export and re-import, and `milestone-c` parses the exported JSON to read geometries.
- **Fields.** All are `Float32Array`. Every preset stores 23 of them, since the land mask moved onto the height grid (`land-from-elevation`): 256 × 171 for a region, 512 × 341 for a continent, 1536 × 725 for a planet. Six hold small integers: biomes, flow direction, lakes, land mask, islands and region cells.
- **Control points.** `sampleSpacedPoints` in `generation/sampling.ts` is dart throwing with a grid accelerator. On a planet it draws latitude by its sine, measures arc distance and widens the grid reach near the poles. The default spacing is `0.65 · √(extentArea / count)`, with the area in square degrees. `controlPoints.ts` names points `cp_g####` by index. Points are stored in the `controlPoints` graph and saved, so loading never resamples them. They are resampled only when the stage reruns: when one of its parameters changes, or in a recipe. Control point edits name points by id.
- **Parameters.** A stage parameter needs a unique label and a summary of at most 90 characters, a place in `paramLayout.ts`, and a section on its topic's wiki page. Unit tests fail without them.
- **Provenance hashes are taken when a stage runs.** An edit applied in place afterwards, such as a moved control point, leaves its artifact `valid` with the hash from before the edit.
- **Determinism.** Regenerating a preset from its seed reproduces every artifact hash: all 19 artifacts matched on the region and the planet, seed `bench-1`.

### Measurements

Node 24, at `2518d51`, seed `bench-1`, with `npm run world-size`:

| Preset    | JSON v1 (pretty) | Gzipped | Fields raw | Graphs JSON | Geometries JSON |  Write |   Read | Generate |
| --------- | ---------------: | ------: | ---------: | ----------: | --------------: | -----: | -----: | -------: |
| Region    |          30.3 MB |  5.4 MB |     4.0 MB |     16.3 MB |          0.8 MB | 0.20 s | 0.12 s |    1.8 s |
| Continent |          49.2 MB | 11.9 MB |    16.1 MB |     14.5 MB |          3.2 MB | 0.40 s | 0.13 s |    2.5 s |
| Planet    |         202.5 MB | 57.6 MB |   102.5 MB |     25.0 MB |         13.7 MB | 2.29 s | 0.54 s |    8.3 s |

The breakdowns below are from the first draft, at `fb12b66`, when the planet had 22 fields and its JSON was 188 MB.

- **Graphs.** The skeleton's two graphs are most of them. On the planet, valleys are 10.0 MB (39 k nodes) and ridges 4.8 MB, rivers 6.2 MB and regions 3.1 MB.
- **Field compression.** The planet's 93.5 MB of fields deflate to 40.9 MB as they are. Shuffling each float's four bytes into four planes first brings that to 32.3 MB (21% less). The region's fields go from 1.68 MB to 1.41 MB. Through `CompressionStream`, the planet's shuffled fields take 1.6 s to compress and 0.3 s to decompress.
- **The rest.** The planet's graphs, metadata, pipeline and edits as compact JSON are 24.5 MB, 4.7 MB compressed, in 0.3 s. Its geometries hold 1,177,098 coordinates, 9.0 MB as Float64.
- **The JSON is not exact.** After a JSON round trip, 18 of the planet's 19 artifact hashes match. The biome map's does not: four coordinates such as `biomeMap/savanna` ring 10 point 14 are `-0`, which JSON writes as `0`. All 19 match on the region.
- **Dart throwing falls short.** Over seeds `bench-1` to `bench-3`:
  - the region places 180 of 180 points;
  - the continent places 715 to 719 of 720;
  - the planet places 3,503 to 3,510 of 4,000, in 560 to 700 ms.

  The planet's spacing comes from 360 × 170 = 61,200 square degrees, but the sphere between ±85° is about 41,100. The darts therefore cannot fit 4,000 points at that spacing.

## Goals / Non-Goals

**Goals:**

- A save that is exact (every artifact hash), at most a quarter of today's JSON on the planet, and no slower to write or read.
- Every existing save keeps loading, with its migrations, and old worlds regenerate as they were made.
- Control points that fill the world evenly at the count asked for, on the plane and on the sphere.

**Non-Goals:**

- **Lazy loading.** Every chunk is decoded at load. The chunk table makes loading a field on first use possible later, but `FieldStore.get` is synchronous and every stage reads fields eagerly.
- **Encoding in a worker.** Compression runs through the browser's streams. The snapshot that comes first (the byte shuffle and the JSON) runs on the calling thread.
- **Byte-identical files across browsers.** The compressed bytes depend on the engine's zlib. Only what a file decodes to is guaranteed everywhere.
- **Reading a version 2 file in an older build.**
- **Changing what a region's spacing is measured in.** It stays plain degrees, as today; see Open Questions.

## Decisions

### 1. A chunked container: header plus compressed chunks

```
preamble  8 bytes   89 57 42 57 0D 0A 1A 0A   ("\x89WBW\r\n\x1a\n", as PNG does)
          u32 LE    format version = 2
          u32 LE    header length in bytes
header    gzip(JSON)
chunks    gzip(bytes) one after another, in header table order
```

- **The header** holds:
  - `kind`, `full` or `recipe`, and for a recipe `outputHashes` (§3);
  - `metadata`, `pipeline` and `edits`;
  - `generatedBy` (`app`, `exportedAt`), as in version 1;
  - `chunks`, a table of `{ name, offset, length, filter, info? }`, where offsets are from the end of the header. A field's `info` holds its `width`, `height` and `extent`.

- **Chunks:**
  - **`field:<id>`**, one per field, sorted by id. It is the field's Float32 bytes, little-endian, with filter `shuffle4`: byte k of every value goes to plane k.
  - **`graphs`**: the graph store's `export()` as JSON.
  - **`geometries`**: a JSON outline (ids, types and ring and line lengths) followed by every coordinate as a little-endian Float64 column. JSON would cost the `-0` the biome map has, and the column is 9.0 MB raw against 12.9 MB of text on the planet.
- **JSON with exact numbers.** The header and graph JSON go through a replacer that writes `-0`, `NaN` and `±Infinity` as `{"$num": "-0"}` and the like, and a reviver restores them. None appears in today's graphs (all graph digests match after a JSON round trip), but nothing stops a stage from producing one.
- **Compression: gzip through `CompressionStream` and `DecompressionStream`.** Both exist in current browsers and in Node 18 and later, so the same code runs in the editor, the unit tests and the scripts. Gzip carries a CRC-32 and the uncompressed length, and `DecompressionStream` rejects a damaged or truncated stream. A failure is wrapped as "The world file is damaged: its chunk `<name>` cannot be read". That gives the "damaged file" scenario without a checksum of our own.
- **The world is copied before anything is awaited.** The editor stays usable while a save compresses, and an edit made meanwhile must not end up in half the file. So `encode` first makes every chunk's raw bytes in one synchronous pass, which the shuffle does anyway, and only then compresses them, one by one, dropping each as it goes. On the planet that holds about 140 MB for a moment, less than the string it replaces.
- **Decoding** runs over all chunks with `Promise.all`, and the table already supports loading a single chunk later.
- **Estimated sizes**, from the measurements:
  - planet: about 35 MB of fields, 5 MB of graphs and the rest, and an estimated 4 to 5 MB of geometries, about 45 MB in all, against 202 MB;
  - region: about 4.9 MB, against 30.3 MB.

  The spec's ceiling for the planet is 50 MB.

Alternatives:

- _Keep JSON and gzip the whole document._ It is 57.6 MB on the planet, but it still builds a 202 MB string first, which costs 2.3 s and a large peak of memory, and it still loses `-0`.
- _MessagePack or CBOR._ They need a dependency, typed arrays still want a chunk of their own, and they gain little over JSON plus gzip for the graphs.
- _A zip archive with one file per chunk._ It needs a zip library, and it adds nothing a chunk table does not already give.
- _Quantising fields to 16 bits._ It breaks exactness, which is the point.
- _Columnar graphs (typed arrays of anchors)._ The skeleton graphs would shrink further, but every graph has its own attributes. Today they are 4.7 MB compressed, about a tenth of the file, so they can wait for a later version of the format.

### 2. The seam becomes asynchronous

`WorldSerializer` becomes:

```ts
interface WorldSerializer {
	encode(world: World, options?: { kind?: 'full' | 'recipe' }): Promise<Uint8Array>;
	decode(bytes: Uint8Array): Promise<LoadedWorld>; // { world, kind, recordedHashes? }
}
```

- `BinaryWorldSerializer` implements it, and `worldSerializer` points to it.
- `decode` reads the preamble:
  - the magic gives version 2;
  - a first non-blank byte `{` gives JSON, handed to `JsonWorldSerializer.deserialize`;
  - anything else is "not a world file".
- An unknown version fails with the existing "Unsupported world format version" message.
- `JsonWorldSerializer` keeps its synchronous `serialize`, `deserialize`, `stringify` and `parse`. It is the version 1 reader, and a debugging writer for tests, but the editor no longer calls it.
- The migrations move out of `JsonWorldSerializer.deserialize` into `migrate.ts`, as `migrateLoaded(world)`. Both readers call it, so a migration added later covers every version.

_Alternative: keep the interface synchronous with Node's zlib or a bundled pako._ That adds a dependency for the browser, and it blocks the UI thread for the 1.6 s compression on a planet.

### 3. Full saves by default, recipes as an option

The pipeline is deterministic: regeneration reproduced all 19 hashes. Saving only seed, parameters and edits is therefore possible, and it is tiny: the planet's pipeline state is about 10 KB. It is not the default:

- **It is exact only within one build and one JavaScript engine.** Node 24 and Chromium round the last digits of some functions differently: regenerating the small version 1 fixture in Chromium changed 11 numbers by at most 4 parts in 10¹⁴, enough to change four hashes. The relief skeleton change, for instance, changed every world's mountains on regeneration. The migrations keep parameters, not algorithms.
- **It costs a full generation to open:** 2.3 s for a region and about 10 s for a planet, against well under a second to read a full save.
- **Edits that do not touch generation stand on generated ids.** A river node move or a valley removal no longer applies once an algorithm change renames what it named.

A recipe is therefore offered as a second export for sharing:

- it is the same container, `kind: 'recipe'`, with no chunks;
- its header also holds `outputHashes`, the hash of every `valid` artifact **computed as it is saved**. The hashes in the provenance will not do: they date from before any edit applied in place, so a world with a moved control point would always be reported as different;
- loading it marks every artifact missing, clears the provenance and keeps those hashes aside;
- the editor then runs the pipeline and compares the hashes;
- the status line names any stage whose output differs, for example "Loaded recipe; regenerated with differences in: height, flow".

_Alternative: drop only the fields that are cheap to regenerate (a "lean" full save)._ Artifacts are made by whole stages, so dropping one field means rerunning its stage and everything that reads it. That is a recipe in all but name, with the same exactness problem.

### 4. Bridson Poisson-disc sampling, behind the same signature

`sampleSpacedPoints(rng, options)` gains `options.sampler: 'poisson' | 'dart'`. The dart code stays as it is, so old worlds resample identically.

- **The Poisson-disc sampler.** Bridson (2007):
  - an active list;
  - `attemptsPerPoint` candidates (k, default 30) per active point, in the annulus from r to 2r, uniform by area;
  - the same grid accelerator, including the widened reach near the poles.
- **On a planet:**
  - the first point is drawn as today, its latitude by its sine;
  - each candidate is placed by the great-circle destination formula from a seeded bearing and arc distance;
  - its longitude is wrapped into the extent, and candidates beyond the latitude limits less the margin are rejected;
  - distances are arc distances, as today, and the grid reach is the exact longitude span of the spacing at that latitude. Dart throwing uses `1 / cos(latitude)`, which falls slightly short near the poles; it is left alone, so old worlds resample identically.
- **On a region**, the annulus is in plain degrees, as the current spacing test is.
- **Count.**
  - The default spacing becomes `k_p · √(area / count)`, over the area points may be placed in. On a planet, that is the sphere's surface between the latitude limits in square degrees, `(180/π)² · 2π · (sin maxY − sin minY)`. On a region it is the extent less its margin, widened by 0.55 spacings each way: a point near the edge takes only part of its room inside, and without this a region overshoots by some 7% more than a planet.
  - `k_p` is calibrated so that, over the bench seeds, the filled set is 2% to 10% over `count`. It is 0.76, against dart throwing's 0.65.
  - A seeded partial Fisher–Yates shuffle then keeps exactly `count` points, in the order they were placed, and ids `cp_g####` follow that order.
  - Thinning a well-spread set at random keeps it uniform and keeps the spacing.
  - An explicit `minSpacing` is a floor: the set is filled at the larger of it and the default spacing. Filling at the value itself would place millions of points on a planet at 0.1, then thin them into noise. Where the floor is the larger, `count` is a cap, as it is for darts.
  - If a fill falls short of `count` without the floor being the cause, which can happen on small or narrow custom worlds, the spacing shrinks by 5% and the world is filled again.
- **Time.** Bridson is linear in the points. Planet dart throwing takes 560 to 700 ms today, and the new sampler is expected to stay under 100 ms.

_Alternative: tune r by bisection until the filled set has exactly `count` points._ It needs several runs, and it does not always land exactly.

### 5. Compatibility of control points: a parameter, not a format flag

- `controlPoints.defaultParams` gains `sampler: 'poisson'`, shown under Land & sea, Regions, as a choice: "Poisson disc" or "Dart throwing". Its wiki section says what each does, and the page's account of the stage, of the minimum spacing and of the attempts is rewritten for it.
- `migrateLoaded` sets `sampler: 'dart'` when a saved world's control point parameters lack it. This is the same pattern as `erosion: 0` for worlds saved before erosion.

A saved world therefore never changes on load, because its points are stored, and it does not change when its control points regenerate either. Its `cp_g####` ids, and the edits naming them, keep pointing at the same points. Switching an old world to "Poisson disc" is a logged parameter edit like any other. No generator version flag is needed: the parameter is the flag, and it is saved in both full saves and recipes.

## Risks / Trade-offs

- **`CompressionStream` cannot be tuned.** Its level and output are the engine's. → Sizes are measured in Node in tests, against a 50 MB ceiling with room above the 45 MB estimate. Determinism is promised only for what a file decodes to.
- **A run may be going when a world is saved or a recipe is loaded.** A save then would keep half-made stages. → Export waits for the run: its buttons are disabled while one is going, like "Generate new world". Loading a recipe lets the running one finish before it starts its own.
- **Async load changes callers.** `importJson` is called synchronously today. → `importWorld` is async, and `WorldPanel` already awaits `file.text()`. The tests that use `worldSerializer.parse` can keep calling `JsonWorldSerializer` directly, and new round-trip tests use `encode` and `decode`.
- **Peak memory on a planet.** Decoding holds the compressed file (about 45 MB) and the decoded fields (102.5 MB) together. Today it holds a 202 MB string and its parse. → Acceptable, and lower than today.
- **Every test pinned to today's control points changes.** These are tests with exact region ids, positions or counts for a seed, `npm run hashes` baselines, and calibrations done on fixed seeds, for example `docs/relief-skeleton/calibration.md` and the e2e handles. → Task 4.5 reruns the whole suite and updates the expectations that depend on point positions, reviewing each rather than bulk-updating. Calibrated constants are not re-tuned unless a test shows a real regression.
- **Thinning can open small holes.** Removing up to 10% of a maximal set leaves some places farther from a point than the spacing. → The "No large gaps" scenario bounds them at twice the spacing, and it is checked on the bench seeds. If it fails, the calibrated overshoot is lowered.
- **A cleared attribute is not saved.** The land mask stage writes `continentalIsland: undefined` to clear an older value, and JSON drops the key, so the `regions` hash changed on loading. → The digest now skips keys set to `undefined`, which read the same as missing ones. No hash recorded by a stage changes.
- **Tests that rely on one world's features.** 17 unit tests failed on the new control points. Those pinned to an older build's output, or to limits set on one world, now ask for `sampler: 'dart'`, as earlier changes pinned theirs. On other seeds the same limits fail about as often with either sampler, so they say nothing against the new one. The relief calibration, over ten regions, stays in band. See `docs/binary-world-format/measurements.md`.
- **The continent misses its time budget.** The new worlds of the three budget seeds are more mountainous, and take 2.1 to 2.3 s against a budget of 2 s. Over ten seeds the pipeline takes as long with either sampler. → Accepted for now: the budget and its seeds stay as they are, and its test fails, as the region's already did.
- **Graph JSON can still be large in memory.** On the planet it is a 24.5 MB string before compression. → Acceptable for now. Columnar graphs are the next step if the skeleton grows.

## Migration Plan

1. Ship the reader for both versions and the version 2 writer together. Import accepts `.world.json` indefinitely, so no conversion tool is needed: opening an old file and exporting it converts it.
2. The `sampler` migration applies to every load, version 1 or 2, so worlds saved before this change keep dart throwing.
3. **Rollback.** Reverting the change restores the JSON writer. Files written in the meantime need this build to open, so that is noted in the README's file format section.

## Open Questions

- **Should a region's spacing be measured on the ground?** It is plain degrees today: at 50° N the cells are about two thirds as wide on the ground as at the equator, although regions are built in the Mercator plane. A later sampler option could measure distances on the ground for regions too. It would change regions again, so it is not folded into this change.
- **The `spherical-grid` change, being drafted alongside this one, may store fields on a non-rectangular grid.** The field chunk's descriptor (`width`, `height`, `extent`) would then gain a grid kind. Adding a descriptor key is compatible with this reader's table, so it does not change this design.
- **Whether to show the file size after export** in the status line. This is cosmetic, and can be decided in review.
