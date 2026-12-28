# hydrology Specification

## Purpose

Defines where water goes: flow routing over the filled terrain, a water balance that lets the climate add and remove water, and lakes in the basins - freshwater, saline or dry salt flats.

## Requirements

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

### Requirement: Wandering flow directions

Each slope SHALL be scaled by deterministic jitter ("wander", default 1, range 0-2) before the steepest is chosen, choosing only among strictly lower neighbours, so near-equal ways down are taken at random and paths merge into branching networks rather than parallel lines.

#### Scenario: Wander stops parallel combs

- **WHEN** wander is on rather than 0
- **THEN** fewer river cells run side by side in the same direction

### Requirement: Discharge from the climate

The water stage SHALL compute discharge by walking flow directions upstream first: each land cell sheds runoff from rainfall and the climate's potential evaporation (Pike's form of the Budyko curve), relative to a reference runoff; a channel crossing dry ground SHALL lose water so that the square root of its discharge falls with distance and dryness ("channel loss", default 0.4). Discharge SHALL be split among neighbours exactly as the flow stage split accumulation. Lakes SHALL evaporate at 1.2 times the potential evaporation. With "climate influence" 0, discharge SHALL equal flow accumulation and nothing evaporates.

#### Scenario: Plain accumulation without climate

- **WHEN** climate influence is 0
- **THEN** discharge equals accumulation outside lakes, every lake overflows and no river dries up

#### Scenario: Higher loss dries more rivers

- **WHEN** channel loss is raised
- **THEN** more rivers end on dry land

#### Scenario: Cold ground sheds its rain

- **WHEN** a cell's warmest month is below 0 °C and the evaporation model is "Seasonal"
- **THEN** its runoff equals its rainfall

#### Scenario: Diffuse discharge matches diffuse accumulation

- **WHEN** climate influence is 0 and "Diffuse flow" is 1
- **THEN** discharge equals accumulation outside lakes at every cell

### Requirement: Lakes in basins

Each filled basin SHALL keep a lake that spreads from its lowest cell, always to the lowest cell beside the water and to the nearest of those that are level, until its surface evaporates what reaches it. Every lake SHALL be one connected body of water: each of its cells SHALL be reachable from any other through cells of the lake that share a side. Where ground above the water parts a basin's water into several pools, each pool SHALL be a lake of its own, with its own surface level and outline; the water reaching the basin and leaving it SHALL be counted on one of them, and a river MAY leave any of them. A lake that fills to its rim SHALL overflow as a freshwater lake, its overflow cutting the rim by "sill erosion" (default 40 m) times the square root of the overflow relative to a reference, so the lake sits below the cut. A lake that evaporates everything first SHALL be saline with no outlet, and one too small to show SHALL become a salt flat. Lakes SHALL cover at least 3 cells, and a hollow shallower than 8 m SHALL keep no lake.

#### Scenario: All three kinds

- **WHEN** a continent with wet and dry basins is generated
- **THEN** it has freshwater lakes, saline lakes and salt flats, freshwater lakes with outflow, but for further pools of the same basin, and the others without

#### Scenario: Deeper cuts, fewer lakes

- **WHEN** sill erosion is raised
- **THEN** lakes cover less of the land

#### Scenario: One body of water

- **WHEN** the region, continent and planet presets are generated from seeds `bench-1`, `bench-2` and `bench-3`
- **THEN** every lake's cells are connected by their sides, and every lake has a single outline, cut only where it crosses the antimeridian

#### Scenario: A lake on level ground

- **WHEN** a closed basin's floor has been filled level by sediment and receives water for only part of it
- **THEN** its lake is one round patch of that floor, not cells scattered over it or a strip along its edge

#### Scenario: Two hollows, two lakes

- **WHEN** a basin that overflows has two hollows of at least 3 cells, parted by ground above the cut in its rim
- **THEN** it holds two lakes with different identifiers, each with its own level and outline

### Requirement: Closed basins keep their water

In a basin whose lake has no outlet, no cell that does not drain into the lake SHALL carry water past it to the rim.

#### Scenario: Nothing leaks from a closed basin

- **WHEN** a basin in a desert holds a saline lake
- **THEN** discharge beyond its rim from that basin is about zero

### Requirement: Lake outputs

The water stage SHALL output the discharge field, a field of which lake covers each cell, and a lakes graph whose nodes carry kind, surface level, depth, cells, area, inflow, outflow and a smooth outline geometry.

#### Scenario: Lakes are drawn

- **WHEN** a world with lakes is shown
- **THEN** each lake has a polygon coloured by its kind
