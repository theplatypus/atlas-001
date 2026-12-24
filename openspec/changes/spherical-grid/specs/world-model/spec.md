## MODIFIED Requirements

### Requirement: Geographic coordinates and world kinds

The world SHALL use geographic coordinates, x as longitude and y as latitude in degrees. A world whose extent spans the full 360 degrees of longitude SHALL be treated as a planet that wraps in longitude and covers the whole sphere, from -90 to 90 degrees of latitude; any narrower extent SHALL be a bounded region with real edges. Whether a world wraps SHALL be derived from its extent, never stored separately.

#### Scenario: A full-longitude extent is a planet

- **WHEN** a world is created with an extent from -180 to 180 degrees of longitude
- **THEN** every grid, noise sample and distance in it wraps across the antimeridian

#### Scenario: A narrower extent is a bounded region

- **WHEN** a world is created with the default region extent
- **THEN** it has edges, and nothing wraps across them

#### Scenario: A planet reaches the poles

- **WHEN** a planet is created with the planet preset
- **THEN** its extent runs from -90 to 90 degrees of latitude, and its fields can be read at both poles

### Requirement: Continuous data lives in typed fields

Continuous quantities (land mask, elevation, temperature, moisture, discharge and the like) SHALL be held as scalar fields backed by typed arrays, sampled at cell centres. A bounded world's fields SHALL lie on a regular longitude-latitude grid. A planet's fields SHALL lie on a cube-sphere grid: six square faces of equal size, a quarter of the planet's grid resolution to a side, or a whole fraction of that for a coarser field, whose cells are nearly equal in area. Continuous data SHALL NOT be represented as a graph.

#### Scenario: A field is sampled at a point

- **WHEN** a field is sampled at a world position
- **THEN** the value is read treating samples as cell centres, so the field lines up with geometry drawn over it

#### Scenario: A planet's cells are nearly equal

- **WHEN** a planet is created with the default resolution of 1536
- **THEN** its elevation has 6 × 384 × 384 cells, and the largest cell covers at most 1.42 times the ground of the smallest

#### Scenario: Bounded worlds keep their grid

- **WHEN** a region, a continent or a custom footprint is generated
- **THEN** its fields lie on a longitude-latitude grid of its extent

### Requirement: Whole-world serialization

A world SHALL be saved as a versioned binary file, format version 2: a header holding its metadata, pipeline state, step parameters, provenance and edit log, followed by compressed chunks holding its fields, graphs and geometries. Fields SHALL be stored as little-endian 32-bit floats and geometry coordinates as 64-bit floats, so every value, `-0` included, comes back bit for bit. A world loaded from a version 2 file SHALL have the same hash for every artifact as the world that was saved, and nothing SHALL need regenerating, except on a planet saved before planets reached the poles. The file SHALL be compressed with a method built into browsers and Node, and saving the same world twice in the same runtime SHALL give the same bytes apart from the export time. A saved file SHALL hold the world as it was when saving began, whatever is edited while it is written. Each chunk SHALL carry a checksum, and loading a file whose chunk is truncated or fails its checksum SHALL fail with an explicit error naming the chunk. A version 1 JSON document, with its fields as base64 of little-endian float buffers, SHALL still load. An attribute set to `undefined` SHALL count in an artifact's hash as no attribute, since a file does not keep it. Loading a document of an unsupported format version SHALL fail with an explicit error. Loading a world saved by an earlier build with a pipeline stage that no longer exists SHALL still succeed. Loading a world saved before a stage, parameter or identifier counter existed SHALL fill it in so the world regenerates as it was made, whichever format version it was saved in, except that a planet saved before planets reached the poles is upgraded (see "Upgrading earlier planets").

#### Scenario: Export then import

- **WHEN** a world is exported and the file imported again
- **THEN** it has the same topology, geometry, parameters and edit log, and nothing needs regenerating

#### Scenario: Every artifact hash survives a round trip

- **WHEN** the region, continent and planet presets are generated from seeds `bench-1`, `bench-2` and `bench-3`, saved and loaded again
- **THEN** every artifact of every loaded world has the hash recorded for it before saving, the planet's biome map included

#### Scenario: A planet file is a quarter of its JSON

- **WHEN** the planet preset is generated from seed `bench-1` and saved
- **THEN** the file is at most 50 MB, against 202 MB for the version 1 JSON of the same preset before planets reached the poles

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

- **WHEN** a document of a bounded world saved with intra-plate relief but without the hotspots stage, "Volcanic islands" or the hand-added hotspot counter is loaded and regenerated
- **THEN** it keeps its hotspot count, has the same hotspots, an identical elevation and no island, and a hotspot added afterwards is `hs_m0000`

#### Scenario: A world saved before the physical processes

- **WHEN** a bounded world saved, whole or as a recipe, without "Conserve moisture", the evaporation model, "Snowline", "Rain-driven erosion", "Deposition" or "Diffuse flow" is loaded and regenerated
- **THEN** moisture is not conserved, evaporation follows the mean temperature, the snowline follows latitude, rain-driven erosion, deposition and diffuse flow are 0, every field, graph and geometry the world had when it was saved is regenerated identical, and of the new fields, sediment is 0 everywhere and no cell is a delta lobe

## ADDED Requirements

### Requirement: Upgrading earlier planets

Loading a planet saved before planets reached the poles, of either format version, whole or as a recipe, SHALL keep its seed, parameters, control points and edit log, widen its extent to the poles, and regenerate every artifact from the regions onwards. Its settings that came later SHALL still be filled in as for any older world. Its control points SHALL stay within the latitudes it was saved with, so that they are the same however often they regenerate. The editor SHALL say that the planet was upgraded and how many logged edits no longer find what they name. Those edits SHALL stay in the log.

#### Scenario: A planet saved on the longitude-latitude grid

- **WHEN** a planet saved before this requirement, with a moved control point, a land override, a plate motion edit and a moved river node, is loaded and regenerated
- **THEN** its extent runs from -90 to 90 degrees, its control points, region identifiers and plate identifiers are those it was saved with, the first three edits still apply, and one edit is reported as no longer applying, the river node's

#### Scenario: An earlier planet's recipe

- **WHEN** the same planet is loaded from a recipe saved before this requirement, and again from a recipe saved after it was upgraded
- **THEN** both give the control points, region identifiers and plate identifiers the planet was first saved with

#### Scenario: An earlier planet without the physical processes

- **WHEN** a planet saved before the physical processes is loaded and regenerated
- **THEN** each of those processes is off, as for a bounded world saved then

## REMOVED Requirements

### Requirement: Planets saved before spherical regions

**Reason**: A planet on the cube-sphere has no flat map to build its regions on, so "Planet borders" goes.

**Migration**: Planets saved with either value are upgraded as "Upgrading earlier planets" sets out.
