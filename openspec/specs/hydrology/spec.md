# hydrology Specification

## Purpose

Defines where water goes: flow routing over the filled terrain, a water balance that lets the climate add and remove water, and lakes in the basins - freshwater, saline or dry salt flats.

## Requirements

### Requirement: Flow routing

The flow stage SHALL fill depressions (priority flood with a small gradient, "fill epsilon", so filled basins still drain; at 0 the surface SHALL still rise by the least a stored height can), give each land cell a single downhill neighbour (D8, steepest descent per unit distance) and accumulate upstream cell counts. Before routing, it SHALL burn the relief skeleton's valleys into the surface it routes over: every stored cell a valley's curve crosses SHALL be lowered to the valley's bed there, if that is lower, and further so that each such cell lies below the one before it down the largest valley crossing it. Where that next cell drains to the sea first, water SHALL go to it rather than to the steepest neighbour, so that water in mountains runs down the skeleton's valley tree rather than over divides too fine for the stored grid to hold, and still always drains. Burning SHALL change only the routing, never the stored elevation. The world border SHALL optionally act as an outlet.

#### Scenario: Water always drains

- **WHEN** flow is routed, at any fill epsilon including 0
- **THEN** every land cell's path reaches the sea or the border

#### Scenario: Water follows the valleys

- **WHEN** the stored cells crossed by a skeleton valley draining at least 20 stored cells are followed downstream
- **THEN** at least 90% of them drain to a cell that the same valley or its parent crosses

### Requirement: Wandering flow directions

Each slope SHALL be scaled by deterministic jitter ("wander", default 1, range 0-2) before the steepest is chosen, choosing only among strictly lower neighbours, so near-equal ways down are taken at random and paths merge into branching networks rather than parallel lines.

#### Scenario: Wander stops parallel combs

- **WHEN** wander is on rather than 0
- **THEN** fewer river cells run side by side in the same direction

### Requirement: Discharge from the climate

The water stage SHALL compute discharge by walking flow directions upstream first: each land cell sheds runoff from rainfall and potential evaporation (Pike's form of the Budyko curve), relative to a reference runoff; a channel crossing dry ground SHALL lose water so that the square root of its discharge falls with distance and dryness ("channel loss", default 0.4). With "climate influence" 0, discharge SHALL equal flow accumulation and nothing evaporates.

#### Scenario: Plain accumulation without climate

- **WHEN** climate influence is 0
- **THEN** discharge equals accumulation outside lakes, every lake overflows and no river dries up

#### Scenario: Higher loss dries more rivers

- **WHEN** channel loss is raised
- **THEN** more rivers end on dry land

### Requirement: Lakes in basins

Each filled basin SHALL keep a lake filled from its lowest cell until its surface evaporates what reaches it. A lake that fills to its rim SHALL overflow as a freshwater lake, its overflow cutting the rim by "sill erosion" (default 40 m) times the square root of the overflow relative to a reference, so the lake sits below the cut. A lake that evaporates everything first SHALL be saline with no outlet, and one too small to show SHALL become a salt flat. Lakes SHALL cover at least 3 cells, and a hollow shallower than 8 m SHALL keep no lake.

#### Scenario: All three kinds

- **WHEN** a continent with wet and dry basins is generated
- **THEN** it has freshwater lakes, saline lakes and salt flats, freshwater lakes with outflow and the others without

#### Scenario: Deeper cuts, fewer lakes

- **WHEN** sill erosion is raised
- **THEN** lakes cover less of the land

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
