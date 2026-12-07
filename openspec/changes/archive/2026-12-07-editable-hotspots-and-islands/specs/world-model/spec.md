# Spec Delta

## MODIFIED Requirements

### Requirement: Stable identifiers

Every entity SHALL have an identifier derived from what it is, never from its position in an array: generated control points `cp_g####` reproducible from the seed, hand-added control points `cp_m####`, generated hotspots `hs_g####` reproducible from the seed, hand-added hotspots `hs_m####`, regions `rg_*` derived from their control point, adjacency edges `adj_*`, plates from their seed region, rivers nodes from their grid cell, lakes from the cell they drain through.

#### Scenario: Regenerating keeps identities

- **WHEN** the same world is regenerated from the same seed and edits
- **THEN** every region, plate, hotspot, river node and lake keeps the identifier it had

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
