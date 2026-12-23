# Spec Delta

## MODIFIED Requirements

### Requirement: Whole-world serialization

A world SHALL be saved as a versioned binary file, format version 2: a header holding its metadata, pipeline state, step parameters, provenance and edit log, followed by compressed chunks holding its fields, graphs and geometries. Fields SHALL be stored as little-endian 32-bit floats and geometry coordinates as 64-bit floats, so every value, `-0` included, comes back bit for bit. A world loaded from a version 2 file SHALL have the same hash for every artifact as the world that was saved, and nothing SHALL need regenerating. The file SHALL be compressed with a method built into browsers and Node, and saving the same world twice in the same runtime SHALL give the same bytes apart from the export time. A saved file SHALL hold the world as it was when saving began, whatever is edited while it is written. Each chunk SHALL carry a checksum, and loading a file whose chunk is truncated or fails its checksum SHALL fail with an explicit error naming the chunk. A version 1 JSON document, with its fields as base64 of little-endian float buffers, SHALL still load. An attribute set to `undefined` SHALL count in an artifact's hash as no attribute, since a file does not keep it. Loading a document of an unsupported format version SHALL fail with an explicit error. Loading a world saved by an earlier build with a pipeline stage that no longer exists SHALL still succeed. Loading a world saved before a stage, parameter or identifier counter existed SHALL fill it in so the world regenerates as it was made, whichever format version it was saved in.

#### Scenario: Export then import

- **WHEN** a world is exported and the file imported again
- **THEN** it has the same topology, geometry, parameters and edit log, and nothing needs regenerating

#### Scenario: Every artifact hash survives a round trip

- **WHEN** the region, continent and planet presets are generated from seeds `bench-1`, `bench-2` and `bench-3`, saved and loaded again
- **THEN** every artifact of every loaded world has the hash recorded for it before saving, the planet's biome map included

#### Scenario: A planet file is a quarter of its JSON

- **WHEN** the planet preset is generated from seed `bench-1` and saved
- **THEN** the file is at most 50 MB, against 202 MB for the version 1 JSON of the same world

#### Scenario: An edit during a save

- **WHEN** a field, a control point and a parameter are changed after saving has begun and before it ends
- **THEN** the file loads as the world was when saving began

#### Scenario: A version 1 document still loads

- **WHEN** a version 1 JSON document saved by the previous build is loaded
- **THEN** it has the same topology, geometry, fields, parameters and edit log as when it was saved, and nothing needs regenerating

#### Scenario: A damaged file

- **WHEN** a version 2 file cut short in its last chunk, or with one byte in the middle of a chunk changed, is loaded
- **THEN** loading fails with an error naming the chunk

#### Scenario: A world saved with a removed stage

- **WHEN** a document carrying the former contours stage's parameters and artifact is loaded and regenerated
- **THEN** it loads and runs without error

#### Scenario: A world saved before the hotspots stage

- **WHEN** a document saved with intra-plate relief but without the hotspots stage, "Volcanic islands" or the hand-added hotspot counter is loaded and regenerated
- **THEN** it keeps its hotspot count, has the same hotspots, an identical elevation and no island, and a hotspot added afterwards is `hs_m0000`

#### Scenario: A world saved before the physical processes

- **WHEN** a world saved, whole or as a recipe, without "Conserve moisture", the evaporation model, "Snowline", "Rain-driven erosion", "Deposition" or "Diffuse flow" is loaded and regenerated
- **THEN** moisture is not conserved, evaporation follows the mean temperature, the snowline follows latitude, rain-driven erosion, deposition and diffuse flow are 0, every field, graph and geometry the world had when it was saved is regenerated identical, and of the new fields, sediment is 0 everywhere and no cell is a delta lobe
