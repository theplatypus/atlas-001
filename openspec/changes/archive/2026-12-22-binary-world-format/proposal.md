# Proposal

## Why

Two of the README's "Known simplifications" are infrastructure that has stopped being fine. A world is saved as one pretty-printed JSON document with its fields in base64: a planet on seed `bench-1` exports as 202 MB and takes 2.3 s to write in Node, about 137 MB of it the 23 fields of 1536 × 725 cells. That JSON is not even exact: it writes `-0` as `0`, so the planet's biome map comes back with a different artifact hash. Control points come from dart throwing, which stops short of the count it is asked for: a planet asks for 4,000 and gets 3,503 to 3,510. Both are cheap to fix now, before the spherical grid and more fields make worlds bigger still: the planet has already grown by 14 MB since this was first measured.

## What Changes

- **A binary world file, format version 2.** It is a small header followed by independently compressed chunks:
  - the header is JSON: metadata, pipeline state with its parameters and provenance, the edit log, and a table of the chunks;
  - each field is a chunk of little-endian Float32, byte-shuffled, then deflated;
  - the graphs are one deflated JSON chunk;
  - geometry coordinates are a Float64 column, so they come back bit for bit, `-0` included.

  On the planet this is about 45 MB instead of 202 MB. It sits behind the existing `WorldSerializer` seam, which becomes asynchronous because browser compression (`CompressionStream`) is.

- **Exact round trip.** A world loaded from a version 2 file has the same hash for every artifact as the world that was saved, and nothing needs regenerating.
- **Old saves keep loading.** A version 1 JSON document still loads through today's reader, with all its parameter migrations. The editor no longer writes JSON.
- **Recipe saves.** "Export recipe" writes the same container without any artifact chunk: seed, extent, parameters, edits and the hash each artifact had when it was saved, a few kilobytes. Loading one regenerates the world, about 10 s for a planet. It then compares every artifact hash with the saved ones and says which stages came out differently, which happens when the generator has changed since the save. The full save stays the default because only it is exact across builds.
- **Export and import in the editor.** Export downloads `<world id>.world`, and "Export recipe" downloads `<world id>.recipe.world`. Import accepts both and the older `.world.json`, telling them apart by their first bytes rather than their name. A damaged file fails with a message, and the current world stays.
- **A Poisson-disc sampler for control points.** Bridson's algorithm fills the world until no point fits at the spacing, then keeps a seeded subset of exactly `count` points. On a planet it keeps drawing latitudes by their sine and measuring distances along the surface, and its default spacing comes from the sphere's area (about 41,100 square degrees between ±85°) rather than the extent's 61,200.
- **Always the count asked for.** The minimum spacing is a floor: with the Poisson-disc sampler, a value below the spacing the count calls for changes nothing. Only a larger one leaves points out.
- **A `sampler` parameter on the control points stage**, `poisson` or `dart`, in the panel under Land & sea and explained in the wiki. New worlds get `poisson`. A world saved without the parameter loads with `dart`, so its control points, its regions and every edit that names a point stay as they were when it regenerates.
- **BREAKING:**
  - every new world gets different control points, and so different regions, coast and everything downstream, from the same seed;
  - saved worlds are untouched;
  - exported files are binary, so a file from this build cannot be opened by an older build.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-model`:
  - whole-world serialization becomes the version 2 binary container, with an exact round trip and the version 1 reader kept;
  - recipe saves.
- `editor-session`: export and import write and read `.world` and `.recipe.world` files, still read `.world.json`, and report damaged files.
- `regions`: well-spread control points come from a Poisson-disc sampler with a `sampler` parameter, and old worlds keep dart throwing.

## Impact

- **New code:**
  - `src/lib/world/serialization/container.ts`: the chunked reader and writer, compression, byte shuffle and CRC-32;
  - `src/lib/world/serialization/binarySerializer.ts`: `BinaryWorldSerializer`;
  - `src/lib/world/serialization/migrate.ts`: the parameter migrations moved out of `JsonWorldSerializer.deserialize`, so both readers share them;
  - a Bridson sampler in `src/lib/world/generation/sampling.ts`.
- **Changed code:**
  - `serializer.ts`: the `WorldSerializer` interface gains `encode` and `decode`, and the default serializer becomes the binary one;
  - `steps/controlPoints.ts`: the `sampler` parameter;
  - `editorStore.svelte.ts`: `exportJson` and `importJson` become `exportWorld`, `exportRecipe` and `importWorld`, all asynchronous;
  - `WorldPanel.svelte`: the second export button and the file input's `accept` list.
  - `paramLayout.ts` and the wiki's Land & sea page: the new parameter's place and section, and what the page says of dart throwing.
- **Tests:**
  - `serialization.test.ts`: version 2 round trips on the bench seeds, version 1 fixtures, damaged files and recipes;
  - `controlPoints.test.ts`: count, spacing, gaps, spread on the sphere and the old-world sampler;
  - the e2e tests that open an exported file: `milestone-a`, `size` and `milestone-c`, which reads geometries out of the JSON today;
  - `paramLayout.test.ts` and `wiki.test.ts` already fail for a parameter without a topic or a wiki section.
- **Dependencies:** none. `CompressionStream` and `DecompressionStream` are built into current browsers and Node 18 and later.
- **Documents:** the README's "Known simplifications" loses its sampling and JSON bullets, and the README describes the file format.
