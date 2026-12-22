## MODIFIED Requirements

### Requirement: Flow routing

The flow stage SHALL fill depressions (priority flood with a small gradient, "fill epsilon", so filled basins still drain; at 0 the surface SHALL still rise by the least a stored height can), give each land cell a single downhill neighbour (D8 on a bounded world; on a planet, steepest descent among the eight or, at the eight corners of the planet's grid, seven cells touching it) measured per unit of distance on the ground, and accumulate upstream cell counts. Before routing, it SHALL burn the relief skeleton's valleys into the surface it routes over: every stored cell a valley's curve crosses SHALL be lowered to the valley's bed there, if that is lower, and further so that each such cell lies below the one before it down the largest valley crossing it. Where that next cell drains to the sea first, water SHALL go to it rather than to the steepest neighbour, so that water in mountains runs down the skeleton's valley tree rather than over divides too fine for the stored grid to hold, and still always drains. Burning SHALL change only the routing, never the stored elevation. On a bounded world, the world border SHALL optionally act as an outlet. A planet SHALL have no border: its cells SHALL be routed across the poles, the antimeridian and the edges between faces of its grid like any other neighbours, and only the sea SHALL act as an outlet, or the lowest cell when a planet has no sea.

#### Scenario: Water always drains

- **WHEN** flow is routed, at any fill epsilon including 0
- **THEN** every land cell's path reaches the sea or, on a bounded world, the border

#### Scenario: Water follows the valleys

- **WHEN** the stored cells crossed by a skeleton valley draining at least 20 stored cells are followed downstream
- **THEN** at least 90% of them drain to a cell that the same valley or its parent crosses

#### Scenario: Water crosses the pole

- **WHEN** a planet has land over a pole whose lowest way to the sea lies across the pole
- **THEN** the flow path from a cell on one side of the pole passes through the cells round it to the far side and reaches the sea there, and no cell drains off a grid edge

#### Scenario: Water crosses a face edge

- **WHEN** flow is routed on a planet
- **THEN** every land cell whose steepest way down leads into a neighbouring face drains into that face, and the accumulation downstream of the edge includes the cells upstream of it
