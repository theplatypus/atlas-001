# Spec Delta

## MODIFIED Requirements

### Requirement: Flow routing

The flow stage SHALL fill depressions (priority flood with a small gradient, "fill epsilon", so filled basins still drain; at 0 the surface SHALL still rise by the least a stored height can), give each land cell a single downhill neighbour (D8, steepest descent per unit distance) and accumulate upstream cell counts. Before routing, it SHALL burn the relief skeleton's valleys into the surface it routes over: every stored cell a valley's curve crosses SHALL be lowered to the valley's bed there, if that is lower, and further so that each such cell lies below the one before it down the largest valley crossing it. Where that next cell drains to the sea first, water SHALL go to it rather than to the steepest neighbour, so that water in mountains runs down the skeleton's valley tree rather than over divides too fine for the stored grid to hold, and still always drains. Burning SHALL change only the routing, never the stored elevation. The world border SHALL optionally act as an outlet.

Every land cell SHALL keep its single downhill neighbour, which the rivers follow. With "Diffuse flow" above 0 (default 1 for a new world), accumulation SHALL instead be split among all strictly lower neighbours on the filled surface, in proportion to slope raised to an exponent that is about 1.1 on the flattest ground and rises with slope until it is effectively single-direction, blended with the single neighbour by "Diffuse flow". Only cells that are land, not raised by the fill, not crossed by a burned valley and below the "Channel area" (default 0.3 square degrees) SHALL split their water; every other cell SHALL send all of it to its single neighbour. With "Diffuse flow" at 0, accumulation SHALL be exactly the single-direction one.

#### Scenario: Water always drains

- **WHEN** flow is routed, at any fill epsilon including 0
- **THEN** every land cell's path reaches the sea or the border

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

- **WHEN** "Diffuse flow" is 0, or a world saved before it existed is regenerated
- **THEN** directions, accumulation and the filled surface are identical, bit for bit, to those without the setting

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
