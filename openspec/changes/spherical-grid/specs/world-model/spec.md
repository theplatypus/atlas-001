## MODIFIED Requirements

### Requirement: Geographic coordinates and world kinds

The world SHALL use geographic coordinates, x as longitude and y as latitude in degrees. A world whose extent spans the full 360 degrees of longitude SHALL be treated as a planet that wraps in longitude and covers the whole sphere, from -90 to 90 degrees of latitude, poles included; any narrower extent SHALL be a bounded region with real edges, lying within ±85 degrees of latitude. Whether a world wraps SHALL be derived from its extent, never stored separately.

#### Scenario: A full-longitude extent is a planet

- **WHEN** a world is created with an extent from -180 to 180 degrees of longitude
- **THEN** every grid, noise sample and distance in it wraps across the antimeridian

#### Scenario: A narrower extent is a bounded region

- **WHEN** a world is created with the default region extent
- **THEN** it has edges, and nothing wraps across them

#### Scenario: A planet reaches the poles

- **WHEN** a planet is created with the planet preset
- **THEN** its extent runs from -90 to 90 degrees of latitude, and its fields hold a value at both poles

### Requirement: Continuous data lives in typed fields

Continuous quantities (land mask, elevation, temperature, moisture, discharge and the like) SHALL be held as scalar fields backed by typed arrays, sampled at cell centres. A bounded world's fields SHALL lie on a regular longitude-latitude grid. A planet's fields SHALL lie on an equiangular cube-sphere grid: six square faces of equal size, whose cells each hold between 0.70 and 1.00 times the ground of the largest cell, with a face size of a quarter of the planet's grid resolution. Every field SHALL record which grid it lies on. Continuous data SHALL NOT be represented as a graph.

#### Scenario: A field is sampled at a point

- **WHEN** a field is sampled at a world position
- **THEN** the value is read treating samples as cell centres, so the field lines up with geometry drawn over it

#### Scenario: A planet's cells are nearly equal

- **WHEN** a planet is created with the default resolution of 1536
- **THEN** each of its fields has 6 × 384 × 384 cells, and the largest cell's area is at most 1.42 times the smallest's

#### Scenario: Bounded worlds keep their grid

- **WHEN** the region and continent presets are generated from the bench seeds
- **THEN** every stage's output hashes are identical to those before this change

### Requirement: Whole-world serialization

A world SHALL be saved as a versioned binary file, format version 2: a header holding its metadata, pipeline state, step parameters, provenance and edit log, followed by compressed chunks holding its fields, each with the grid it lies on, its graphs and its geometries. Fields SHALL be stored as little-endian 32-bit floats and geometry coordinates as 64-bit floats, so every value, `-0` included, comes back bit for bit. A world loaded from a version 2 file SHALL have the same hash for every artifact as the world that was saved, and nothing SHALL need regenerating, except for a planet saved on the longitude-latitude grid. The file SHALL be compressed with a method built into browsers and Node, and saving the same world twice in the same runtime SHALL give the same bytes apart from the export time. A saved file SHALL hold the world as it was when saving began, whatever is edited while it is written. Each chunk SHALL carry a checksum, and loading a file whose chunk is truncated or fails its checksum SHALL fail with an explicit error naming the chunk. A version 1 JSON document, with its fields as base64 of little-endian float buffers, SHALL still load. An attribute set to `undefined` SHALL count in an artifact's hash as no attribute, since a file does not keep it. Loading a document of an unsupported format version SHALL fail with an explicit error. Loading a world saved by an earlier build with a pipeline stage that no longer exists SHALL still succeed. Loading a world saved before a stage, parameter or identifier counter existed SHALL fill it in so the world regenerates as it was made, whichever format version it was saved in. Loading a planet saved on the longitude-latitude grid, whole or as a recipe, SHALL keep its seed, parameters, control points and edit log, widen its extent to the poles, and regenerate every artifact from the regions onwards on the cube-sphere grid, reporting how many logged edits no longer find their target. Its control points SHALL stay within the latitudes it was saved with, so that they are the same however often they regenerate. Loading a field on a grid this build does not know, or whose size does not match its grid, SHALL fail with an explicit error.

#### Scenario: Export then import

- **WHEN** a world is exported and the file imported again
- **THEN** it has the same topology, geometry, parameters and edit log, and nothing needs regenerating

#### Scenario: Every artifact hash survives a round trip

- **WHEN** the region, continent and planet presets are generated from seeds `bench-1`, `bench-2` and `bench-3`, saved and loaded again
- **THEN** every artifact of every loaded world has the hash recorded for it before saving, the planet's biome map included

#### Scenario: A planet file is a quarter of its JSON

- **WHEN** the planet preset is generated from seed `bench-1` and saved
- **THEN** the file is at most 50 MB, against 202 MB for the version 1 JSON of the same preset on the longitude-latitude grid

#### Scenario: An edit during a save

- **WHEN** a field, a control point and a parameter are changed after saving has begun and before it ends
- **THEN** the file loads as the world was when saving began

#### Scenario: A version 1 document still loads

- **WHEN** a version 1 JSON document of a bounded world, saved by the build before version 2, is loaded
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

#### Scenario: A planet saved on the longitude-latitude grid

- **WHEN** a planet saved before this change, with a moved control point, a land override, a plate motion edit and a moved river node, is loaded and regenerated
- **THEN** its extent runs from -90 to 90 degrees, its fields lie on the cube-sphere grid, its control points, region ids and plate ids are those it was saved with, the control point move, land override and plate motion still apply, and the load reports one dropped edit, the river node move

#### Scenario: An older planet's recipe

- **WHEN** the same planet is loaded from a recipe saved before this change, and again from a recipe saved after it was upgraded
- **THEN** both give the control points, region ids and plate ids the planet was first saved with

#### Scenario: A field on an unknown grid

- **WHEN** a file holding a field whose grid is unknown, or whose size does not match its grid, is loaded
- **THEN** loading fails with an error naming the field's grid as unsupported
