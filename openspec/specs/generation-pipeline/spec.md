# generation-pipeline Specification

## Purpose

Defines how the world is generated: deterministic stages ordered by their declared inputs and outputs, each returning a patch, with artifact states, invalidation, provenance and off-thread kernels.

## Requirements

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

### Requirement: Stages return patches

A stage SHALL receive the world read-only and return a patch describing the fields, graphs and geometries to set or remove. Applying patches SHALL be the only way generation changes the world.

#### Scenario: A stage cannot mutate the world

- **WHEN** a stage runs
- **THEN** its changes reach the world only through the patch it returns

### Requirement: Deterministic generation

Every random choice in generation SHALL come from a seeded random source namespaced by world seed, stage and, where needed, entity. The same seed, parameters and edits SHALL always produce the same world.

#### Scenario: Same seed, same world

- **WHEN** a world is generated twice from the same seed and parameters
- **THEN** both worlds are identical

### Requirement: Artifact states and invalidation

Each artifact SHALL carry a state: missing, valid, dirty, computing, error or overridden. Changing a stage's parameter or editing an artifact SHALL mark everything downstream of it dirty without recomputing it; running the pipeline SHALL recompute only stale stages.

#### Scenario: A parameter change dirties only what depends on it

- **WHEN** a rivers parameter changes
- **THEN** rivers become dirty while flow routing, climate and water stay valid, and running the pipeline recomputes only the rivers

#### Scenario: An edit dirties downstream, not itself

- **WHEN** a control point is moved
- **THEN** the control points stay valid and the regions and everything after them become dirty

### Requirement: Provenance

Every stage run SHALL record its duration, a hash of its parameters, input and output hashes, entity counts and notes, visible per stage.

#### Scenario: A stage reports what it produced

- **WHEN** the rivers stage runs
- **THEN** its provenance includes counts of segments, sources, junctions, mouths, sinks, deltas and intermittent reaches

### Requirement: Typed stage parameters

Each stage SHALL declare its parameters with defaults and specifications (number with range and step, boolean, choice among labelled options, or text) from which controls are built. Parameter specifications SHALL only name parameters the stage declares. Each specification SHALL carry a label and a one-line summary of at most 90 characters; longer explanations belong to the parameter wiki, not to the specification. A number specification MAY carry a unit, kept out of its label, and SHALL declare whether its range is linear or logarithmic. A logarithmic range SHALL stay positive when its step is added to its minimum. No two parameters, across all stages, SHALL share a label, and a label SHALL name what the parameter applies to where another stage has a parameter of the same kind.

#### Scenario: A choice parameter

- **WHEN** the biomes stage's parameters are shown
- **THEN** "Biome borders" offers exactly "Cell by cell" and "Follow regions"

#### Scenario: Labels are unique

- **WHEN** the labels of every parameter of every stage are listed
- **THEN** no label appears twice

#### Scenario: Two noise stacks, two names

- **WHEN** the land mask's and the height's noise parameters are listed
- **THEN** the land mask's are labelled as continent noise and the height's as terrain noise

#### Scenario: Labels that say what they change

- **WHEN** the land mask's threshold and the biome stage's biases are listed
- **THEN** they are labelled "Sea share", "Biome temperature shift" and "Biome rainfall shift"

#### Scenario: Every parameter summarised

- **WHEN** the specifications of every parameter of every stage are listed
- **THEN** each has a summary of at most 90 characters, and every number specification with a unit has a label without it

### Requirement: Off-thread kernels with an inline fallback

The expensive kernels (relief skeleton, height, flow routing, climate) SHALL take and return only plain numbers, structures and typed arrays, run in a Web Worker in the browser, run inline where workers are unavailable, and fall back to inline execution if a worker cannot be created. The caller's buffers SHALL never be detached by a transfer.

#### Scenario: Flow routing runs in a worker

- **WHEN** a world is generated in the browser
- **THEN** the flow stage reports that it ran in a web worker

#### Scenario: The skeleton runs in a worker

- **WHEN** a world is generated in the browser
- **THEN** the relief skeleton stage reports that it ran in a web worker, and its result is identical to an inline run

### Requirement: Memory on phones and tablets

On a device whose main pointer is a finger, whose browser closes a page that takes too much memory, the workers that run stages and row kernels SHALL be stopped once a run ends with none to follow, before the map draws the world, and started again by the next run. Elsewhere they SHALL be kept between runs.

#### Scenario: A phone lets go of the workers

- **WHEN** a world has been generated on a phone
- **THEN** no stage worker or row thread is left, and a later edit still regenerates what depends on it

### Requirement: Detail is resolution independent

Quantities that decide detail SHALL be expressed per unit of world (catchments in square degrees, drying per degree, sizes in world units) so that changing grid resolution changes how finely a world is drawn, not what it contains. Noise octaves finer than the grid can represent SHALL be dropped and reported.

#### Scenario: River density does not follow resolution

- **WHEN** the same world is generated at two grid resolutions
- **THEN** its river network has about the same density in both

### Requirement: Generation time budget

A benchmark SHALL generate each size preset from fixed seeds, without a browser, and report the duration of every stage and of the whole pipeline, as the median of three runs. On the reference development machine, an Apple M3 Pro, with the per-cell kernels split across threads as in the browser, the whole pipeline SHALL take at most 1.5 s for a region, 2.2 s for a continent and 6.5 s for a planet. The relief skeleton, height, flow and rivers stages together SHALL take at most 3.2 s for a planet. A command of its own SHALL check these budgets, scaled by a factor that the run may set for slower machines, and SHALL fail when one is exceeded. The unit test run SHALL NOT depend on how fast the machine is.

#### Scenario: Budgets hold on the reference machine

- **WHEN** the benchmark runs on the reference machine
- **THEN** each preset's whole pipeline and the planet's relief and river stages are within their budgets

#### Scenario: The benchmark reports per stage

- **WHEN** the benchmark runs
- **THEN** it prints every stage's median duration for each preset, and the totals

#### Scenario: A stage gets slower

- **WHEN** a change makes a region take 2 s on the reference machine and the budget command runs
- **THEN** the command fails and names the region's budget

#### Scenario: Unit tests on a slower machine

- **WHEN** the unit tests run on a machine half as fast as the reference machine
- **THEN** no test fails because a world took longer to generate than its budget
