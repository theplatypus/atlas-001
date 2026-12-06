# Spec Delta

## MODIFIED Requirements

### Requirement: Stages ordered by their dependencies

Generation SHALL be a set of stages, each declaring the artifacts it reads and the artifacts it produces, and SHALL run them in an order derived from those declarations. The stages SHALL be, in dependency order: control points, regions, land mask, plates, tectonics, intra-plate relief, height, coastline, relief, flow routing, climate, lakes and discharge (water), rivers, biomes, biome map.

#### Scenario: Every stage runs after its inputs

- **WHEN** the pipeline order is computed
- **THEN** every stage comes after the stages producing each of its inputs

#### Scenario: Intra-plate relief between tectonics and height

- **WHEN** the pipeline order is computed
- **THEN** the intra-plate stage comes after tectonics and before height, and editing a plate's motion makes both it and the height dirty
