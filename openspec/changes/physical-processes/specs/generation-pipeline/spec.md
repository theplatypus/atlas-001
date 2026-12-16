# Spec Delta

## MODIFIED Requirements

### Requirement: Stages ordered by their dependencies

Generation SHALL be a set of stages, each declaring the artifacts it reads and the artifacts it produces, and SHALL run them in an order derived from those declarations. The stages SHALL be, in dependency order: control points, regions, land mask, plates, tectonics, hotspots, intra-plate relief, relief skeleton, height, coastline, relief, flow routing, climate, lakes and discharge (water), rivers, biomes, biome map. A stage that reads another stage's parameters SHALL be made dirty when they change, as the relief skeleton is by the height stage's and, for the coupling to the climate, by the climate stage's.

#### Scenario: Every stage runs after its inputs

- **WHEN** the pipeline order is computed
- **THEN** every stage comes after the stages producing each of its inputs

#### Scenario: Intra-plate relief between tectonics and height

- **WHEN** the pipeline order is computed
- **THEN** the hotspots stage and then the intra-plate stage come after tectonics and before height, and editing a plate's motion makes the intra-plate stage and the height dirty but not the hotspots

#### Scenario: The skeleton before the height

- **WHEN** the pipeline order is computed
- **THEN** the relief skeleton comes after intra-plate relief and before height, and the flow and rivers stages read it

#### Scenario: Climate parameters reach the relief

- **WHEN** the pipeline order is computed
- **THEN** the relief skeleton reads the climate stage's parameters, and changing one of them makes the relief skeleton, the height and every stage after them dirty

#### Scenario: The climate after the flow routing

- **WHEN** the pipeline order is computed
- **THEN** the climate stage reads the flow stage's filled surface and comes after it, and changing a flow parameter makes the climate, lakes and discharge, rivers, biomes and biome map dirty
