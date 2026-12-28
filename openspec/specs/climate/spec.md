# climate Specification

## Purpose

Defines the climate fields - annual, warmest-month and coldest-month temperature, growing season and rainfall - from physical parameters, so climates follow from the planet rather than being painted.

## Requirements

### Requirement: Temperature from insolation

Annual mean temperature SHALL follow the annual insolation of each latitude implied by the axial tilt, placed at radiative equilibrium, blended towards the global mean by heat transport, set to the chosen mean temperature, and cooled with altitude by the lapse rate. The stage SHALL report the equator and pole sea-level temperatures it produced.

#### Scenario: High tilt warms the poles

- **WHEN** the axial tilt is above 54.7 degrees
- **THEN** the poles come out warmer than the equator

### Requirement: Seasons

The stage SHALL produce warmest-month and coldest-month temperatures from the orbit (tilt, eccentricity, perihelion), damped by thermal inertia that is greater over the ocean and reaches inland by a maritime reach, and the share of the year warm enough to grow.

#### Scenario: Continental interiors are more seasonal

- **WHEN** a world has a large continent
- **THEN** the gap between warmest and coldest month is larger inland than on the coast at the same latitude

### Requirement: Rainfall advected by wind

Rainfall SHALL come from moisture carried by banded prevailing winds (trades, westerlies, polar easterlies), picked up over water and dropped across land per degree travelled and per kilometre climbed above the highest ground already crossed, giving wet windward coasts, dry interiors and rain shadows. Drying SHALL never be expressed per grid cell.

With "Conserve moisture" on (the default for a new world), the air SHALL keep its water: the rain falling on a cell SHALL be exactly the water the air passing over it loses there, the sea and lakes SHALL add what they evaporate, and land SHALL return a share of the water it evaporates ("Recycling", default 0.5) to the air above it. Whatever the air still carries where it leaves the map SHALL be counted as leaving it. Before the wind's walk, the stage SHALL estimate which of the flow stage's filled basins hold a lake, by the same rule the water stage uses, and SHALL treat those cells as open water the air takes moisture up from. With it off, rainfall SHALL be exactly as without the switch.

#### Scenario: Rain shadow

- **WHEN** wind crosses a mountain range
- **THEN** the lee side is drier than the windward side

#### Scenario: The water budget closes

- **WHEN** a continent is generated with "Conserve moisture" on and moisture mixing at 0
- **THEN** on every row, the rain over land and sea plus the water carried off the map equals the water taken up from the sea, lakes and land plus the water carried in, to within 0.5% of the water taken up

#### Scenario: Rainfall stays in its calibrated range

- **WHEN** the flat-continent bands at 5, 25, 45, 65 and 80 degrees are generated with "Conserve moisture" on
- **THEN** every band's land rainfall lies between 80 and 4000 mm a year, the band at 25 degrees has less than 0.8 of the mean of the bands at 5 and 50 degrees, and the windward coast of the ridge fixture gets at least 1.5 times the rain of its lee

#### Scenario: Land gives water back

- **WHEN** a continent 60 degrees wide downwind of an ocean is generated with recycling at 0.5 and at 0
- **THEN** with recycling, the mean rainfall over its downwind third is at least 15% higher

#### Scenario: A lake waters its lee shore

- **WHEN** a world with a lake at least 4 cells across is generated with "Conserve moisture" on, and again with the lake's cells treated as land in the climate
- **THEN** the land within 3 cells downwind of the lake gets at least 10% more rain with the lake

#### Scenario: Off is today's rainfall

- **WHEN** "Conserve moisture" is off, or a world saved before the switch existed is regenerated
- **THEN** the rainfall field is identical, bit for bit, to the one without the switch

### Requirement: Region climate

Each region SHALL record its mean temperature, warmest and coldest month and mean rainfall.

#### Scenario: A region carries its climate

- **WHEN** a region is inspected after the climate stage
- **THEN** its temperature in °C and rainfall in mm are shown

### Requirement: Potential evaporation from the seasons

The climate stage SHALL output a potential evaporation field, in mm a year. With the evaporation model "Seasonal" (the default for a new world), it SHALL be the sum over twelve months of a temperature-driven monthly evaporation, the monthly temperatures following a cosine through the year from the coldest month to the warmest and averaging to the annual mean, with day length from latitude. A month at or below 0 °C SHALL contribute nothing. With "Mean temperature", it SHALL be today's `max(100, 300 + 50 × T)` from the annual mean `T`.

#### Scenario: A hot summer evaporates more

- **WHEN** two cells at the same latitude with the same annual mean of 5 °C are compared, one with a seasonal swing of 10 °C and one of 40 °C
- **THEN** the second has the higher potential evaporation

#### Scenario: No evaporation without a thaw

- **WHEN** a cell's warmest month is below 0 °C
- **THEN** its seasonal potential evaporation is 0

#### Scenario: Earth-like magnitudes

- **WHEN** a world with Earth's defaults is generated with the seasonal model
- **THEN** the median potential evaporation over land between 0 and 10 degrees lies between 1100 and 1900 mm a year, and over land between 60 and 70 degrees between 200 and 600 mm a year

#### Scenario: Mean temperature is today's

- **WHEN** the evaporation model is "Mean temperature", or a world saved before it existed is regenerated
- **THEN** the potential evaporation equals `max(100, 300 + 50 × T)` at every cell, and discharge, lakes and rivers are identical to those without the setting

### Requirement: Climate over the whole planet

On a planet, temperature, the seasons, the growing season and rainfall SHALL be computed up to both poles and written to every cell of the planet's grid, with no seam at the antimeridian or between faces of the grid. Sea-level temperature at a pole SHALL be the pole temperature the stage reports.

#### Scenario: The poles have a climate

- **WHEN** a planet is generated with an axial tilt of 23.5 degrees
- **THEN** the cells within 2 degrees of each pole have a mean sea-level temperature within 1 °C of the reported pole temperature

#### Scenario: No seam between faces

- **WHEN** temperature and rainfall are compared across every edge between two faces of a planet's grid
- **THEN** the difference between neighbouring cells across an edge is no larger than the largest difference between neighbouring cells within a face at the same latitude, plus 1%

#### Scenario: No seam where the wind starts its walk

- **WHEN** a planet has a continent lying across the antimeridian
- **THEN** the seasons, the rainfall and the distance inland differ no more between neighbouring land cells on either side of it than between neighbouring land cells at the same latitude, plus 1%
