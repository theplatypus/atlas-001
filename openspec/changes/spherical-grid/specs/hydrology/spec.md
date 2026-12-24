## MODIFIED Requirements

### Requirement: Flow routing

The flow stage SHALL fill depressions (priority flood with a small gradient, "fill epsilon", so filled basins still drain; at 0 the surface SHALL still rise by the least a stored height can), give each land cell a single downhill neighbour (steepest descent per unit distance on the ground among the eight cells touching it, or seven at the eight corners of a planet's grid) and accumulate upstream cell counts. Before routing, it SHALL burn the relief skeleton's valleys into the surface it routes over: every stored cell a valley's curve crosses SHALL be lowered to the valley's bed there, if that is lower, and further so that each such cell lies below the one before it down the largest valley crossing it. Where that next cell drains to the sea first, water SHALL go to it rather than to the steepest neighbour, so that water in mountains runs down the skeleton's valley tree rather than over divides too fine for the stored grid to hold, and still always drains. Burning SHALL change only the routing, never the stored elevation. On a bounded world, the world border SHALL optionally act as an outlet. A planet SHALL have no border: its cells SHALL be routed across the poles, the antimeridian and the edges between faces of its grid like any others, and only the sea SHALL be an outlet, or the lowest cell on a planet with no sea.

Every land cell SHALL keep its single downhill neighbour, which the rivers follow. With "Diffuse flow" above 0 (default 1 for a new world), accumulation SHALL instead be split among all strictly lower neighbours on the filled surface, in proportion to slope raised to an exponent that is about 1.1 on the flattest ground and rises with slope until it is effectively single-direction, blended with the single neighbour by "Diffuse flow". Only cells that are land, not raised by the fill, not crossed by a burned valley and below the "Channel area" (default 0.3 square degrees) SHALL split their water; every other cell SHALL send all of it to its single neighbour. With "Diffuse flow" at 0, accumulation SHALL be exactly the single-direction one. On a planet, areas in square degrees SHALL be converted to cells by the sphere's own area.

#### Scenario: Water always drains

- **WHEN** flow is routed, at any fill epsilon including 0
- **THEN** every land cell's path reaches the sea or, on a bounded world, the border

#### Scenario: Water follows the valleys

- **WHEN** the stored cells crossed by a skeleton valley draining at least 20 stored cells are followed downstream
- **THEN** at least 90% of them drain to a cell that the same valley or its parent crosses

#### Scenario: Diffuse flow keeps the water

- **WHEN** flow is routed with "Diffuse flow" at 1
- **THEN** the accumulation summed over the outlets equals the number of land cells, to within 0.01%

#### Scenario: Channels stay single-threaded

- **WHEN** flow is routed with "Diffuse flow" at 1
- **THEN** every cell whose accumulation is at least the channel area sends all its water to its single neighbour, and accumulation never falls from such a cell to its neighbour

#### Scenario: Plains drain more broadly

- **WHEN** a lowland plain below 200 m is routed with "Diffuse flow" at 1 and at 0
- **THEN** the share of its land cells whose accumulation is more than 1 and less than 10 cells is at least a fifth higher with diffuse flow

#### Scenario: Off is today's routing

- **WHEN** "Diffuse flow" is 0, or a bounded world saved before it existed is regenerated
- **THEN** directions, accumulation and the filled surface are identical, bit for bit, to those without the setting

#### Scenario: Water crosses the pole

- **WHEN** a planet has land over a pole whose lowest way to the sea lies across the pole
- **THEN** the flow path from a cell on one side passes the pole to the far side and reaches the sea there, and no cell drains off an edge

#### Scenario: Water crosses a face's edge

- **WHEN** flow is routed on a planet with "Diffuse flow" at 0 and at 1
- **THEN** every land cell whose steepest way down leads into a neighbouring face drains into it, the accumulation there includes the cells upstream, and the accumulation summed over the outlets equals the number of land cells, to within 0.01%
