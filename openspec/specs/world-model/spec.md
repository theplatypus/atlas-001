# world-model Specification

## Purpose

Defines the canonical, renderer-independent world: geographic coordinates, the containers that hold its graphs, continuous fields and geometries, the stable identifiers that key them, and how a whole world is saved and loaded.

## Requirements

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

### Requirement: Size presets scale detail with the world

The world SHALL offer three size presets - region, continent and planet - and SHALL derive default detail (grid resolution, control point count, plate count, hotspot count) from the extent so that detail density stays constant across sizes, within caps that keep a planet's fields bounded.

#### Scenario: A planet gets more regions, not bigger ones

- **WHEN** a planet and a region are created with default parameters
- **THEN** the planet has proportionally more control points and grid cells, so cell size and region density are about the same in both

#### Scenario: A planet gets more hotspots

- **WHEN** a planet, a continent and a region are created with default parameters
- **THEN** the planet has more hotspots than the continent, and the continent more than the region, which has at least one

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

### Requirement: Relational data lives in graphs, shapes in a geometry store

Relational structures (control points, regions and their adjacency, plates and their boundaries, rivers, lakes) SHALL be graphs whose nodes and edges carry attributes, and shapes (polygons, lines, points) SHALL be held in a geometry store keyed by geometry id and referenced from graph attributes.

#### Scenario: A region's polygon is found from its node

- **WHEN** a region node is read
- **THEN** its geometry id resolves to its polygon in the geometry store

### Requirement: Stable identifiers

Every entity SHALL have an identifier derived from what it is, never from its position in an array:

- generated control points `cp_g####`, reproducible from the seed, and hand-added control points `cp_m####`;
- generated hotspots `hs_g####`, reproducible from the seed, and hand-added hotspots `hs_m####`;
- regions `rg_*`, derived from their control point;
- adjacency edges `adj_*`;
- plates, from their seed region;
- relief skeleton anchors `sk_*`, from the seeded skeleton point a valley anchor stands on, or the pair of points a ridge anchor stands between;
- valleys `vl_*`, from their first anchor above the mouth;
- ridges `rd_*`, from their first anchor;
- river nodes, from their grid cell;
- lakes, from the cell they drain through.

#### Scenario: Regenerating keeps identities

- **WHEN** the same world is regenerated from the same seed and edits
- **THEN** every region, plate, hotspot, skeleton anchor, valley, ridge, river node and lake keeps the identifier it had

### Requirement: Rendering is never canonical

The world model SHALL NOT import or store any rendering or UI object (no MapLibre, no Svelte). Views SHALL be derived from the world, never written back into it.

#### Scenario: Contour lines are not part of the world

- **WHEN** a world is generated and its contour lines are shown on the map
- **THEN** no contour geometry exists in the world's geometry store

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

### Requirement: Custom world footprints

Besides the presets, a world SHALL be creatable at a custom footprint given as a width and a height in degrees and a centre latitude and longitude. A custom footprint SHALL always be a bounded region: width from 5 to 359 degrees, height from 5 to 170 degrees, lying within ±180 degrees of longitude and ±85 degrees of latitude. A centre that would put the footprint past a limit SHALL be moved just far enough to bring it inside, keeping the width and height. Width and height outside their ranges SHALL be clamped to them. Detail defaults SHALL follow from a custom footprint exactly as from a preset.

#### Scenario: A long thin world

- **WHEN** a world is created at width 120, height 20, centred on 0 degrees east and 10 degrees north
- **THEN** its extent runs from 60 degrees west to 60 degrees east and from 0 to 20 degrees north, and it does not wrap

#### Scenario: A centre too close to the pole

- **WHEN** a custom footprint of height 40 is centred on 80 degrees north
- **THEN** the footprint keeps its height 40 and runs from 45 to 85 degrees north

#### Scenario: Out-of-range sizes

- **WHEN** a custom width of 400 and height of 2 are asked for
- **THEN** the footprint is 359 degrees wide and 5 degrees tall

#### Scenario: Detail follows the footprint

- **WHEN** a world is created at a custom footprint twice the area of the region preset
- **THEN** it has about twice the control points of a region world, within the same caps

### Requirement: Recipe saves

A world SHALL also be savable as a recipe: the version 2 header alone, with its metadata, parameters, provenance and edit log, and the hash of every valid artifact as it stood when saved, edits included, and no field, graph or geometry. Loading a recipe SHALL mark every artifact missing, regenerate the world from its seed, parameters and edits, and then compare each artifact's hash with the one saved for it. It SHALL report every stage whose output differs, which happens when the generator has changed since the save, and may happen when another JavaScript engine regenerates the world, since engines round the last digits of some functions differently.

#### Scenario: A recipe is small

- **WHEN** the planet preset is generated from seed `bench-1` with ten edits and saved as a recipe
- **THEN** the file is at most 64 KB

#### Scenario: A recipe from the same build

- **WHEN** a world with a moved control point and a moved hotspot is saved as a recipe and loaded by the same build in the same browser
- **THEN** after regeneration every artifact has the hash it had when it was saved, and no stage is reported as different

#### Scenario: A recipe from an older generator

- **WHEN** a recipe whose saved height hash differs from what the current build produces is loaded
- **THEN** the world is regenerated and the height stage, and no stage whose output matches its saved hash, is reported as different

### Requirement: Saved fields name their grid

A field saved in a world file SHALL be read on the grid the file names for it, and on the regular longitude-latitude grid of its width, height and extent where it names none. A field on a longitude-latitude grid SHALL be saved without naming it. Loading a field on a grid this build does not know, or whose size does not match its grid, SHALL fail with an explicit error that names the field and its grid, whichever format version the file is in.

#### Scenario: A field on an unknown grid

- **WHEN** a file holding a field whose grid this build does not know is loaded
- **THEN** loading fails with an error naming the field and its grid as unsupported

#### Scenario: A field of the wrong size for its grid

- **WHEN** a file holding a field whose number of values does not match its grid is loaded
- **THEN** loading fails with an error naming the field

#### Scenario: Files from before grids had names

- **WHEN** a world file saved before this requirement, of format version 1 or 2, is loaded
- **THEN** it loads as before, and saving it again names no grid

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
