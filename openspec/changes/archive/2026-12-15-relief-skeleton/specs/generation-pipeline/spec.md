# Spec Delta

## MODIFIED Requirements

### Requirement: Stages ordered by their dependencies

Generation SHALL be a set of stages, each declaring the artifacts it reads and the artifacts it produces, and SHALL run them in an order derived from those declarations. The stages SHALL be, in dependency order: control points, regions, land mask, plates, tectonics, hotspots, intra-plate relief, relief skeleton, height, coastline, relief, flow routing, climate, lakes and discharge (water), rivers, biomes, biome map.

#### Scenario: Every stage runs after its inputs

- **WHEN** the pipeline order is computed
- **THEN** every stage comes after the stages producing each of its inputs

#### Scenario: Intra-plate relief between tectonics and height

- **WHEN** the pipeline order is computed
- **THEN** the hotspots stage and then the intra-plate stage come after tectonics and before height, and editing a plate's motion makes the intra-plate stage and the height dirty but not the hotspots

#### Scenario: The skeleton before the height

- **WHEN** the pipeline order is computed
- **THEN** the relief skeleton comes after intra-plate relief and before height, and the flow and rivers stages read it

### Requirement: Off-thread kernels with an inline fallback

The expensive kernels (relief skeleton, height, flow routing, climate) SHALL take and return only plain numbers, structures and typed arrays, run in a Web Worker in the browser, run inline where workers are unavailable, and fall back to inline execution if a worker cannot be created. The caller's buffers SHALL never be detached by a transfer.

#### Scenario: Flow routing runs in a worker

- **WHEN** a world is generated in the browser
- **THEN** the flow stage reports that it ran in a web worker

#### Scenario: The skeleton runs in a worker

- **WHEN** a world is generated in the browser
- **THEN** the relief skeleton stage reports that it ran in a web worker, and its result is identical to an inline run

## ADDED Requirements

### Requirement: Generation time budget

A benchmark SHALL generate each size preset from fixed seeds, without a browser, and report the duration of every stage and of the whole pipeline, as the median of three runs. On the reference development machine, an Apple M3 Pro, the whole pipeline SHALL take at most 1 s for a region, 2 s for a continent and 5 s for a planet. The relief skeleton, height, flow and rivers stages together SHALL take at most 2 s for a planet. Every test run SHALL check these budgets, scaled by a factor that the run may set for slower machines. A run that exceeds them SHALL fail.

#### Scenario: Budgets hold on the reference machine

- **WHEN** the benchmark runs on the reference machine
- **THEN** each preset's whole pipeline and the planet's relief and river stages are within their budgets

#### Scenario: The benchmark reports per stage

- **WHEN** the benchmark runs
- **THEN** it prints every stage's median duration for each preset, and the totals
