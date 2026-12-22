# Tasks

## 1. Baseline

- [x] 1.1 Before changing any code, save a version 1 fixture with today's `JsonWorldSerializer`, compact rather than pretty-printed. It is a small region from seed `fixture-v1`, with 40 control points and resolution 32, plus one moved control point and one moved hotspot, saved as `tests/unit/fixtures/world-v1-region.world.json` beside the older ones. Verify that it loads with `worldSerializer.parse` in a scratch test and is under 1 MB.
- [x] 1.2 Record today's outputs:
  - output hashes, with `npm run hashes > docs/binary-world-format/hashes-before.json`;
  - the count and hash of the `controlPoints` graph of each preset on seeds `bench-1` to `bench-3`, as `tests/unit/fixtures/control-points-dart.json`, for 4.1;
  - sizes and timings (the table in design.md "Measurements"), in `docs/binary-world-format/measurements.md`, with the script that takes them added as `scripts/world-size.ts` and `npm run world-size`.

  Verify that `npm run world-size -- planet` prints a planet JSON size of about 202 MB.

## 2. Container

- [x] 2.1 Add `src/lib/world/serialization/container.ts`:
  - the preamble: magic `89 57 42 57 0D 0A 1A 0A`, version and header length as little-endian u32;
  - gzip through `CompressionStream` and `DecompressionStream`;
  - the `shuffle4` filter and its inverse;
  - JSON with exact numbers: `-0`, `NaN` and `±Infinity` tagged as `{"$num": ...}`;
  - a chunk table writer and reader, offsets from the end of the header.

  Verify with `tests/unit/container.test.ts` that:
  - shuffle then unshuffle gives back the bytes;
  - the JSON codec keeps `-0`, `NaN` and `Infinity`;
  - a chunk cut short or with a byte in the middle changed fails with an error naming the chunk.

- [x] 2.2 Encode geometries as a JSON outline (ids, types, ring and line lengths) plus a little-endian Float64 coordinate column, and decode them back. Verify with a unit test that the planet's geometries from seed `bench-1` decode equal to the originals under `Object.is` for every coordinate, the four `-0` in `biomeMap/*` included.

## 3. Binary serializer and the seam

- [x] 3.1 Move the parameter migrations out of `JsonWorldSerializer.deserialize` into `src/lib/world/serialization/migrate.ts` (`migrateLoaded`). Verify that every existing test in `serialization.test.ts`, `intraplate.test.ts`, `skeletonStage.test.ts` and `zoomDetail.test.ts` passes unchanged.
- [x] 3.2 Change `WorldSerializer` to `encode(world, { kind })` and `decode(bytes)`, both returning promises, as in design §2. `decode` returns `{ world, kind, recordedHashes? }`. Add `BinaryWorldSerializer`:
  - one `field:<id>` chunk per field sorted by id, little-endian Float32 with `shuffle4`;
  - one `graphs` chunk and one `geometries` chunk;
  - version 2;
  - detection of version 1 JSON by its first non-blank byte `{`, handed to `JsonWorldSerializer.deserialize`;
  - "not a world file" for anything else, and "Unsupported world format version" for other versions.

  Point `worldSerializer` to it. Verify with `npm run check` that it type-checks.

- [x] 3.3 Write the round-trip test for the "Every artifact hash survives a round trip" scenario: the region, continent and planet presets from seeds `bench-1` to `bench-3`, encoded and decoded, comparing `hashArtifact` for every artifact and checking every artifact is `valid`. Verify that it passes, including the planet's biome map, which fails through version 1 JSON. Mark the planet runs as slow tests (60 s timeout).
- [x] 3.4 Write the "A planet file is a quarter of its JSON" test: the planet from `bench-1` encodes to at most 50 MB. Record the actual size, and the encode and decode times in Node, in `docs/binary-world-format/measurements.md`. Verify that encode plus decode takes less time than today's 2.3 s plus 0.5 s for `stringify` and `parse`.
- [x] 3.5 Write the "A version 1 document still loads" and "A damaged file" tests with the fixture from 1.1: topology, geometries, fields, parameters and edit log equal to the fixture's, and every artifact `valid`. Also add the format-version test: the same file with its version set to 3 fails with "Unsupported world format version". Verify that they pass.
- [x] 3.6 Write a determinism test: encoding the same world twice gives identical bytes once the header's `exportedAt` is fixed. Write the "An edit during a save" test, which changes a field, a control point and a parameter between calling `encode` and awaiting it. Verify that both pass.

## 4. Poisson-disc sampler

- [x] 4.1 Add the Bridson sampler to `generation/sampling.ts` behind `sampleSpacedPoints(rng, options)` with `options.sampler`, keeping the dart code byte for byte:
  - an annulus of r to 2r, uniform by area;
  - `attemptsPerPoint` candidates per active point;
  - the shared grid accelerator.

  On a planet it also has:
  - the first latitude drawn by its sine;
  - candidates placed by the great-circle destination formula;
  - longitude wrapped into the extent;
  - arc distance, and the widened reach near the poles.

  Verify with `controlPoints.test.ts` that:
  - with `sampler: 'dart'`, the `controlPoints` graph on seeds `bench-1` to `bench-3` for all three presets has the count and hash of `tests/unit/fixtures/control-points-dart.json` from 1.2;
  - the Poisson-disc sampler respects the spacing on the plane and, by arc distance, on the sphere.

- [x] 4.2 Derive the default spacing from the sphere's area on a planet, and calibrate `k_p` so the filled set is 2% to 10% over `count` on every preset and bench seed. Then keep exactly `count` points with a seeded partial Fisher–Yates shuffle, in placement order, with ids `cp_g####` in that order. Record `k_p` and the overshoot per preset in `docs/binary-world-format/measurements.md`. Fill at the larger of `minSpacing` and the default, and fill again at a 5% smaller spacing when a fill falls short. Verify the "The count asked for" scenario (180, 720 and 4,000), the "Custom sizes and tight spacings" scenario and the "No large gaps" scenario: every point of a 0.25° lattice over the extent, less the margin, lies within twice the spacing of a control point.
- [x] 4.3 Add the `sampler` parameter to `controlPoints.ts` (`defaultParams.sampler: 'poisson'`, a choice spec with "Poisson disc" and "Dart throwing"), and the `sampler: 'dart'` default for saved worlds that lack it to `migrateLoaded`. Verify the scenarios with unit tests:
  - "Even over the sphere": six equal-area latitude bands each hold 15% to 18.5% of a planet's points on each bench seed;
  - "A world saved before the Poisson-disc sampler": the version 1 fixture, loaded with its control points regenerated, has identical ids and positions and the moved point where it was moved.
- [x] 4.4 Place `sampler` in `paramLayout.ts` (Land & sea, Regions) and write its section on `src/lib/wiki/pages/land.md`. Rewrite what that page says of dart throwing, the minimum spacing and the attempts. Verify with `paramLayout.test.ts`, `paramSpecs.test.ts` and `wiki.test.ts`.
- [x] 4.5 Time the planet's control point stage with `npm run bench`, expecting under 100 ms against 560 to 700 ms. Rerun `npm test` and update every expectation that depends on today's point positions (region ids, counts, seeded positions), reviewing each failure rather than updating them in bulk. Record `npm run hashes` as the new baseline in `docs/binary-world-format/hashes-after.json`. Pin a test to `sampler: 'dart'` only when it compares with an older build's output or checks a limit set on one world, after checking on other seeds that the limit does not depend on the sampler. Verify that `npm test` passes and that only artifacts downstream of the control points changed against `hashes-before.json`.

## 5. Recipes

- [x] 5.1 Make `encode(world, { kind: 'recipe' })` write the header with no chunks, and with the hash of every valid artifact as it stands. Make `decode` return the world with every artifact `missing`, its provenance cleared, and those hashes as `recordedHashes`. Verify with a unit test that the planet from `bench-1` with ten edits encodes as a recipe of at most 64 KB.
- [x] 5.2 Add `compareWithRecorded(world, recordedHashes)`, which lists the stages whose output hash differs. Verify the "A recipe from the same build" scenario (a moved control point and a moved hotspot, no difference after `runStale`) and the "A recipe from an older generator" scenario (only height reported once its recorded hash is altered).

## 6. Editor export and import

- [x] 6.1 In `editorStore.svelte.ts`:
  - replace `exportJson` and `importJson` with `exportWorld()` and `exportRecipe()`, both returning `Promise<Uint8Array>`, and `importWorld(bytes)`;
  - make `importWorld` keep the current world when decoding fails;
  - after loading a recipe, run the pipeline and report "Loaded recipe" with any stages that differ.

  Verify with `npm run check` and the existing store tests.

- [x] 6.2 In `WorldPanel.svelte`:
  - Export downloads `<world id>.world` as `application/octet-stream`;
  - a new "Export recipe" button (`data-testid="export-recipe"`) downloads `<world id>.recipe.world`;
  - both export buttons are disabled while a run is going;
  - the file input accepts `.world,.json,application/json` and reads `file.arrayBuffer()`.

  Verify in the browser preview that both downloads have those names and that both files import back.

- [x] 6.3 Adapt the e2e tests:
  - `milestone-a.spec.ts` and `size.spec.ts` keep their export/import round trips;
  - `milestone-c.spec.ts` reads geometries by decoding the downloaded `.world` file in the test process with `BinaryWorldSerializer`, or through the page, instead of `JSON.parse`.

  Add e2e scenarios for "Reloading an older JSON export" (the 1.1 fixture), "Reloading a recipe" and "A file that is not a world". Verify that `npm run test:e2e` passes.

## 7. Documents and validation

- [x] 7.1 Update `README.md`:
  - remove the "Known simplifications" bullets on dart-throwing sampling and on JSON serialization;
  - add a short "World files" section: the container layout, `.world`, `.recipe.world` and `.world.json`, what a recipe does and does not promise, and that an older build cannot open a version 2 file;
  - say in the control points description that the sampler is Poisson disc, with dart throwing kept for older worlds.

  Verify that `npm run lint` passes and that the README no longer mentions base64 field encoding.

- [x] 7.2 Run `npm test`, `npm run test:e2e`, `npm run check` and `npm run lint`, and go through every scenario in the delta specs, naming its test. Verify that all pass, apart from the region's time budget, already missed on `main`, and the continent's, whose miss (2.1 to 2.3 s for 2 s) is accepted for now.
- [x] 7.3 Run `openspec validate binary-world-format --strict`. Verify that it reports the change as valid.
