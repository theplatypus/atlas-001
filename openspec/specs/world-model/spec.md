# world-model Specification

## Purpose

Defines the canonical, renderer-independent world: geographic coordinates, the containers that hold its graphs, continuous fields and geometries, the stable identifiers that key them, and how a whole world is saved and loaded.

## Requirements

### Requirement: Geographic coordinates and world kinds

The world SHALL use geographic coordinates, x as longitude and y as latitude in degrees. A world whose extent spans the full 360 degrees of longitude SHALL be treated as a planet that wraps in longitude; any narrower extent SHALL be a bounded region with real edges. Whether a world wraps SHALL be derived from its extent, never stored separately.

#### Scenario: A full-longitude extent is a planet

- **WHEN** a world is created with an extent from -180 to 180 degrees of longitude
- **THEN** every grid, noise sample and distance in it wraps across the antimeridian

#### Scenario: A narrower extent is a bounded region

- **WHEN** a world is created with the default region extent
- **THEN** it has edges, and nothing wraps across them

### Requirement: Size presets scale detail with the world

The world SHALL offer three size presets - region, continent and planet - and SHALL derive default detail (grid resolution, control point count, plate count, hotspot count) from the extent so that detail density stays constant across sizes, within caps that keep a planet's fields bounded.

#### Scenario: A planet gets more regions, not bigger ones

- **WHEN** a planet and a region are created with default parameters
- **THEN** the planet has proportionally more control points and grid cells, so cell size and region density are about the same in both

#### Scenario: A planet gets more hotspots

- **WHEN** a planet, a continent and a region are created with default parameters
- **THEN** the planet has more hotspots than the continent, and the continent more than the region, which has at least one

### Requirement: Continuous data lives in typed fields

Continuous quantities (land mask, elevation, temperature, moisture, discharge and the like) SHALL be held as scalar fields over a regular grid backed by typed arrays, sampled at cell centres. Continuous data SHALL NOT be represented as a graph.

#### Scenario: A field is sampled at a point

- **WHEN** a field is sampled at a world position
- **THEN** the value is read treating samples as cell centres, so the field lines up with geometry drawn over it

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

A world SHALL round-trip through a versioned JSON document holding its metadata, graphs, fields (as base64 of little-endian float buffers), geometries, pipeline state, step parameters and edit log. Loading a document of an unsupported format version SHALL fail with an explicit error. Loading a world saved by an earlier build with a pipeline stage that no longer exists SHALL still succeed. Loading a world saved before a stage, parameter or identifier counter existed SHALL fill it in so the world regenerates as it was made.

#### Scenario: Export then import

- **WHEN** a world is exported and the document imported again
- **THEN** it has the same topology, geometry, parameters and edit log, and nothing needs regenerating

#### Scenario: A world saved with a removed stage

- **WHEN** a document carrying the former contours stage's parameters and artifact is loaded and regenerated
- **THEN** it loads and runs without error

#### Scenario: A world saved before the hotspots stage

- **WHEN** a document saved with intra-plate relief but without the hotspots stage, "Volcanic islands" or the hand-added hotspot counter is loaded and regenerated
- **THEN** it keeps its hotspot count, has the same hotspots, an identical elevation and no island, and a hotspot added afterwards is `hs_m0000`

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
